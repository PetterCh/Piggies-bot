// Lootbox Especial — parte DISCORD: embed con desglose del pozo, botones, avisos 1 h / 30 min, revelado escalonado y entregas NFT/cripto.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const SpecialLootbox = require('../models/SpecialLootbox');
const Claim = require('../models/SpecialLootboxClaim');
const slb = require('./specialLootbox');
const { t } = require('../utils/i18n');
const { fmt, sleep } = require('../utils/helpers');
const { notifyAdmins } = require('../utils/adminLog');

const EMOJI = config.currency.emoji;
const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉', 4: '4️⃣', 5: '5️⃣' };
const COLOR = { legendary: 0xffc233, epic: 0xb15cff, rare: 0x3b9dff, uncommon: 0x42d77d, common: 0xb8b8c8 };
const REVEAL_DELAY_MS = 2800;

const lang = (box) => box.lang || config.defaultLang;
const base = () => require('../web/piggies').publicBaseUrl();
/** Banner: adjunto/URL del admin, o imagen por defecto (SLB_DEFAULT_IMAGE_URL o /app/lootbox-default.png si hay PUBLIC_URL). */
const bannerUrl = (box) => slb.imageUrlFor(box, base()) || config.specialLootbox.defaultImageUrl || (base() ? `${base()}/app/lootbox-default.png` : null);

/** "500,000 + 12,000 = 512,000" — el mismo desglose se ve en Discord y en la mini app. */
const poolLine = (L, box) => t(L, 'slb.poolLine', { base: fmt(box.basePool), entries: fmt(box.entriesPool), total: fmt(slb.totalPool(box)), emoji: EMOJI });

function prizeLines(L, box, winners = null) {
  const byPlace = new Map((winners || []).map((w) => [w.place, w]));
  const list = slb.prizeList(box, winners ? Math.max(winners.length, 1) : slb.PLACES);
  const lines = [];
  for (const p of list) {
    if (winners && !byPlace.has(p.place)) continue;
    const w = byPlace.get(p.place);
    const extras = [p.nft ? t(L, 'slb.nftTag', { label: p.nft }) : null, p.crypto ? t(L, 'slb.cryptoTag', { label: p.crypto }) : null].filter(Boolean);
    const coinks = w ? w.coinks : p.coinks;
    lines.push(`${MEDAL[p.place]} ${w ? `<@${w.userId}> — ` : ''}**${fmt(coinks)}** ${EMOJI} (${p.pct}%)${extras.length ? ` + ${extras.join(' + ')}` : ''}`);
  }
  return lines.join('\n');
}

function buildEmbed(box) {
  const L = lang(box);
  const e = new EmbedBuilder().setTitle(`🎁 ${box.name}`).setColor(0xffc233);
  const img = bannerUrl(box);
  if (img) e.setImage(img);
  const entry = (box.entryFee > 0 ? t(L, 'slb.fee', { price: fmt(box.entryFee), emoji: EMOJI }) : t(L, 'slb.free')) + '\n' + (box.maxTickets > 1 ? t(L, 'slb.maxTix', { max: box.maxTickets }) : t(L, 'slb.oneTix'));
  if (box.status === 'open') {
    const ts = Math.floor(new Date(box.endsAt).getTime() / 1000);
    e.setDescription([box.description, t(L, 'slb.openDesc', { when: `<t:${ts}:R>`, at: `<t:${ts}:f>` })].filter(Boolean).join('\n\n'));
  } else if (box.status === 'cancelled') {
    e.setColor(0x7f8c8d).setDescription(t(L, 'slb.cancelledDesc'));
  } else if (box.status === 'draft') {
    e.setColor(0x7f8c8d).setDescription(t(L, 'slb.draftDesc'));
  } else {
    e.setDescription(box.status === 'drawn' ? t(L, 'slb.drawnDesc') : t(L, 'slb.drawingDesc'));
  }
  e.addFields(
    { name: t(L, 'slb.fPool'), value: poolLine(L, box) },
    { name: t(L, 'slb.fEntry'), value: entry, inline: true },
    { name: t(L, 'slb.fPlayers'), value: t(L, 'slb.players', { players: fmt(box.participants), tickets: fmt(box.totalTickets) }), inline: true },
    { name: box.status === 'drawn' ? t(L, 'slb.fWinners') : t(L, 'slb.fPrizes'), value: prizeLines(L, box, box.status === 'drawn' ? box.winners : null) || t(L, 'slb.noWinners') }
  );
  if (box.status === 'open') e.setFooter({ text: t(L, 'slb.footerOpen') });
  return e;
}

const buildRow = (box, disabled = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`slb:join:${box._id}`).setStyle(ButtonStyle.Success).setEmoji('🎟️')
      .setLabel(t(lang(box), box.maxTickets > 1 ? 'slb.btnBuy' : 'slb.btnJoin')).setDisabled(disabled || box.status !== 'open')
  );

const claimRow = (box) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`slb:claim:${box._id}`).setStyle(ButtonStyle.Primary).setEmoji('🎁').setLabel(t(lang(box), 'slb.btnClaim'))
);

const lastEdit = new Map();
const lastPool = new Map();
/** Actualiza el mensaje original (embed + botón). `force` ignora el límite de 5 s por caja. */
async function refreshMessage(client, boxOrId, { force = false } = {}) {
  const box = typeof boxOrId === 'object' && boxOrId.name ? boxOrId : await SpecialLootbox.findById(boxOrId).select('-imageData').lean();
  if (!box?.messageId) return false;
  const key = String(box._id);
  if (!force && Date.now() - (lastEdit.get(key) || 0) < 5000) return false;
  lastEdit.set(key, Date.now());
  lastPool.set(key, `${box.entriesPool}/${box.totalTickets}/${box.status}`);
  try {
    const ch = await client.channels.fetch(box.channelId);
    const msg = await ch.messages.fetch(box.messageId);
    await msg.edit({ embeds: [buildEmbed(box)], components: [buildRow(box)] });
    return true;
  } catch (e) { console.error('[slb] no pude editar el mensaje:', e.message); return false; }
}
const needsRefresh = (box) => lastPool.get(String(box._id)) !== `${box.entriesPool}/${box.totalTickets}/${box.status}`;

/** Publica la caja (ya en estado open) en su canal y guarda el messageId. */
async function publish(client, box) {
  const ch = await client.channels.fetch(box.channelId);
  const msg = await ch.send({ embeds: [buildEmbed(box)], components: [buildRow(box)], allowedMentions: { parse: [] } });
  await SpecialLootbox.updateOne({ _id: box._id }, { messageId: msg.id });
  box.messageId = msg.id;
  lastPool.set(String(box._id), `${box.entriesPool}/${box.totalTickets}/${box.status}`);
  return msg;
}

// ---------------------------------------------------------------- avisos
/** 1 h y 30 min antes del cierre. Las banderas se activan ANTES de enviar (sin duplicados aunque haya dos ciclos o un reinicio). */
async function sendNotices(client, now = new Date()) {
  const open = await SpecialLootbox.find({ status: 'open', endsAt: { $gt: now } }).select('-imageData').lean();
  for (const box of open) {
    const left = new Date(box.endsAt).getTime() - now.getTime();
    let kind = null;
    if (box.notify30m && !box.notified30m && left <= 1_800_000) kind = '30m';
    else if (box.notify1h && !box.notified1h && left <= 3_600_000 && left > 1_800_000) kind = '1h';
    // Si ya está dentro de la ventana y el aviso está desactivado, marca igualmente para no reevaluar.
    const flags = {};
    if (left <= 3_600_000 && !box.notified1h) flags.notified1h = true;
    if (left <= 1_800_000 && !box.notified30m) flags.notified30m = true;
    if (!Object.keys(flags).length) continue;
    const won = await SpecialLootbox.findOneAndUpdate({ _id: box._id, status: 'open', ...Object.fromEntries(Object.keys(flags).map((k) => [k, false])) }, { $set: flags });
    if (!won || !kind) continue;
    const L = lang(box);
    try {
      const ch = await client.channels.fetch(box.noticeChannelId || box.channelId);
      const e = new EmbedBuilder().setColor(0xffc233).setTitle(`⏰ ${box.name}`)
        .setDescription(t(L, kind === '1h' ? 'slb.notice1h' : 'slb.notice30m', { when: `<t:${Math.floor(new Date(box.endsAt).getTime() / 1000)}:R>`, pool: poolLine(L, box) }));
      const img = bannerUrl(box); if (img) e.setThumbnail(img);
      await ch.send({ content: box.pingRoleId ? `<@&${box.pingRoleId}>` : undefined, embeds: [e], allowedMentions: box.pingRoleId ? { roles: [box.pingRoleId] } : { parse: [] } });
    } catch (err) { console.error('[slb] no pude enviar el aviso:', err.message); }
  }
}

// ---------------------------------------------------------------- revelado
/** Revelado escalonado por puesto (5.º → 1.º) editando UN mensaje; luego el resumen final con botón de reclamo si hay NFT/cripto. */
async function announce(client, id) {
  const stale = new Date(Date.now() - 10 * 60_000);
  const box = await SpecialLootbox.findOneAndUpdate(
    { _id: id, status: 'drawn', announced: false, $or: [{ announceClaimedAt: null }, { announceClaimedAt: { $lt: stale } }] },
    { announceClaimedAt: new Date() }, { new: true }
  ).select('-imageData').lean();
  if (!box) return false;
  const L = lang(box);
  try {
    const ch = await client.channels.fetch(box.channelId);
    const winners = [...box.winners].sort((a, b) => b.place - a.place); // del último al primero
    const shown = [];
    const head = new EmbedBuilder().setColor(0xffc233).setTitle(`🎲 ${box.name}`);
    const img = bannerUrl(box); if (img) head.setThumbnail(img);
    const msg = await ch.send({ content: box.pingRoleId ? `<@&${box.pingRoleId}>` : undefined, embeds: [head.setDescription(t(L, 'slb.rolling', { pool: poolLine(L, box) }))], allowedMentions: box.pingRoleId ? { roles: [box.pingRoleId] } : { parse: [] } });
    await sleep(REVEAL_DELAY_MS);
    const rarityOf = (p) => slb.RARITY[p];
    for (const w of winners) {
      shown.push(w);
      const e = new EmbedBuilder().setColor(COLOR[rarityOf(w.place)]).setTitle(`🎲 ${box.name}`)
        .setDescription([t(L, `slb.rev.${rarityOf(w.place)}`, { place: w.place }), '', prizeLines(L, box, [...shown].sort((a, b) => a.place - b.place))].join('\n'));
      if (img) e.setThumbnail(img);
      await msg.edit({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
      if (w !== winners[winners.length - 1]) await sleep(REVEAL_DELAY_MS);
    }
    const final = buildEmbed({ ...box, status: 'drawn' }).setFooter({ text: t(L, 'slb.auditFooter', { id: String(box._id).slice(-8), n: box.draw?.totalTickets || 0 }) });
    const hasClaims = await Claim.exists({ lootboxId: box._id, status: { $in: ['pending', 'requested'] } });
    await sleep(REVEAL_DELAY_MS);
    await msg.edit({ embeds: [final.setColor(0xffc233)], components: hasClaims ? [claimRow(box)] : [], allowedMentions: { users: box.winners.map((w) => w.userId) } });
    if (box.winners.length) await ch.send({ content: t(L, 'slb.congrats', { winners: box.winners.map((w) => `<@${w.userId}>`).join(' ') }), allowedMentions: { users: box.winners.map((w) => w.userId) } }).catch(() => {});
  } catch (e) {
    console.error('[slb] anuncio:', e.message);
    return false;
  }
  await SpecialLootbox.updateOne({ _id: box._id }, { announced: true });
  await refreshMessage(client, box._id, { force: true }); // cierra el mensaje original
  await notifyClaims(client, box._id);
  return true;
}

/** Avisa a los admins (canal de logs) de los premios NFT/cripto pendientes de entrega manual. */
async function notifyClaims(client, id) {
  const box = await SpecialLootbox.findOneAndUpdate({ _id: id, adminNotified: false }, { adminNotified: true }).select('name').lean();
  if (!box) return;
  const claims = await Claim.find({ lootboxId: id, status: { $in: ['pending', 'requested'] } }).lean();
  if (!claims.length) return;
  const L = config.defaultLang;
  const e = new EmbedBuilder().setColor(0xffc233).setTitle(t(L, 'slb.adminClaimsTitle', { name: box.name }))
    .setDescription(claims.map((c) => `${c.kind === 'nft' ? '🖼️' : '💎'} #${c.place} <@${c.userId}> — **${c.label}**${c.walletHint ? `\n└ wallet: \`${c.walletHint}\`` : ''}`).join('\n') + `\n\n${t(L, 'slb.adminClaimsHow')}`);
  await notifyAdmins(client, { embeds: [e] });
}

/** Recuperación tras un reinicio: reanuda cierres, sorteos, pagos, anuncios y reembolsos. Un ciclo del scheduler. */
async function tick(client) {
  const now = new Date();
  const due = await SpecialLootbox.find({ $or: [{ status: 'open', endsAt: { $lte: now } }, { status: 'drawing', draw: null }] }).select('_id').limit(10).lean();
  for (const { _id } of due) await slb.closeAndDraw(_id).catch((e) => console.error('[slb] sorteo', String(_id), e));
  const pay = await SpecialLootbox.find({ status: 'drawn', payoutDone: false }).select('_id').limit(10).lean();
  for (const { _id } of pay) await slb.payout(_id).catch((e) => console.error('[slb] pago', String(_id), e));
  const ann = await SpecialLootbox.find({ status: 'drawn', announced: false }).select('_id payoutDone').limit(5).lean();
  for (const b of ann) if (b.payoutDone) await announce(client, b._id).catch((e) => console.error('[slb] anuncio', String(b._id), e));
  const ref = await SpecialLootbox.find({ status: 'cancelled', refundDone: false }).select('_id').limit(10).lean();
  for (const { _id } of ref) await slb.refundAll(_id).catch((e) => console.error('[slb] reembolso', String(_id), e));
  await sendNotices(client, now).catch((e) => console.error('[slb] avisos', e));
  const live = await SpecialLootbox.find({ status: 'open' }).select('-imageData').lean(); // el contador del mensaje se mantiene al día
  for (const b of live) if (needsRefresh(b)) await refreshMessage(client, b, { force: true });
}

module.exports = { buildEmbed, buildRow, claimRow, poolLine, prizeLines, refreshMessage, publish, sendNotices, announce, notifyClaims, tick, bannerUrl, lang };
