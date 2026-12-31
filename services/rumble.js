// Piggy Rumble Royale — lógica (sin Discord): ciclo automático con ventanas, lobby con entrada atómica, planificación auditable,
// consumo de equipo/boosts, multiplicador 1x–10x y pagos. Reutiliza la economía de Coinks y el flujo de reclamos de la Lootbox Especial.
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const config = require('../config');
const User = require('../models/User');
const State = require('../models/RumbleState');
const Run = require('../models/RumbleRun');
const Player = require('../models/RumblePlayer');
const Claim = require('../models/SpecialLootboxClaim');
const { addCoinks, removeCoinks, InsufficientFundsError } = require('../utils/economy');
const { ITEMS, SLOTS, perksOf } = require('../data/gameData');
const { SHOP_PRICE } = require('../data/exclusive');
const { MODIFIERS, MODIFIER_IDS } = require('../data/rumble');

const CFG = config.rumble;
const DAY = 86_400_000;
const NFT_PLACES = 3;
const BOOST_POWER = { shield: 0.08, luck: 0.06, double: 0.04, jackpot: 0.05, gamble: 0.15, mend: 0 }; // aporte de cada boost con carga
const GAMBLE_BUST = 15; // % de que quien lleve Apuesta caiga en la primera ronda (riesgo a cambio de +fuerza)
const REVIVE_CAP = 0.25; // el perk de revivir cuenta como mucho 25 % en el Rumble

class RumbleError extends Error {
  constructor(code, vars = {}) { super(code); this.name = 'RumbleError'; this.code = code; this.vars = vars; }
}

// ------------------------------------------------------------------ configuración efectiva
const parseWindows = (text) => {
  const out = [];
  for (const part of String(text || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(part);
    if (!m) throw new RumbleError('windows', { hint: '14:00-17:00,20:00-23:00' });
    const [a, b] = [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
    if (Number(m[1]) > 23 || Number(m[3]) > 24 || Number(m[2]) > 59 || Number(m[4]) > 59 || b <= a) throw new RumbleError('windows', { hint: '14:00-17:00,20:00-23:00' });
    out.push({ start: a, end: b, label: part.replace(/\s/g, '') });
  }
  if (!out.length || out.length > 6) throw new RumbleError('windows', { hint: '14:00-17:00,20:00-23:00' });
  return out.sort((x, y) => x.start - y.start);
};

/** "1:55,2:25,10:0.5" -> [{v:1,w:55000},…] (pesos escalados x1000). Valores entre 1 y 10. */
function parseMult(text) {
  const list = [];
  for (const part of String(text || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [vs, ws] = part.split(':').map((x) => x.trim());
    const v = Number(vs), w = Number(ws);
    if (!Number.isFinite(v) || v < 1 || v > 10 || !Number.isFinite(w) || w <= 0 || w > 1e6) throw new RumbleError('mult', { hint: '1:55,2:25,5:3,10:0.5' });
    list.push({ v, w: Math.max(1, Math.round(w * 1000)) });
  }
  if (!list.length || list.length > 12 || new Set(list.map((x) => x.v)).size !== list.length) throw new RumbleError('mult', { hint: '1:55,2:25,5:3,10:0.5' });
  return list.sort((a, b) => a.v - b.v);
}
/** Valor esperado del multiplicador (para controlar la inflación). */
const expectedMult = (text, boost = 1) => {
  const l = parseMult(text).map((x) => ({ ...x, w: x.v >= 5 ? x.w * boost : x.w }));
  const tot = l.reduce((a, x) => a + x.w, 0);
  return l.reduce((a, x) => a + x.v * x.w, 0) / tot;
};

/** Ajustes efectivos: lo guardado desde el panel manda sobre el .env. */
function effective(state) {
  const c = state?.cfg || {};
  const pick = (k, d) => (c[k] === null || c[k] === undefined ? d : c[k]);
  return {
    entryFee: pick('entryFee', CFG.entryFee), minPlayers: pick('minPlayers', CFG.minPlayers), maxPlayers: pick('maxPlayers', CFG.maxPlayers),
    lobbyMs: pick('lobbyMs', CFG.lobbyMinutes * 60_000), noticeMs: pick('noticeMs', CFG.noticeMinutes * 60_000),
    windows: pick('windows', CFG.windows), modifier: pick('modifier', CFG.modifier), multWeights: pick('multWeights', CFG.multWeights),
    maxMultiplierPool: pick('maxMultiplierPool', CFG.maxMultiplierPool), channelId: pick('channelId', CFG.channelId) || null,
    pingRoleId: pick('pingRoleId', CFG.pingRoleId) || null, // la BD manda; '' (quitado en el panel) = sin ping; el .env solo es fallback
    nftSlots: c.nftSlots || [], crypto: c.crypto || null,
  };
}

const getState = (guildId) => State.findOneAndUpdate({ guildId }, { $setOnInsert: { guildId } }, { upsert: true, new: true, setDefaultsOnInsert: true });

async function saveConfig(guildId, patch, lang) {
  const set = {};
  for (const [k, v] of Object.entries(patch)) set[`cfg.${k}`] = v;
  if (lang) set.lang = lang;
  return State.findOneAndUpdate({ guildId }, { $set: set, $setOnInsert: { guildId } }, { upsert: true, new: true });
}

// ------------------------------------------------------------------ ventanas aleatorias
/** Próxima apertura: hora aleatoria dentro de la siguiente ventana no usada. `after` = {day, idx} de la última ventana usada. */
function pickNextSpawn(windows, now, { noticeMs = 0, offsetMin = CFG.utcOffsetMin, after = null } = {}) {
  const off = offsetMin * 60_000;
  const todayStart = Math.floor((now + off) / DAY) * DAY - off; // medianoche local en UTC ms
  const baseDay = Math.floor((now + off) / DAY);
  for (let d = 0; d < 3; d++) {
    for (const [idx, w] of windows.entries()) {
      if (after && (baseDay + d < after.day || (baseDay + d === after.day && idx <= after.idx))) continue;
      const ws = todayStart + d * DAY + w.start * 60_000, we = todayStart + d * DAY + w.end * 60_000;
      const lo = Math.max(ws, now + Math.min(noticeMs, 5 * 60_000) + 30_000); // deja margen para que el aviso previo tenga sentido
      if (we - lo < 30_000) continue;
      const at = lo + crypto.randomInt(0, Math.floor((we - lo) / 1000) + 1) * 1000;
      return { at: new Date(at), day: baseDay + d, idx };
    }
  }
  return null;
}

/** Programa nextSpawnAt/noticeAt si no hay uno vigente. Atómico por guild (solo escribe si seguía vacío). */
async function ensureSchedule(state, now = Date.now()) {
  if (state.nextSpawnAt) return state;
  const eff = effective(state);
  const pick = pickNextSpawn(parseWindows(eff.windows), now, { noticeMs: eff.noticeMs, after: state.windowDay >= 0 ? { day: state.windowDay, idx: state.windowIndex } : null });
  if (!pick) return state;
  const upd = await State.findOneAndUpdate({ _id: state._id, nextSpawnAt: null }, { nextSpawnAt: pick.at, noticeAt: new Date(pick.at.getTime() - eff.noticeMs), noticeSent: false, windowDay: pick.day, windowIndex: pick.idx }, { new: true });
  return upd || (await State.findById(state._id));
}

/** Descarta la programación actual y sortea otra (tras cambiar ventanas o reanudar). */
async function reschedule(guildId) {
  await State.updateOne({ guildId }, { nextSpawnAt: null, noticeAt: null, noticeSent: false, windowDay: -1, windowIndex: -1 });
  return ensureSchedule(await getState(guildId));
}

// ------------------------------------------------------------------ lobby
function chooseModifier(eff, last) {
  const m = eff.modifier;
  if (m === 'none') return 'none';
  if (MODIFIERS[m]) return m;
  const pool = MODIFIER_IDS.filter((x) => x !== last);
  return pool[crypto.randomInt(0, pool.length)];
}

/** Crea el lobby y reserva activeRunId de forma atómica (nunca dos partidas a la vez). `source`: auto | manual. */
async function createLobby(guildId, { source = 'manual', channelId = null, lang = null, consumeSchedule = false } = {}) {
  const state = await getState(guildId);
  const eff = effective(state);
  const chan = channelId || eff.channelId;
  if (!chan) throw new RumbleError('noChannel');
  const runId = new mongoose.Types.ObjectId();
  const claim = await State.findOneAndUpdate({ guildId, activeRunId: null }, { activeRunId: runId }, { new: true });
  if (!claim) throw new RumbleError('busy');
  try {
    const modifier = chooseModifier(eff, state.lastModifier);
    const run = await Run.create({
      _id: runId, guildId, channelId: chan, pingRoleId: eff.pingRoleId, lang: lang || state.lang || config.defaultLang, source, entryFee: eff.entryFee, minPlayers: eff.minPlayers, maxPlayers: eff.maxPlayers,
      modifier, lobbyEndsAt: new Date(Date.now() + eff.lobbyMs), multWeights: eff.multWeights, maxMultiplierPool: eff.maxMultiplierPool, nftSlots: eff.nftSlots, crypto: eff.crypto,
    });
    const upd = { lastModifier: modifier };
    if (consumeSchedule) Object.assign(upd, { nextSpawnAt: null, noticeAt: null, noticeSent: false });
    await State.updateOne({ guildId }, upd);
    if (consumeSchedule) await ensureSchedule(await getState(guildId));
    return run.toObject();
  } catch (e) {
    await State.updateOne({ guildId, activeRunId: runId }, { activeRunId: null });
    throw e;
  }
}

const clearActive = (guildId, runId) => State.updateOne({ guildId, activeRunId: runId }, { activeRunId: null });

/** Entrada atómica: cobra, registra al jugador y suma al pozo solo si el lobby sigue abierto y con sitio. Sin dobles cobros. */
async function join(runId, userId, { guildId = null } = {}) {
  const run0 = await Run.findById(runId).lean();
  if (!run0 || (guildId && run0.guildId !== guildId)) throw new RumbleError('notFound');
  if (run0.status !== 'lobby' || run0.lobbyEndsAt <= new Date()) throw new RumbleError('closed');
  if (await Player.exists({ runId, userId })) throw new RumbleError('already');
  if (run0.playerCount >= run0.maxPlayers) throw new RumbleError('full');
  const fee = run0.entryFee;
  if (fee > 0) {
    try { await removeCoinks(userId, fee, { type: 'rumble_entry', reason: `rumble ${runId}`, guildId: run0.guildId }); }
    catch (e) { if (e instanceof InsufficientFundsError) throw new RumbleError('funds', { price: fee }); throw e; }
  }
  const refund = () => (fee > 0 ? addCoinks(userId, fee, { type: 'rumble_refund', reason: `rumble entry rejected ${runId}`, guildId: run0.guildId }).catch((e) => console.error('[rumble] FALLÓ reembolso', userId, fee, e)) : null);
  let player;
  try { player = await Player.create({ runId, userId, paid: fee }); }
  catch (e) { await refund(); if (e.code === 11000) throw new RumbleError('already'); throw e; }
  const run = await Run.findOneAndUpdate({ _id: runId, status: 'lobby', lobbyEndsAt: { $gt: new Date() }, playerCount: { $lt: run0.maxPlayers } }, { $inc: { playerCount: 1, pool: fee } }, { new: true });
  if (!run) {
    await Player.deleteOne({ _id: player._id });
    await refund();
    const now = await Run.findById(runId).lean();
    throw new RumbleError(now && now.status === 'lobby' && now.playerCount >= now.maxPlayers ? 'full' : 'closed');
  }
  await Player.updateOne({ _id: player._id }, { counted: true });
  return { run, fee };
}

// ------------------------------------------------------------------ cancelar / reembolsar
/** Cancela un lobby (o uno que no llegó al mínimo) y reembolsa. Reentrante: el scheduler reanuda reembolsos pendientes. */
async function cancel(runId, reason = 'admin') {
  const run = await Run.findOneAndUpdate({ _id: runId, status: { $in: ['lobby', 'starting'] } }, { status: 'cancelled', reason, finishedAt: new Date() }, { new: true });
  if (!run) return null;
  await refundAll(runId);
  await clearActive(run.guildId, run._id);
  return run;
}

async function refundAll(runId) {
  const run = await Run.findOne({ _id: runId, status: 'cancelled' }).lean();
  if (!run) return false;
  for (;;) {
    const p = await Player.findOneAndUpdate({ runId, refunded: false }, { refunded: true });
    if (!p) break;
    if (!(p.paid > 0)) continue;
    try { await addCoinks(p.userId, p.paid, { type: 'rumble_refund', reason: `rumble cancelled ${runId}`, guildId: run.guildId }); }
    catch (e) { console.error('[rumble] ERROR reembolsando', p.userId, p.paid, e); await Player.updateOne({ _id: p._id }, { refunded: false }); return false; }
  }
  await Run.updateOne({ _id: runId }, { refundDone: true });
  return true;
}

/** Jugadores que pagaron pero nunca llegaron a contarse (caída justo en la entrada): se les reembolsa. */
async function refundOrphans() {
  const cutoff = new Date(Date.now() - 5 * 60_000);
  for (;;) {
    const p = await Player.findOneAndUpdate({ counted: false, refunded: false, createdAt: { $lt: cutoff } }, { refunded: true });
    if (!p) return;
    if (p.paid > 0) await addCoinks(p.userId, p.paid, { type: 'rumble_refund', reason: `rumble orphan ${p.runId}` }).catch((e) => console.error('[rumble] huérfano', e));
  }
}

// ------------------------------------------------------------------ preparación: equipo + boosts (con consumo y tope)
/** Lee equipo y boosts de un jugador, gasta lo que corresponde (1 carga por boost, 1 uso por exclusivo equipado, el Remache salva uno) y guarda su fuerza. */
async function prepareLoadout(player, mod) {
  const user = await User.findOne({ discordId: player.userId }).lean();
  const eq = user?.piggy?.equipped || {};
  const gear = SLOTS.map((s) => eq[s]).filter((id) => id && ITEMS[id]);
  const bonusGear = Math.min(CFG.gearCap, gear.reduce((a, id) => a + ITEMS[id].bonus, 0)) * mod.gearFactor;
  // boosts: se aplican (y se gasta 1 carga) solo si la carga se descuenta de verdad -> nunca se aplica un boost que ya no tienes
  const used = [];
  for (const k of Object.keys(BOOST_POWER)) {
    if (!((user?.piggy?.boosts?.[k] || 0) > 0)) continue;
    const r = await User.updateOne({ discordId: player.userId, [`piggy.boosts.${k}`]: { $gt: 0 } }, { $inc: { [`piggy.boosts.${k}`]: -1 } });
    if ((r.modifiedCount ?? r.nModified ?? 0) > 0) used.push(k);
  }
  // desgaste de exclusivos (como en expediciones); Remache = el más caro por uso no gasta
  let mendSlot = null;
  if (used.includes('mend')) {
    const cost = (it) => (SHOP_PRICE[it.rarity] || 1500) / it.maxUses;
    for (const slot of SLOTS) { const it = ITEMS[eq[slot]]; if (it?.maxUses && (mendSlot === null || cost(it) > cost(ITEMS[eq[mendSlot]]))) mendSlot = slot; }
  }
  for (const slot of SLOTS) {
    const id = eq[slot]; const it = ITEMS[id];
    if (!it?.maxUses || slot === mendSlot) continue;
    const left = (user.piggy.equippedUses?.[slot] ?? it.maxUses) - 1;
    const set = left <= 0 ? { [`piggy.equipped.${slot}`]: null, [`piggy.equippedUses.${slot}`]: null } : { [`piggy.equippedUses.${slot}`]: left };
    await User.updateOne({ discordId: player.userId, [`piggy.equipped.${slot}`]: id }, { $set: set });
  }
  const bonusBoost = used.reduce((a, k) => a + BOOST_POWER[k], 0) * mod.boostFactor;
  const bonus = Math.min(CFG.maxBonus, bonusGear + bonusBoost); // TOPE: nadie pasa de 1 + maxBonus
  const power = Number(((1 + bonus) ** mod.spread).toFixed(4));
  return { power, gear, boosts: used, mended: mendSlot ? eq[mendSlot] : null, revive: perksOf(eq).revive };
}

// ------------------------------------------------------------------ plan de eliminaciones (auditable)
const wpick = (items, weightOf) => { // crypto.randomInt ponderado: devuelve {item, roll, total}
  const ws = items.map((x) => Math.max(1, Math.round(weightOf(x))));
  const total = ws.reduce((a, b) => a + b, 0);
  const roll = crypto.randomInt(0, total);
  let acc = 0;
  for (let i = 0; i < items.length; i++) { if (roll < acc + ws[i]) return { item: items[i], roll, total, range: [acc, acc + ws[i]], i }; acc += ws[i]; }
  return { item: items[items.length - 1], roll, total, range: [0, total], i: items.length - 1 };
};
const rnd = (n) => crypto.randomInt(0, n);

/**
 * Elige al ganador con crypto.randomInt ponderado por fuerza y construye las rondas de eliminación (los débiles caen antes).
 * players: [{userId, power, gear, boosts, revive}]. Devuelve { plan, winnerId, draw }.
 */
function buildPlan(players, modId) {
  const mod = MODIFIERS[modId] || MODIFIERS.none;
  const N = players.length;
  const W = wpick(players, (p) => p.power * 1000);
  const winner = W.item;
  const weaponOf = (p) => p.gear.find((id) => ITEMS[id]?.type === 'weapon') || null;
  const blocks = new Map(players.map((p) => [p.userId, p.boosts.includes('shield') ? mod.shieldBlocks : 0]));
  const revived = new Set();
  // quien lleva Apuesta y no gana puede caer en la primera ronda (el riesgo a cambio de +fuerza)
  const busts = players.filter((p) => p.userId !== winner.userId && p.boosts.includes('gamble') && rnd(100) < GAMBLE_BUST).map((p) => p.userId);
  const alive = new Set(players.map((p) => p.userId));
  const by = new Map(players.map((p) => [p.userId, p]));
  const order = []; // eliminados en orden
  const rounds = Math.min(mod.maxRounds || CFG.maxRounds, N - 1);
  const plan = [];
  let toGo = N - 1;
  const victimsLog = [];
  for (let r = 0; r < rounds; r++) {
    const count = Math.ceil(toGo / (rounds - r));
    const entries = [];
    for (let k = 0; k < count; k++) {
      const pool = [...alive].filter((id) => id !== winner.userId);
      if (!pool.length) break;
      let vid = null;
      const bust = r === 0 ? busts.find((id) => alive.has(id)) : null;
      for (let tries = 0; tries < 6 && !vid; tries++) {
        const cand = bust && tries === 0 ? bust : wpick(pool, (id) => 1e6 / by.get(id).power ** 2).item; // inverso de la fuerza
        const p = by.get(cand);
        const others = [...alive].filter((id) => id !== cand);
        const killer = others.length ? wpick(others, (id) => by.get(id).power * 1000).item : null;
        if (cand !== bust && blocks.get(cand) > 0 && pool.length > 1) { blocks.set(cand, blocks.get(cand) - 1); entries.push({ userId: cand, killerId: killer, cause: 'shield', variant: rnd(9), saved: 'shield' }); continue; }
        if (cand !== bust && !revived.has(cand) && p.revive > 0 && rnd(1000) < Math.min(REVIVE_CAP, p.revive) * 1000 && pool.length > 1) { revived.add(cand); entries.push({ userId: cand, killerId: killer, cause: 'revive', variant: rnd(9), saved: 'revive' }); continue; }
        vid = cand;
        let cause = 'weapon', kid = killer;
        if (cand === bust) { cause = 'gamble'; kid = null; }
        else if (!kid || !weaponOf(by.get(kid)) || rnd(100) >= 45) { const c = ['mud', 'splash', 'truffle', 'betray'][rnd(4)]; cause = c; kid = c === 'mud' || c === 'splash' ? null : killer; if ((c === 'truffle' || c === 'betray') && !kid) cause = 'mud'; }
        entries.push({ userId: vid, killerId: kid, cause, variant: rnd(9), weapon: cause === 'weapon' ? weaponOf(by.get(kid)) : null, saved: null });
      }
      if (!vid) { const v = pool[rnd(pool.length)]; entries.push({ userId: v, killerId: null, cause: 'mud', variant: rnd(9), saved: null }); vid = v; }
      alive.delete(vid); order.push(vid); victimsLog.push(vid);
    }
    toGo -= entries.filter((e) => !e.saved).length;
    plan.push(entries);
  }
  // puestos finales: último eliminado = 2.º, etc.
  const total = order.length;
  const placeOf = new Map(order.map((id, i) => [id, total + 1 - i]));
  for (const round of plan) for (const e of round) if (!e.saved) e.place = placeOf.get(e.userId);
  const draw = {
    at: new Date(), method: 'winner: crypto.randomInt weighted by power (x1000); elimination order: crypto.randomInt weighted by 1/power^2; winner never eliminated',
    modifier: modId, totalWeight: W.total, roll: W.roll, range: W.range, winnerId: winner.userId,
    players: players.map((p) => ({ userId: p.userId, power: p.power, gear: p.gear, boosts: p.boosts })), order,
  };
  return { plan, winnerId: winner.userId, draw, weaponOf: (id) => weaponOf(by.get(id)) };
}

// ------------------------------------------------------------------ iniciar (lobby -> running)
/** Pasa un lobby vencido a partida: comprueba el mínimo, gasta equipo/boosts, planifica y guarda el plan. Reentrante tras un reinicio. */
async function begin(runId) {
  const now = new Date();
  const run = await Run.findOneAndUpdate(
    { _id: runId, $or: [{ status: 'lobby', lobbyEndsAt: { $lte: now } }, { status: 'starting', $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] }] },
    { status: 'starting', lockUntil: new Date(Date.now() + 90_000) }, { new: true }
  );
  if (!run) return null;
  const players = await Player.find({ runId, counted: true }).lean();
  if (players.length < run.minPlayers) { await Run.updateOne({ _id: runId }, { lockUntil: null }); return { cancelled: await cancel(runId, 'min') }; }
  const mod = MODIFIERS[run.modifier] || MODIFIERS.none;
  const prepared = [];
  for (const p of players) {
    let info = { power: p.power, gear: p.gear, boosts: p.boosts, revive: 0 };
    if (!p.consumed) {
      const first = await Player.findOneAndUpdate({ _id: p._id, consumed: false }, { consumed: true }); // marca antes de gastar: nunca se gasta dos veces
      if (first) {
        info = await prepareLoadout(p, mod);
        await Player.updateOne({ _id: p._id }, { power: info.power, gear: info.gear, boosts: info.boosts, mended: info.mended });
      }
    } else {
      const u = await User.findOne({ discordId: p.userId }).select('piggy.equipped').lean();
      info.revive = perksOf(u?.piggy?.equipped).revive;
    }
    prepared.push({ userId: p.userId, ...info, revive: info.revive || 0 });
  }
  const { plan, winnerId, draw } = buildPlan(prepared, run.modifier);
  const done = await Run.findOneAndUpdate({ _id: runId, status: 'starting', startedAt: null }, { status: 'running', plan, winnerId, draw, aliveAtStart: prepared.length, startedAt: new Date(), lockUntil: null, cursor: 0 }, { new: true });
  return { run: done || (await Run.findById(runId).lean()) };
}

// ------------------------------------------------------------------ final: multiplicador, pago y reclamos
function drawMultiplier(weightsText, modId) {
  const boost = (MODIFIERS[modId] || MODIFIERS.none).multBoost;
  const list = parseMult(weightsText).map((x) => ({ ...x, w: x.v >= 5 ? Math.round(x.w * boost) : x.w }));
  const r = wpick(list, (x) => x.w);
  return { multiplier: r.item.v, roll: r.roll, total: r.total, range: r.range, weights: list.map((x) => ({ v: x.v, w: x.w })) };
}

/** Tira el multiplicador (una sola vez), calcula el premio y lo acredita al ganador (una sola vez). */
async function settle(runId) {
  let run = await Run.findOne({ _id: runId, status: 'running' }).lean();
  if (!run) return null;
  if (run.multiplier === null || run.multiplier === undefined) {
    const d = drawMultiplier(run.multWeights, run.modifier);
    let payout = Math.floor(run.pool * d.multiplier), capped = false;
    if (run.maxMultiplierPool > 0 && payout > run.maxMultiplierPool) { payout = run.maxMultiplierPool; capped = true; }
    await Run.findOneAndUpdate({ _id: runId, multiplier: null }, { multiplier: d.multiplier, payout, capped, multDraw: d });
    run = await Run.findById(runId).lean();
  }
  if (!run.payoutDone && run.payout > 0) {
    const mark = await Run.findOneAndUpdate({ _id: runId, payoutDone: false }, { payoutDone: true });
    if (mark) {
      try { await addCoinks(run.winnerId, run.payout, { type: 'rumble_win', reason: `rumble ${runId} x${run.multiplier}`, guildId: run.guildId }); } // cuenta para el leaderboard mensual
      catch (e) { console.error('[rumble] ERROR pagando', runId.toString(), e); await Run.updateOne({ _id: runId }, { payoutDone: false }); return null; }
    }
  } else if (!run.payoutDone) await Run.updateOne({ _id: runId }, { payoutDone: true });
  await createClaims(await Run.findById(runId).lean());
  return Run.findOneAndUpdate({ _id: runId, status: 'running' }, { status: 'finished', finishedAt: new Date(), lockUntil: null }, { new: true });
}

/** Registros de entrega manual (NFT puestos 1-3 y cripto): el mismo flujo de Reclamar con wallet de la Lootbox Especial. */
async function createClaims(run) {
  let WalletLink = null;
  try { WalletLink = require('../models/WalletLink'); } catch { /* opcional */ }
  const placeUser = new Map([[1, run.winnerId]]);
  for (const round of run.plan) for (const e of round) if (!e.saved && e.place <= NFT_PLACES) placeUser.set(e.place, e.userId);
  const docs = [];
  for (const s of run.nftSlots || []) if (s.place <= NFT_PLACES && placeUser.has(s.place)) docs.push({ place: s.place, userId: placeUser.get(s.place), kind: 'nft', label: s.label, note: '' });
  if (run.crypto?.amount && placeUser.has(run.crypto.place || 1)) {
    const place = run.crypto.place || 1;
    docs.push({ place, userId: placeUser.get(place), kind: 'crypto', label: [run.crypto.amount, run.crypto.network ? `(${run.crypto.network})` : ''].filter(Boolean).join(' '), note: run.crypto.note || '' });
  }
  for (const d of docs) {
    const link = WalletLink ? await WalletLink.findOne({ discordId: d.userId }).select('address').lean().catch(() => null) : null;
    await Claim.updateOne({ lootboxId: run._id, place: d.place, kind: d.kind }, { $setOnInsert: { userId: d.userId, label: d.label, note: d.note, guildId: run.guildId, source: 'rumble', walletHint: link?.address || null } }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
  }
  return docs.length;
}

module.exports = {
  RumbleError, parseWindows, parseMult, expectedMult, effective, getState, saveConfig, pickNextSpawn, ensureSchedule, reschedule,
  createLobby, clearActive, join, cancel, refundAll, refundOrphans, prepareLoadout, buildPlan, begin, drawMultiplier, settle, createClaims, BOOST_POWER,
};
