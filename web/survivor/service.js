// Lógica de Piggy Survivor en el SERVIDOR:
//  - /start: registra el inicio (hora de servidor), cobra la entrada (si la partida da recompensa) y devuelve un seed.
//  - /finish: valida el resultado que reporta el cliente (tiempo, oleadas, bajas, jefe) contra el tiempo real y las cotas del balance
//    (public/survivor/config.js: la MISMA fuente que usa el juego) y solo entonces abona los Coinks con addCoinks (type 'survivor_win'
//    => cuenta para el leaderboard mensual igual que las expediciones).
//  - Cada cambio de estado es un findOneAndUpdate con filtro {open:true,status:'active'}: un resultado solo se acepta una vez.
const crypto = require('node:crypto');
const User = require('../../models/User');
const Ledger = require('../../models/Ledger');
const SurvivorRun = require('../../models/SurvivorRun');
const { addCoinks, removeCoinks, InsufficientFundsError } = require('../../utils/economy');
const config = require('../../config');
const C = require('../../public/survivor/config.js');
const survivorLog = require('../../services/arcadeLog');

const env = (k, d) => (Number(process.env[k]) >= 0 && process.env[k] !== undefined && process.env[k] !== '' ? Number(process.env[k]) : d);
const LIMITS = {
  entry: env('SURVIVOR_ENTRY', C.REWARD.entry),
  dailyRuns: env('SURVIVOR_DAILY_RUNS', C.REWARD.dailyRuns),
  dailyCap: env('SURVIVOR_DAILY_CAP', C.REWARD.dailyCap),
  staleActiveMs: 45 * 60_000, // una partida "activa" más vieja que esto se descarta sola
};

class SurvivorError extends Error {
  constructor(code, status = 400, extra = {}) { super(code); this.code = code; this.status = status; this.extra = extra; }
}

/** Día local "YYYY-MM-DD" en la zona horaria del leaderboard. */
const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.leaderboard.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

async function balanceOf(userId) {
  const u = await User.findOne({ discordId: userId }).select('coinks').lean();
  return u?.coinks || 0;
}

async function today(userId, excludeId = null) {
  const day = dayKey();
  const q = { userId, day };
  const [runs, earned] = await Promise.all([
    SurvivorRun.countDocuments({ ...q, rewarded: true, refunded: { $ne: true } }),
    SurvivorRun.aggregate([{ $match: { ...q, status: 'done', ...(excludeId ? { _id: { $ne: excludeId } } : {}) } }, { $group: { _id: null, p: { $sum: '$payout' } } }]),
  ]);
  const earnedToday = earned[0]?.p || 0;
  return { day, runsToday: runs, runsLeft: Math.max(0, LIMITS.dailyRuns - runs), earnedToday, capLeft: Math.max(0, LIMITS.dailyCap - earnedToday) };
}

/** Estado para la pantalla de inicio (sin efectos). */
async function me(user) {
  const [balance, t] = await Promise.all([balanceOf(user.id), today(user.id)]);
  const rewardedNext = t.runsLeft > 0 && t.capLeft > 0 && balance >= LIMITS.entry;
  return { name: user.name, avatar: user.avatar, balance, fee: LIMITS.entry, rewardedNext, ...t, dailyRuns: LIMITS.dailyRuns, dailyCap: LIMITS.dailyCap, reward: { perWave: C.REWARD.perWave, perKill: C.REWARD.perKill, killCap: C.REWARD.killCap, boss: C.REWARD.boss } };
}

async function start(user) {
  // Una partida "activa" que el jugador abandonó (cerró la pestaña) se descarta: la entrada ya pagada no se devuelve.
  await SurvivorRun.updateMany({ userId: user.id, open: true, status: 'active' }, { $set: { status: 'void', open: false, endedAt: new Date(), flagged: 'abandoned' } });
  const [balance, t] = await Promise.all([balanceOf(user.id), today(user.id)]);
  const rewarded = t.runsLeft > 0 && t.capLeft > 0 && balance >= LIMITS.entry && LIMITS.entry >= 0;
  const seed = crypto.randomInt(1, 2 ** 31 - 1);
  let doc;
  try {
    doc = await SurvivorRun.create({ userId: user.id, userName: user.name, guildId: user.guildId, day: t.day, status: rewarded && LIMITS.entry > 0 ? 'pending' : 'active', open: true, rewarded, fee: rewarded ? LIMITS.entry : 0, seed, startedAt: new Date() });
  } catch (err) {
    if (err.code === 11000) throw new SurvivorError('busy', 409);
    throw err;
  }
  if (doc.status === 'pending') {
    try {
      await removeCoinks(user.id, LIMITS.entry, { type: 'survivor_entry', reason: String(doc._id), guildId: user.guildId });
    } catch (err) {
      await SurvivorRun.deleteOne({ _id: doc._id });
      if (err instanceof InsufficientFundsError) throw new SurvivorError('funds');
      throw err;
    }
    // El reloj de la partida empieza cuando se confirma el cobro.
    doc = await SurvivorRun.findOneAndUpdate({ _id: doc._id, open: true, status: 'pending' }, { $set: { status: 'active', startedAt: new Date() } }, { new: true });
    if (!doc) throw new SurvivorError('server', 500); // lo resuelve reconcile() (reembolso)
  }
  return { runId: String(doc._id), rewarded: doc.rewarded, fee: doc.fee, seed: doc.seed, serverNow: Date.now() };
}

const int = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : null);

/** Comprueba que el resultado es posible según el tiempo real y el balance. Devuelve { ok, clean? , reason? }. */
function validate(raw, elapsedSec) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const cleared = int(r.cleared, 0, C.WAVES.length), kills = int(r.kills, 0, 20000), timeMs = int(r.timeMs, 0, 3 * 3600_000), level = int(r.level, 1, 200);
  const wave = int(r.wave, 1, C.WAVES.length + 1);
  if ([cleared, kills, timeMs, level, wave].includes(null) || typeof r.boss !== 'boolean') return { ok: false, reason: 'shape' };
  const t = timeMs / 1000;
  if (t > elapsedSec * 1.03 + 3) return { ok: false, reason: 'time_ahead' }; // dice haber jugado más tiempo del que pasó (juego acelerado)
  if (cleared > 0 && t < C.waveEnd(cleared - 1) - 1.5) return { ok: false, reason: 'waves_too_fast' };
  if (wave < cleared || wave > cleared + 1) return { ok: false, reason: 'wave_mismatch' };
  if (r.boss && (cleared !== C.WAVES.length || t < C.TOTAL_WAVES_SEC + C.BOSS_MIN_SEC - 1.5)) return { ok: false, reason: 'boss_too_fast' };
  if (kills > C.spawnBudget(t)) return { ok: false, reason: 'kills_over_budget' };
  if (level > 1 + Math.floor(kills / 2) + 2) return { ok: false, reason: 'level_mismatch' };
  return { ok: true, clean: { cleared, wave, kills, boss: r.boss, timeMs, level } };
}

const SOFT_REASONS = new Set(['boss_too_fast', 'kills_over_budget', 'level_mismatch']);

/** Devuelve la entrada de una partida rechazada por una cota (idempotente: mira el libro contable antes de pagar; reconcile reintenta). */
async function refundEntry(run) {
  try {
    if (!(await Ledger.exists({ type: 'survivor_refund', reason: String(run._id) }))) await addCoinks(run.userId, run.fee, { type: 'survivor_refund', reason: String(run._id), guildId: run.guildId });
  } catch (err) {
    console.error('[survivor] no se pudo devolver la entrada (se reintentará solo)', run._id, err.message);
  }
}

/** Abona la recompensa (idempotente: comprueba el libro contable antes de pagar; se reintenta desde reconcile). */
async function settle(run) {
  if (!(run.status === 'done' && run.payout > 0 && !run.paid)) return run;
  try {
    if (!(await Ledger.exists({ type: 'survivor_win', reason: String(run._id) }))) {
      await addCoinks(run.userId, run.payout, { type: 'survivor_win', reason: String(run._id), guildId: run.guildId });
    }
    await SurvivorRun.updateOne({ _id: run._id, paid: false }, { $set: { paid: true } });
    run.paid = true;
  } catch (err) {
    console.error('[survivor] no se pudo abonar el premio (se reintentará solo)', run._id, err.message);
  }
  return run;
}

async function finish(user, raw) {
  const run = await SurvivorRun.findOne({ userId: user.id, open: true, status: 'active' });
  if (!run) throw new SurvivorError('norun', 404);
  const elapsed = (Date.now() - run.startedAt.getTime()) / 1000;
  const v = validate(raw, elapsed);
  if (!v.ok) {
    // Si el rechazo viene de una COTA del balance (puede ser un falso positivo nuestro, no un error del jugador) se devuelve la entrada y la partida
    // no gasta el cupo diario. Con datos manipulados (forma, tiempo, oleadas) la entrada se pierde como siempre.
    const soft = run.rewarded && run.fee > 0 && SOFT_REASONS.has(v.reason);
    const voided = await SurvivorRun.findOneAndUpdate({ _id: run._id, open: true, status: 'active' }, { $set: { status: 'void', open: false, endedAt: new Date(), flagged: `invalid:${v.reason}`, refunded: soft } });
    if (voided && soft) await refundEntry(voided);
    console.warn(`[survivor] resultado descartado (${v.reason}${soft ? ', entrada devuelta' : ''}) usuario ${user.id} tras ${elapsed.toFixed(0)}s`);
    throw new SurvivorError('invalid', 422, { refunded: !!soft });
  }
  const gross = run.rewarded ? C.rewardFor(v.clean) : 0;
  const { capLeft } = run.rewarded ? await today(user.id, run._id) : { capLeft: 0 };
  const payout = Math.max(0, Math.min(gross, capLeft));
  const done = await SurvivorRun.findOneAndUpdate(
    { _id: run._id, open: true, status: 'active' },
    { $set: { status: 'done', open: false, endedAt: new Date(), result: v.clean, gross, payout, paid: payout === 0 } },
    { new: true }
  );
  if (!done) throw new SurvivorError('norun', 409); // otra petición ya cerró esta partida
  await settle(done);
  survivorLog.announceSurvivor(done); // sin esperar; nunca rompe nada
  const t = await today(user.id);
  return { run: { rewarded: done.rewarded, fee: done.fee, gross, payout, capped: payout < gross, result: v.clean, paid: done.paid }, ...t };
}

/** Mantenimiento: abona premios pendientes, reembolsa entradas cuyo cobro quedó a medias y descarta partidas abandonadas. */
async function reconcile() {
  const now = Date.now();
  for (const r of await SurvivorRun.find({ status: 'done', paid: false, payout: { $gt: 0 }, endedAt: { $lt: new Date(now - 30_000) } }).limit(50)) await settle(r);
  for (const r of await SurvivorRun.find({ status: 'pending', createdAt: { $lt: new Date(now - 120_000) } }).limit(50)) {
    const debited = await Ledger.exists({ type: 'survivor_entry', reason: String(r._id) });
    const voided = await SurvivorRun.findOneAndUpdate({ _id: r._id, status: 'pending' }, { $set: { status: 'void', open: false, endedAt: new Date(), flagged: 'pending_timeout', refunded: !!debited } });
    if (voided && debited) await addCoinks(r.userId, r.fee, { type: 'survivor_refund', reason: String(r._id), guildId: r.guildId });
  }
  for (const r of await SurvivorRun.find({ status: 'void', refunded: true, flagged: /^invalid:/, endedAt: { $lt: new Date(now - 30_000), $gt: new Date(now - 24 * 3600_000) } }).limit(50)) await refundEntry(r);
  await SurvivorRun.updateMany({ status: 'active', open: true, startedAt: { $lt: new Date(now - LIMITS.staleActiveMs) } }, { $set: { status: 'void', open: false, endedAt: new Date(), flagged: 'stale' } });
}

module.exports = { LIMITS, SurvivorError, me, start, finish, reconcile, validate, balanceOf };
