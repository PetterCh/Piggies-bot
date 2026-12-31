// Piggy Rumble Royale — parte DISCORD: lobby, avisos, motor de rondas (con pausas por rate limit), final y scheduler.
// Todo el estado vive en MongoDB (plan, cursor, locks): tras un reinicio en Railway la partida continúa donde se quedó.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const State = require('../models/RumbleState');
const Run = require('../models/RumbleRun');
const Player = require('../models/RumblePlayer');
const rumble = require('./rumble');
const { t } = require('../utils/i18n');
const { fmt, sleep } = require('../utils/helpers');
const { MODIFIERS, NAMES, TEXTS } = require('../data/rumble');

const CFG = config.rumble;
const EMOJI = config.currency.emoji;
const COLOR = { lobby: 0xffa8c5, running: 0xff7a3d, finished: 0xffc233, cancelled: 0x7f8c8d };
const lang = (run) => run.lang || config.defaultLang;
const ts = (d) => Math.floor(new Date(d).getTime() / 1000);
const driving = new Set(); // partidas que ESTE proceso está narrando (el lock de MongoDB evita duplicados entre procesos)

const modName = (L, id) => `${(MODIFIERS[id] || MODIFIERS.none).emoji} **${(NAMES[L] || NAMES.es)[id]?.[0] || id}** — ${(NAMES[L] || NAMES.es)[id]?.[1] || ''}`;
const prizeText = (L, run) => {
  const lines = [];
  for (const s of run.nftSlots || []) lines.push(t(L, 'rmb.prizeNft', { place: s.place, label: s.label }));
  if (run.crypto?.amount) lines.push(t(L, 'rmb.prizeCrypto', { place: run.crypto.place || 1, label: [run.crypto.amount, run.crypto.network ? `(${run.crypto.network})` : ''].filter(Boolean).join(' ') }));
  return lines.join('\n');
};

// ------------------------------------------------------------------ embeds públicos
function lobbyEmbed(run, status = run.status) {
  const L = lang(run);
  const e = new EmbedBuilder().setColor(COLOR[status] || COLOR.lobby).setTitle(t(L, 'rmb.title'))
    .setDescription(t(L, status === 'lobby' ? 'rmb.lobbyDesc' : status === 'cancelled' ? 'rmb.cancelledDesc' : 'rmb.runningDesc'))
    .addFields(
      { name: t(L, 'rmb.fEntry'), value: run.entryFee > 0 ? `${fmt(run.entryFee)} ${EMOJI}` : t(L, 'rmb.free'), inline: true },
      { name: t(L, 'rmb.fPool'), value: `${fmt(run.pool)} ${EMOJI}`, inline: true },
      { name: t(L, 'rmb.fPlayers'), value: t(L, 'rmb.players', { n: run.playerCount, max: run.maxPlayers, min: run.minPlayers }), inline: true },
      { name: t(L, 'rmb.fModifier'), value: modName(L, run.modifier) },
    );
  if (status === 'lobby') e.addFields({ name: t(L, 'rmb.fStarts'), value: `<t:${ts(run.lobbyEndsAt)}:R> (<t:${ts(run.lobbyEndsAt)}:t>)` });
  const prizes = prizeText(L, run);
  e.addFields({ name: t(L, 'rmb.fPrizes'), value: `${t(L, 'rmb.multHint')}${prizes ? `\n${prizes}` : ''}` });
  return e;
}
const joinRow = (run, disabled = false) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`rmb:join:${run._id}`).setStyle(ButtonStyle.Success).setEmoji('🐷').setLabel(t(lang(run), 'rmb.btnJoin')).setDisabled(disabled || run.status !== 'lobby')
);
const claimRow = (run) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`slb:claim:${run._id}`).setStyle(ButtonStyle.Primary).setEmoji('🎁').setLabel(t(lang(run), 'rmb.btnClaim')) // mismo flujo de reclamo que la Lootbox Especial
);

const getChannel = (client, id) => client.channels.fetch(id).catch(() => null);
const rolePing = (roleId) => (roleId ? { content: `<@&${roleId}>`, allowedMentions: { roles: [roleId] } } : { content: '', allowedMentions: { parse: [] } });

/** Publica el lobby (mensaje con botón Unirme + ping opcional) y guarda su id. */
async function publishLobby(client, run) {
  const ch = await getChannel(client, run.channelId);
  if (!ch) throw new Error('canal no accesible');
  const L = lang(run);
  const msg = await ch.send({ ...rolePing(run.pingRoleId), embeds: [lobbyEmbed(run)], components: [joinRow(run)] });
  await Run.updateOne({ _id: run._id }, { messageId: msg.id });
  return msg;
}

const lastEdit = new Map();
/** Refresca el embed del lobby (máx. 1 edición cada 4 s por partida: rate limits). */
async function refreshLobby(client, run, { force = false } = {}) {
  const fresh = await Run.findById(run._id).lean();
  if (!fresh?.messageId) return;
  if (!force && Date.now() - (lastEdit.get(String(run._id)) || 0) < 4000) return;
  lastEdit.set(String(run._id), Date.now());
  const ch = await getChannel(client, fresh.channelId);
  const msg = await ch?.messages.fetch(fresh.messageId).catch(() => null);
  if (!msg) return;
  const open = fresh.status === 'lobby';
  await msg.edit({ embeds: [lobbyEmbed(fresh)], components: open ? [joinRow(fresh)] : fresh.status === 'cancelled' ? [] : [joinRow(fresh, true)] }).catch((e) => console.error('[rumble] editar lobby', e.message));
}

async function sendNotice(client, state, eff) {
  const L = state.lang || config.defaultLang;
  const ch = eff.channelId && await getChannel(client, eff.channelId);
  if (!ch) return;
  await ch.send({ ...rolePing(eff.pingRoleId), embeds: [new EmbedBuilder().setColor(COLOR.lobby).setTitle(t(L, 'rmb.title')).setDescription(t(L, 'rmb.notice', { at: `<t:${ts(state.nextSpawnAt)}:R>`, fee: eff.entryFee > 0 ? `${fmt(eff.entryFee)} ${EMOJI}` : t(L, 'rmb.free'), min: eff.minPlayers, max: eff.maxPlayers }))] });
}

// ------------------------------------------------------------------ eliminaciones
function elimLine(L, e, run) {
  const bank = (TEXTS[L] || TEXTS.es)[e.cause] || TEXTS.es.mud;
  const raw = bank[(e.variant || 0) % bank.length];
  const w = e.weapon ? `**${t(L, `item.${e.weapon}`)}**` : '';
  const text = raw.replaceAll('{a}', `<@${e.userId}>`).replaceAll('{b}', e.killerId ? `<@${e.killerId}>` : '🐷').replaceAll('{w}', w);
  return e.saved ? text : `💀 ${text}`;
}

async function postRound(client, run, r) {
  const ch = await getChannel(client, run.channelId);
  if (!ch) return;
  const L = lang(run);
  const upto = run.plan.slice(0, r + 1).flat().filter((e) => !e.saved).length;
  const alive = run.aliveAtStart - upto;
  const lines = run.plan[r].map((e) => elimLine(L, e, run));
  const last = r === run.plan.length - 1;
  const embed = new EmbedBuilder().setColor(COLOR.running)
    .setTitle(t(L, last ? 'rmb.finalRound' : 'rmb.round', { r: r + 1, n: run.plan.length }))
    .setDescription(lines.join('\n').slice(0, 4000))
    .setFooter({ text: t(L, 'rmb.alive', { n: alive }) });
  await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
}

/** Narra la partida: intro, rondas con pausas (rate limits) y final. Reentrante gracias a cursor + lockUntil. */
async function drive(client, runId) {
  const key = String(runId);
  if (driving.has(key)) return;
  driving.add(key);
  try {
    const now = new Date();
    const lock = (ms) => new Date(Date.now() + ms);
    const got = await Run.findOneAndUpdate({ _id: runId, status: 'running', $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] }, { lockUntil: lock(45_000) }, { new: true });
    if (!got) return;
    let run = got.toObject ? got.toObject() : got;
    const L = lang(run);
    const ch = await getChannel(client, run.channelId);
    if (!ch) { console.error('[rumble] canal no accesible; reintento luego'); await Run.updateOne({ _id: runId }, { lockUntil: null }); return; }
    if (!run.progressMessageId) { // intro (una sola vez)
      const m = await ch.send({ embeds: [new EmbedBuilder().setColor(COLOR.running).setTitle(t(L, 'rmb.title')).setDescription(t(L, 'rmb.intro', { n: run.aliveAtStart, pool: fmt(run.pool), emoji: EMOJI })).addFields({ name: t(L, 'rmb.fModifier'), value: modName(L, run.modifier) })] });
      await Run.updateOne({ _id: runId }, { progressMessageId: m.id });
      await refreshLobby(client, run, { force: true });
      await sleep(CFG.roundDelayMs);
    }
    for (;;) {
      run = await Run.findById(runId).lean();
      if (!run || run.status !== 'running' || run.cursor >= run.plan.length) break;
      await postRound(client, run, run.cursor);
      await Run.updateOne({ _id: runId, cursor: run.cursor }, { $inc: { cursor: 1 }, lockUntil: lock(45_000) });
      await sleep(CFG.roundDelayMs);
    }
    if (run?.status === 'running') {
      const suspense = await ch.send({ content: t(L, 'rmb.rolling') }).catch(() => null);
      const done = await rumble.settle(runId);
      if (done) { await sleep(2500); await announceFinal(client, done.toObject ? done.toObject() : done, suspense); }
    }
  } catch (e) {
    console.error('[rumble] motor:', e);
    await Run.updateOne({ _id: runId }, { lockUntil: null }).catch(() => {}); // el siguiente ciclo lo retoma
  } finally { driving.delete(key); }
}

async function announceFinal(client, run, suspense = null) {
  const first = await Run.findOneAndUpdate({ _id: run._id, announced: false }, { announced: true });
  if (!first) return;
  await rumble.clearActive(run.guildId, run._id);
  const L = lang(run);
  const ch = await getChannel(client, run.channelId);
  if (!ch) return;
  const podium = new Map([[1, run.winnerId]]);
  for (const round of run.plan) for (const e of round) if (!e.saved && e.place <= 3) podium.set(e.place, e.userId);
  const medal = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const e = new EmbedBuilder().setColor(COLOR.finished).setTitle(t(L, 'rmb.finalTitle'))
    .setDescription(t(L, 'rmb.finalDesc', { winner: `<@${run.winnerId}>`, players: run.aliveAtStart }))
    .addFields(
      { name: t(L, 'rmb.fPodium'), value: [...podium.entries()].sort((a, b) => a[0] - b[0]).map(([p, id]) => `${medal[p]} <@${id}>`).join('\n') },
      { name: t(L, 'rmb.fPayout'), value: run.pool > 0 ? t(L, 'rmb.payoutLine', { pool: fmt(run.pool), mult: run.multiplier, payout: fmt(run.payout), emoji: EMOJI }) + (run.capped ? `\n${t(L, 'rmb.capped')}` : '') : t(L, 'rmb.noPool') },
      { name: t(L, 'rmb.fModifier'), value: modName(L, run.modifier) },
    );
  const prizes = prizeText(L, run);
  const hasClaims = (run.nftSlots?.length || run.crypto?.amount);
  if (hasClaims) e.addFields({ name: t(L, 'rmb.fPrizes'), value: `${prizes}\n${t(L, 'rmb.claimHint')}` });
  const payload = { content: '', embeds: [e], components: hasClaims ? [claimRow(run)] : [], allowedMentions: { users: [run.winnerId] } };
  if (suspense) await suspense.edit(payload).catch(() => ch.send(payload)); else await ch.send(payload);
  await refreshLobby(client, run, { force: true });
  if (hasClaims) notifyClaimAdmins(client, run).catch(() => {});
}

/** Aviso a admins (canal de logs) de que hay premios NFT/cripto pendientes de entrega. */
async function notifyClaimAdmins(client, run) {
  const { notifyAdmins } = require('../utils/adminLog');
  const L = lang(run);
  await notifyAdmins(client, { embeds: [new EmbedBuilder().setColor(COLOR.finished).setTitle(t(L, 'rmb.adminClaimTitle')).setDescription(t(L, 'rmb.adminClaimDesc', { winner: `<@${run.winnerId}>`, prizes: prizeText(L, run) }))] });
}

/** Lobby cancelado (admin o mínimo no alcanzado): actualiza el embed y avisa. */
async function announceCancel(client, run) {
  const L = lang(run);
  await refreshLobby(client, { ...run, status: 'cancelled' }, { force: true });
  const ch = await getChannel(client, run.channelId);
  await ch?.send({ content: t(L, run.reason === 'min' ? 'rmb.cancelMin' : 'rmb.cancelAdmin', { min: run.minPlayers }), allowedMentions: { parse: [] } }).catch(() => {});
}

// ------------------------------------------------------------------ scheduler
async function startRun(client, run) {
  const r = await rumble.begin(run._id);
  if (!r) return;
  if (r.cancelled) return announceCancel(client, r.cancelled.toObject ? r.cancelled.toObject() : r.cancelled);
  if (r.run) drive(client, r.run._id).catch((e) => console.error('[rumble] drive', e));
}

async function tick(client) {
  const now = new Date();
  await rumble.refundOrphans().catch((e) => console.error('[rumble] huérfanos', e));
  for (const run of await Run.find({ status: 'cancelled', refundDone: false }).lean()) await rumble.refundAll(run._id);
  for (const run of await Run.find({ status: 'finished', announced: false }).lean()) await announceFinal(client, run);
  for (const state0 of await State.find({}).lean()) {
    const state = await rumble.ensureSchedule(state0).then((s) => (s.toObject ? s.toObject() : s));
    const eff = rumble.effective(state);
    if (state.activeRunId) {
      const run = await Run.findById(state.activeRunId).lean();
      if (!run) { await rumble.clearActive(state.guildId, state.activeRunId); continue; }
      if (run.status === 'lobby' && run.lobbyEndsAt <= now) await startRun(client, run);
      else if (run.status === 'lobby') await refreshLobby(client, run).catch(() => {});
      else if (run.status === 'starting') await startRun(client, run);
      else if (run.status === 'running') drive(client, run._id).catch((e) => console.error('[rumble] drive', e));
      else await rumble.clearActive(state.guildId, run._id);
      if (state.nextSpawnAt && state.nextSpawnAt <= now && !state.paused) await rumble.reschedule(state.guildId); // la ventana pasó con otra partida en curso: se sortea la siguiente
      continue;
    }
    if (state.paused) continue;
    if (state.nextSpawnAt && !state.noticeSent && state.noticeAt && state.noticeAt <= now && now < state.nextSpawnAt) {
      const flag = await State.findOneAndUpdate({ _id: state._id, noticeSent: false }, { noticeSent: true });
      if (flag) await sendNotice(client, state, eff).catch((e) => console.error('[rumble] aviso', e));
    }
    if (state.nextSpawnAt && state.nextSpawnAt <= now) {
      try {
        const run = await rumble.createLobby(state.guildId, { source: 'auto', consumeSchedule: true });
        await publishLobby(client, run);
      } catch (e) {
        if (e.code === 'noChannel') console.warn('[rumble] falta RUMBLE_CHANNEL_ID (o canal en el panel): no se puede abrir el lobby');
        else console.error('[rumble] abrir lobby:', e);
      }
    }
  }
}

module.exports = { lobbyEmbed, joinRow, claimRow, publishLobby, refreshLobby, announceCancel, announceFinal, startRun, drive, tick, prizeText, modName, lang };
