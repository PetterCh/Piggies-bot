// Lootbox Especial (solo admin) — LÓGICA. Sin Discord aquí: lo usan el comando, el scheduler y la mini app web.
//  - Entrada atómica: se cobra con economy.removeCoinks (un solo update con filtro de saldo) y el registro se hace con operaciones
//    condicionales; si algo falla se revierte y se reembolsa. Un doble clic nunca deja un doble cobro.
//  - Sorteo auditable: crypto.randomInt ponderado por tickets; se guarda la foto de participantes, cada tirada y el rango que cayó.
//  - Pagos idempotentes: cada puesto se marca (paidAt) antes de acreditar; si el bot se cae, el scheduler reanuda.
//  - NFT y cripto: NO se envían; se crea un registro (SpecialLootboxClaim) para entrega manual del admin.
const crypto = require('node:crypto');
const config = require('../config');
const SpecialLootbox = require('../models/SpecialLootbox');
const Entry = require('../models/SpecialLootboxEntry');
const Claim = require('../models/SpecialLootboxClaim');
const { addCoinks, removeCoinks, InsufficientFundsError } = require('../utils/economy');
const { UserError } = require('../utils/helpers');

const CFG = config.specialLootbox;
const PLACES = 5;
const NFT_PLACES = 3;
const RARITY = { 1: 'legendary', 2: 'epic', 3: 'rare', 4: 'uncommon', 5: 'common' };

/** Error "esperado": `code` identifica el texto (clave i18n slb.err.<code>) y `vars` sus datos. */
class SlbError extends UserError {
  constructor(code, vars = {}) { super(code); this.name = 'SlbError'; this.code = code; this.vars = vars; }
}

// ---------------------------------------------------------------- validaciones
/** "40,25,15,12,8" | "40/25/15/12/8" | "40% 25% ..." -> puntos básicos [4000,...]. Debe haber 5 valores y sumar 100 %. */
function parseCurve(input) {
  const parts = String(input ?? '').replace(/%/g, '').split(/[\s,;/|]+/).filter(Boolean);
  if (parts.length !== PLACES) throw new SlbError('curveCount', { n: PLACES });
  const bp = parts.map((p) => {
    const v = Number(p.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new SlbError('curveNum');
    return Math.round(v * 100);
  });
  const sum = bp.reduce((a, b) => a + b, 0);
  if (sum !== 10_000) throw new SlbError('curveSum', { sum: (sum / 100).toFixed(2).replace(/\.?0+$/, '') });
  return bp;
}
const curveText = (bp) => bp.map((v) => `${v / 100}%`).join(' / ');

/** URL https:// válida para banner (no se descarga en el servidor, así que no hay riesgo de SSRF). */
function parseImageUrl(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  let u;
  try { u = new URL(s); } catch { throw new SlbError('imageUrl'); }
  if (u.protocol !== 'https:' || s.length > 400 || /\s/.test(s) || u.username || u.password) throw new SlbError('imageUrl');
  return u.toString();
}

const MAGIC = [['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]], ['image/gif', [0x47, 0x49, 0x46, 0x38]]];
function sniffImage(buf) {
  for (const [type, sig] of MAGIC) if (sig.every((b, i) => buf[i] === b)) return type;
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
/** Descarga un adjunto de Discord (solo cdn/media.discordapp) y lo valida. Devuelve { data, type }. */
async function fetchAttachment(att) {
  let u;
  try { u = new URL(att?.url); } catch { throw new SlbError('imageFile'); }
  if (u.protocol !== 'https:' || !/^(cdn|media)\.discordapp\.(com|net)$/.test(u.hostname)) throw new SlbError('imageFile');
  if (att.size > CFG.maxImageBytes) throw new SlbError('imageBig', { mb: CFG.maxImageBytes / 1048576 });
  const res = await fetch(u, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new SlbError('imageFile');
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > CFG.maxImageBytes) throw new SlbError('imageBig', { mb: CFG.maxImageBytes / 1048576 });
  const type = sniffImage(data);
  if (!type) throw new SlbError('imageFile');
  return { data, type };
}

/** Imagen desde un enlace: si es del CDN de Discord (p. ej. una imagen subida a cualquier canal) se descarga y guarda en MongoDB, porque esos enlaces caducan;
 *  cualquier otra URL https:// se guarda tal cual (sin descargarla). Devuelve { image } | { imageUrl }. */
async function imageFromLink(input) {
  const s = String(input || '').trim();
  let host = '';
  try { host = new URL(s).hostname; } catch { throw new SlbError('imageUrl'); }
  if (/^(cdn|media)\.discordapp\.(com|net)$/.test(host)) return { image: await fetchAttachment({ url: s }) };
  return { imageUrl: parseImageUrl(s) };
}

const cut = (s, n) => String(s ?? '').trim().slice(0, n);

// ---------------------------------------------------------------- reparto
/** Reparto del pozo entre `k` puestos ocupados: las partes de los puestos vacíos se reparten proporcionalmente entre los ocupados.
 *  Usa enteros; el resto del redondeo va al 1.er puesto, así la suma es EXACTAMENTE el pozo. */
function splitPool(total, curveBp, k) {
  k = Math.min(Math.max(k, 0), PLACES);
  if (!k || total <= 0) return Array(k).fill(0);
  const used = curveBp.slice(0, k);
  const sum = used.reduce((a, b) => a + b, 0) || 1;
  const parts = used.map((bp) => Math.floor((total * bp) / sum));
  parts[0] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}
const totalPool = (b) => (b.basePool || 0) + (b.entriesPool || 0);

// ---------------------------------------------------------------- crear / editar
function assertCommon(d) {
  if (d.basePool != null && (!Number.isSafeInteger(d.basePool) || d.basePool < 0 || d.basePool > CFG.maxBasePool)) throw new SlbError('base', { max: CFG.maxBasePool });
  if (d.entryFee != null && (!Number.isSafeInteger(d.entryFee) || d.entryFee < 0 || d.entryFee > CFG.maxFee)) throw new SlbError('fee', { max: CFG.maxFee });
  if (d.maxTickets != null && (!Number.isSafeInteger(d.maxTickets) || d.maxTickets < 1 || d.maxTickets > CFG.maxTicketsPerUser)) throw new SlbError('tickets', { max: CFG.maxTicketsPerUser });
  if (d.durationMs != null && (d.durationMs < CFG.minDurationMs || d.durationMs > CFG.maxDurationMs)) throw new SlbError('duration');
}

/** Normaliza campos opcionales de premios. "-" borra. Devuelve un objeto con solo lo que cambia. */
function prizeFields(o) {
  const out = {};
  const slots = [];
  let touched = false;
  for (let p = 1; p <= NFT_PLACES; p++) {
    const v = o[`nft${p}`];
    if (v === undefined || v === null) continue;
    touched = true;
    if (String(v).trim() !== '-' && String(v).trim()) slots.push({ place: p, label: cut(v, 100) });
  }
  if (touched) out.nftSlotsPatch = slots; // se mezcla con los existentes en update()
  if (o.cryptoAmount !== undefined || o.cryptoNetwork !== undefined || o.cryptoNote !== undefined || o.cryptoPlace !== undefined) {
    out.cryptoPatch = {
      amount: o.cryptoAmount != null ? cut(o.cryptoAmount, 40) : undefined,
      network: o.cryptoNetwork != null ? cut(o.cryptoNetwork, 30) : undefined,
      note: o.cryptoNote != null ? cut(o.cryptoNote, 120) : undefined,
      place: o.cryptoPlace != null ? Math.min(PLACES, Math.max(1, o.cryptoPlace)) : undefined,
    };
  }
  return out;
}

function applyPrizePatch(box, patch) {
  if (patch.nftSlotsPatch) {
    // Los slots con valor reemplazan al puesto; los puestos tocados con "-" se eliminan.
    const touched = new Set((patch.touchedPlaces || []));
    const keep = (box.nftSlots || []).filter((s) => !touched.has(s.place) && !patch.nftSlotsPatch.some((n) => n.place === s.place));
    box.nftSlots = [...keep, ...patch.nftSlotsPatch].sort((a, b) => a.place - b.place);
  }
  if (patch.cryptoPatch) {
    const c = { ...(box.crypto || { place: 1 }) };
    for (const [k, v] of Object.entries(patch.cryptoPatch)) if (v !== undefined) c[k] = v;
    // "-" en monto = quitar el premio cripto
    box.crypto = !c.amount || c.amount === '-' ? null : c;
  }
}

/** data: { guildId, channelId, createdBy, lang, name, description, durationMs, basePool, entryFee, maxTickets, curveBp, imageUrl, image:{data,type},
 *          nft1..3, cryptoAmount/Network/Note/Place, noticeChannelId, pingRoleId, notify1h, notify30m } */
async function create(data) {
  const name = cut(data.name, 80);
  if (!name) throw new SlbError('name');
  const base = data.basePool ?? CFG.defaultBasePool;
  const d = { basePool: base, entryFee: data.entryFee ?? 0, maxTickets: data.maxTickets ?? 1, durationMs: data.durationMs };
  assertCommon(d);
  const box = new SpecialLootbox({
    guildId: data.guildId, channelId: data.channelId, createdBy: data.createdBy, lang: data.lang, name,
    description: cut(data.description, 400), durationMs: d.durationMs, basePool: base, entryFee: d.entryFee, maxTickets: d.maxTickets,
    curveBp: data.curveBp || parseCurve(CFG.defaultCurve), imageUrl: data.imageUrl || null,
    noticeChannelId: data.noticeChannelId || CFG.noticeChannelId || null, pingRoleId: data.pingRoleId || null,
    notify1h: data.notify1h !== false, notify30m: data.notify30m !== false,
  });
  if (data.image) { box.imageData = data.image.data; box.imageType = data.image.type; box.imageRev = 1; }
  const p = prizeFields(data);
  if (p.nftSlotsPatch) applyPrizePatch(box, p);
  if (p.cryptoPatch) { if (!p.cryptoPatch.amount) throw new SlbError('cryptoNeedAmount'); applyPrizePatch(box, p); }
  await box.save();
  return box;
}

/** Edita una caja en borrador o abierta. Las reglas económicas (precio, tickets) se bloquean cuando ya hay tickets vendidos. */
async function update(id, patch) {
  const box = await SpecialLootbox.findById(id).select('+imageData');
  if (!box) throw new SlbError('notFound');
  if (!['draft', 'open'].includes(box.status)) throw new SlbError('notEditable');
  const sold = box.totalTickets > 0;
  const d = {};
  if (patch.basePool != null) d.basePool = patch.basePool;
  if (patch.entryFee != null) d.entryFee = patch.entryFee;
  if (patch.maxTickets != null) d.maxTickets = patch.maxTickets;
  if (patch.durationMs != null) d.durationMs = patch.durationMs;
  assertCommon(d);
  if ((d.entryFee != null && d.entryFee !== box.entryFee) || (d.maxTickets != null && d.maxTickets !== box.maxTickets)) {
    if (sold) throw new SlbError('locked');
  }
  if (patch.name != null) { const n = cut(patch.name, 80); if (!n) throw new SlbError('name'); box.name = n; }
  if (patch.description != null) box.description = cut(patch.description, 400);
  if (d.basePool != null) box.basePool = d.basePool;
  if (d.entryFee != null) box.entryFee = d.entryFee;
  if (d.maxTickets != null) box.maxTickets = d.maxTickets;
  if (patch.curveBp) box.curveBp = patch.curveBp;
  if (patch.channelId && box.status === 'draft') box.channelId = patch.channelId; // el canal de publicación solo cambia antes de abrir
  if (patch.noticeChannelId !== undefined && patch.noticeChannelId !== null) box.noticeChannelId = patch.noticeChannelId;
  if (patch.pingRoleId !== undefined && patch.pingRoleId !== null) box.pingRoleId = patch.pingRoleId;
  if (patch.clearPing) box.pingRoleId = null;
  if (patch.notify1h != null) box.notify1h = patch.notify1h;
  if (patch.notify30m != null) box.notify30m = patch.notify30m;
  if (patch.imageUrl) { box.imageUrl = patch.imageUrl; box.imageData = undefined; box.imageType = null; box.imageRev += 1; }
  if (patch.image) { box.imageData = patch.image.data; box.imageType = patch.image.type; box.imageUrl = null; box.imageRev += 1; }
  if (patch.removeImage) { box.imageUrl = null; box.imageData = undefined; box.imageType = null; box.imageRev += 1; }
  const p = prizeFields(patch);
  const touched = [];
  for (let k = 1; k <= NFT_PLACES; k++) if (patch[`nft${k}`] !== undefined && patch[`nft${k}`] !== null) touched.push(k);
  if (p.nftSlotsPatch) applyPrizePatch(box, { ...p, touchedPlaces: touched });
  if (p.cryptoPatch) applyPrizePatch(box, p);
  if (box.crypto && !box.crypto.amount) box.crypto = null;
  if (d.durationMs != null) {
    box.durationMs = d.durationMs;
    if (box.status === 'open') { // desde AHORA; recalcula las banderas de aviso según lo que falte
      box.endsAt = new Date(Date.now() + d.durationMs);
      box.notified1h = d.durationMs <= 3_600_000;
      box.notified30m = d.durationMs <= 1_800_000;
    }
  }
  box.markModified('nftSlots'); box.markModified('crypto');
  await box.save();
  return box;
}

/** draft -> open (fija endsAt = ahora + duración). Devuelve la caja abierta o null si ya no estaba en borrador. */
async function open(id) {
  const box = await SpecialLootbox.findById(id).select('durationMs status');
  if (!box) throw new SlbError('notFound');
  const now = Date.now();
  return SpecialLootbox.findOneAndUpdate(
    { _id: id, status: 'draft' },
    { status: 'open', startsAt: new Date(now), endsAt: new Date(now + box.durationMs), notified1h: box.durationMs <= 3_600_000, notified30m: box.durationMs <= 1_800_000 },
    { new: true }
  );
}

// ---------------------------------------------------------------- entrada de usuarios
/** Compra `qty` tickets. Lanza SlbError(closed|funds|limit|qty). Devuelve { box, entry, cost, qty }. */
async function enter(id, userId, qty = 1, { guildId = null } = {}) {
  const box0 = await SpecialLootbox.findById(id).select('-imageData').lean();
  if (!box0 || (guildId && box0.guildId !== guildId)) throw new SlbError('notFound');
  if (box0.status !== 'open' || !box0.endsAt || box0.endsAt <= new Date()) throw new SlbError('closed');
  qty = box0.maxTickets > 1 ? Number(qty) : 1;
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > box0.maxTickets) throw new SlbError('qty', { max: box0.maxTickets });
  const cost = box0.entryFee * qty;

  if (cost > 0) {
    try { await removeCoinks(userId, cost, { type: 'special_lootbox_entry', reason: `special lootbox ${id}`, guildId: box0.guildId }); }
    catch (e) { if (e instanceof InsufficientFundsError) throw new SlbError('funds', { price: cost }); throw e; }
  }
  const refund = () => (cost > 0 ? addCoinks(userId, cost, { type: 'special_lootbox_refund', reason: `entry rejected ${id}`, guildId: box0.guildId }).catch((e) => console.error('[slb] FALLÓ reembolso', userId, cost, e)) : null);
  const max = box0.maxTickets;

  // 1) registro del usuario con tope por usuario (condicional + upsert con reintento por carrera)
  let entry = await Entry.findOneAndUpdate({ lootboxId: id, userId, tickets: { $lte: max - qty } }, { $inc: { tickets: qty, paid: cost } }, { new: true });
  let created = false;
  if (!entry) {
    try { entry = await Entry.create({ lootboxId: id, userId, tickets: qty, paid: cost }); created = true; }
    catch (e) {
      if (e.code !== 11000) { await refund(); throw e; }
      entry = await Entry.findOneAndUpdate({ lootboxId: id, userId, tickets: { $lte: max - qty } }, { $inc: { tickets: qty, paid: cost } }, { new: true });
      if (!entry) { await refund(); throw new SlbError('limit', { max }); }
    }
  }
  // 2) el pozo solo crece si la caja SIGUE abierta (el cierre cambia el estado antes de leer los tickets)
  const box = await SpecialLootbox.findOneAndUpdate(
    { _id: id, status: 'open', endsAt: { $gt: new Date() } },
    { $inc: { entriesPool: cost, totalTickets: qty, participants: created ? 1 : 0 } },
    { new: true }
  ).select('-imageData');
  if (!box) { // se cerró entre medias: revierte el registro y reembolsa
    if (created) await Entry.deleteOne({ _id: entry._id }); else await Entry.updateOne({ _id: entry._id }, { $inc: { tickets: -qty, paid: -cost } });
    await refund();
    throw new SlbError('closed');
  }
  return { box, entry, cost, qty };
}

// ---------------------------------------------------------------- sorteo
/** Sorteo ponderado por tickets, sin repetir usuario. Auditable: guarda foto de participantes, tirada y rango. */
function runDraw(participants, pool, curveBp) {
  const snap = [...participants].sort((a, b) => (a.userId < b.userId ? -1 : 1)).map((p) => ({ userId: p.userId, tickets: p.tickets }));
  let remaining = snap.map((p) => ({ ...p }));
  const picks = [];
  for (let place = 1; place <= PLACES && remaining.length; place++) {
    const weight = remaining.reduce((a, p) => a + p.tickets, 0);
    const roll = crypto.randomInt(0, weight); // [0, weight)
    let acc = 0, idx = 0;
    for (; idx < remaining.length; idx++) { if (roll < acc + remaining[idx].tickets) break; acc += remaining[idx].tickets; }
    const w = remaining[idx];
    picks.push({ place, userId: w.userId, tickets: w.tickets, roll, range: [acc, acc + w.tickets], weight, chance: Number((w.tickets / weight).toFixed(6)) });
    remaining.splice(idx, 1);
  }
  const shares = splitPool(pool, curveBp, picks.length);
  const winners = picks.map((p, i) => ({ place: p.place, userId: p.userId, tickets: p.tickets, coinks: shares[i] }));
  return { winners, draw: { at: new Date(), method: 'crypto.randomInt weighted by tickets; one place per user; places drawn 1→5', totalTickets: snap.reduce((a, p) => a + p.tickets, 0), totalPool: pool, curveBp, snapshot: snap, picks } };
}

/** Cierra (open -> drawing) y sortea. `force` ignora endsAt. Reentrante: si quedó en "drawing" sin sorteo, lo completa. */
async function closeAndDraw(id, { force = false } = {}) {
  const now = new Date();
  await SpecialLootbox.findOneAndUpdate({ _id: id, status: 'open', ...(force ? {} : { endsAt: { $lte: now } }) }, { status: 'drawing', closedAt: now });
  const box = await SpecialLootbox.findOne({ _id: id, status: 'drawing', draw: null }).select('-imageData').lean();
  if (!box) return null;
  const entries = await Entry.find({ lootboxId: id, tickets: { $gt: 0 } }).select('userId tickets').lean();
  const { winners, draw } = runDraw(entries, totalPool(box), box.curveBp);
  const done = await SpecialLootbox.findOneAndUpdate({ _id: id, status: 'drawing', draw: null }, { status: 'drawn', winners, draw, payoutDone: winners.length === 0 }, { new: true }).select('-imageData');
  if (!done) return null;
  await createClaims(done);
  return done;
}

/** Registros de entrega manual para NFT (puestos 1-3) y cripto. Idempotente por índice único. */
async function createClaims(box) {
  let WalletLink = null;
  try { WalletLink = require('../models/WalletLink'); } catch { /* opcional */ }
  const byPlace = new Map(box.winners.map((w) => [w.place, w]));
  const docs = [];
  for (const s of box.nftSlots || []) {
    const w = byPlace.get(s.place);
    if (w && s.place <= NFT_PLACES) docs.push({ place: s.place, userId: w.userId, kind: 'nft', label: s.label, note: '' });
  }
  if (box.crypto?.amount) {
    const w = byPlace.get(box.crypto.place || 1);
    if (w) docs.push({ place: w.place, userId: w.userId, kind: 'crypto', label: [box.crypto.amount, box.crypto.network ? `(${box.crypto.network})` : ''].filter(Boolean).join(' '), note: box.crypto.note || '' });
  }
  for (const d of docs) {
    const link = WalletLink ? await WalletLink.findOne({ discordId: d.userId }).select('address').lean().catch(() => null) : null;
    await Claim.updateOne({ lootboxId: box._id, place: d.place, kind: d.kind }, { $setOnInsert: { userId: d.userId, label: d.label, note: d.note, guildId: box.guildId, walletHint: link?.address || null } }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
  }
  return docs.length;
}

/** Acredita los Coinks de cada puesto una sola vez (cuentan para el leaderboard mensual). Devuelve true si todo quedó pagado. */
async function payout(id) {
  const box = await SpecialLootbox.findOne({ _id: id, status: 'drawn' }).select('-imageData').lean();
  if (!box) return false;
  for (const w of box.winners) {
    if (w.paidAt || !(w.coinks > 0)) continue;
    const mark = await SpecialLootbox.findOneAndUpdate({ _id: id, winners: { $elemMatch: { place: w.place, paidAt: null } } }, { $set: { 'winners.$.paidAt': new Date() } });
    if (!mark) continue; // otro proceso ya lo está pagando
    try {
      await addCoinks(w.userId, w.coinks, { type: 'special_lootbox_win', reason: `special lootbox "${box.name}" #${w.place}`, guildId: box.guildId });
    } catch (e) {
      console.error('[slb] ERROR pagando', id.toString(), w.place, e);
      await SpecialLootbox.updateOne({ _id: id, 'winners.place': w.place }, { $set: { 'winners.$.paidAt': null } }); // reintento en el próximo ciclo
      return false;
    }
  }
  await SpecialLootbox.updateOne({ _id: id }, { payoutDone: true });
  return true;
}

// ---------------------------------------------------------------- cancelar
/** Cancela (borrador/abierta) y reembolsa todas las entradas pagadas. Reentrante: el scheduler reanuda reembolsos pendientes. */
async function cancel(id) {
  const box = await SpecialLootbox.findOneAndUpdate({ _id: id, status: { $in: ['draft', 'open'] } }, { status: 'cancelled', closedAt: new Date() }, { new: true }).select('-imageData');
  if (!box) return null;
  await refundAll(id);
  return box;
}

async function refundAll(id) {
  const box = await SpecialLootbox.findOne({ _id: id, status: 'cancelled' }).select('guildId name').lean();
  if (!box) return false;
  for (;;) {
    const e = await Entry.findOneAndUpdate({ lootboxId: id, refunded: false }, { refunded: true });
    if (!e) break;
    if (!(e.paid > 0)) continue;
    try { await addCoinks(e.userId, e.paid, { type: 'special_lootbox_refund', reason: `special lootbox cancelled "${box.name}"`, guildId: box.guildId }); }
    catch (err) { console.error('[slb] ERROR reembolsando', e.userId, e.paid, err); await Entry.updateOne({ _id: e._id }, { refunded: false }); return false; }
  }
  await SpecialLootbox.updateOne({ _id: id }, { refundDone: true });
  return true;
}

// ---------------------------------------------------------------- vistas
/** URL pública de la imagen (adjunto servido por /slb/img o https validada). null = usar la de respaldo. */
function imageUrlFor(box, base = '') {
  if (box.imageType && base) return `${base}/slb/img/${box._id}?v=${box.imageRev || 0}`;
  return box.imageUrl || null;
}

/** Desglose de premios estimado con el pozo actual (5 puestos ocupados). */
function prizeList(box, k = PLACES) {
  const shares = splitPool(totalPool(box), box.curveBp, k);
  return Array.from({ length: PLACES }, (_, i) => ({
    place: i + 1, pct: box.curveBp[i] / 100, coinks: shares[i] ?? Math.floor((totalPool(box) * box.curveBp[i]) / 10_000),
    nft: (box.nftSlots || []).find((s) => s.place === i + 1)?.label || null,
    crypto: box.crypto?.amount && (box.crypto.place || 1) === i + 1 ? [box.crypto.amount, box.crypto.network].filter(Boolean).join(' ') : null,
    rarity: RARITY[i + 1],
  }));
}

/** JSON público para la mini app (sin datos internos). */
function publicView(box, { base = '', mine = null } = {}) {
  return {
    id: String(box._id), name: box.name, description: box.description || '', status: box.status,
    image: imageUrlFor(box, base), endsAt: box.endsAt ? new Date(box.endsAt).getTime() : null,
    basePool: box.basePool, entriesPool: box.entriesPool, totalPool: totalPool(box),
    entryFee: box.entryFee, maxTickets: box.maxTickets, totalTickets: box.totalTickets, participants: box.participants,
    prizes: prizeList(box), mine,
    winners: box.status === 'drawn' ? box.winners.map((w) => ({ place: w.place, userId: w.userId, coinks: w.coinks, tickets: w.tickets, rarity: RARITY[w.place] })) : [],
    draw: box.status === 'drawn' && box.draw ? { at: box.draw.at, method: box.draw.method, totalTickets: box.draw.totalTickets, totalPool: box.draw.totalPool, picks: (box.draw.picks || []).map((p) => ({ place: p.place, tickets: p.tickets, roll: p.roll, range: p.range, weight: p.weight, chance: p.chance })) } : null,
  };
}

module.exports = { SlbError, PLACES, NFT_PLACES, RARITY, parseCurve, curveText, parseImageUrl, fetchAttachment, imageFromLink, sniffImage, splitPool, totalPool, create, update, open, enter, runDraw, closeAndDraw, createClaims, payout, cancel, refundAll, imageUrlFor, prizeList, publicView };
