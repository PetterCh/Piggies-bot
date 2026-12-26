// /lootbox-especial — SOLO ADMIN. Crea y gestiona la Lootbox Especial (bolsa de Coinks, Top 5, NFT en el Top 3, cripto opcional).
// Los jugadores participan con el botón del mensaje o desde la pestaña "Lootbox" de la mini app (/arcade).
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder } = require('discord.js');
const config = require('../../config');
const SpecialLootbox = require('../../models/SpecialLootbox');
const Entry = require('../../models/SpecialLootboxEntry');
const Claim = require('../../models/SpecialLootboxClaim');
const slb = require('../../services/specialLootbox');
const ui = require('../../services/specialLootboxDiscord');
const { audit } = require('../../utils/adminLog');
const { parseDuration, fmt } = require('../../utils/helpers');

const eph = { flags: MessageFlags.Ephemeral };
const CFG = config.specialLootbox;
const HEX24 = /^[a-f\d]{24}$/i;

/** Con SPECIAL_LOOTBOX_ADMIN_IDS definido, SOLO esos IDs gestionan la lootbox (además del filtro adminOnly del comando). */
const canManage = (userId) => !CFG.adminIds.length || CFG.adminIds.includes(userId);
const errText = (t, e) => (e instanceof slb.SlbError ? t(`slb.err.${e.code}`, e.vars) : null);

/** Lee imagen (adjunto > URL) de las opciones. Devuelve { imageUrl } | { image } | {}. */
async function readImage(interaction) {
  const att = interaction.options.getAttachment('imagen');
  if (att) return { image: await slb.fetchAttachment(att) };
  const url = interaction.options.getString('imagen-url');
  if (url) return { imageUrl: slb.parseImageUrl(url) };
  return {};
}

const prizeOptions = (o) => o
  .addStringOption((x) => x.setName('nft1').setDescription('NFT del 1.er puesto (colección/ID o tier). "-" para quitarlo').setMaxLength(100))
  .addStringOption((x) => x.setName('nft2').setDescription('NFT del 2.º puesto').setMaxLength(100))
  .addStringOption((x) => x.setName('nft3').setDescription('NFT del 3.er puesto').setMaxLength(100))
  .addStringOption((x) => x.setName('cripto-monto').setDescription('Premio cripto opcional: monto (ej. 0.05). "-" para quitarlo').setMaxLength(40))
  .addStringOption((x) => x.setName('cripto-red').setDescription('Red del premio cripto (ej. Ronin, Ethereum)').setMaxLength(30))
  .addStringOption((x) => x.setName('cripto-nota').setDescription('Nota del premio cripto').setMaxLength(120))
  .addIntegerOption((x) => x.setName('cripto-puesto').setDescription('Puesto que recibe la cripto (por defecto 1)').setMinValue(1).setMaxValue(5));

const imageOptions = (o) => o
  .addStringOption((x) => x.setName('imagen-url').setDescription('Banner: URL https:// de una imagen').setMaxLength(400))
  .addAttachmentOption((x) => x.setName('imagen').setDescription('Banner: sube una imagen (PNG/JPG/WEBP/GIF, máx. 3 MB)'));

const prizeInput = (i) => ({
  nft1: i.options.getString('nft1'), nft2: i.options.getString('nft2'), nft3: i.options.getString('nft3'),
  cryptoAmount: i.options.getString('cripto-monto'), cryptoNetwork: i.options.getString('cripto-red'), cryptoNote: i.options.getString('cripto-nota'), cryptoPlace: i.options.getInteger('cripto-puesto'),
});

const summary = (t, box) => t('slb.summary', {
  name: box.name, status: t(`slb.status.${box.status}`), pool: ui.poolLine(ui.lang(box), box), curve: slb.curveText(box.curveBp),
  fee: box.entryFee > 0 ? `${fmt(box.entryFee)} ${config.currency.emoji}` : t('slb.free'), max: box.maxTickets, id: box._id,
});

const idOption = (s, desc = 'Lootbox Especial') => s.addStringOption((o) => o.setName('lootbox').setDescription(desc).setRequired(true).setAutocomplete(true));

// ------------------------------------------------------------------ jugadores (botones / modales)
async function replyEntered(interaction, box, cost, qty, mine) {
  const t = interaction.t;
  await interaction.reply({ content: t('slb.joined', { qty, cost: cost > 0 ? t('slb.paid', { price: fmt(cost), emoji: config.currency.emoji }) : t('slb.free'), mine, pool: ui.poolLine(interaction.lang, box) }), ...eph });
  ui.refreshMessage(interaction.client, box).catch(() => {});
}

async function doEnter(interaction, id, qty) {
  const t = interaction.t;
  try {
    const r = await slb.enter(id, interaction.user.id, qty, { guildId: interaction.guildId });
    return replyEntered(interaction, r.box, r.cost, r.qty, r.entry.tickets);
  } catch (e) {
    const msg = errText(t, e);
    if (msg) return interaction.reply({ content: msg, ...eph });
    throw e;
  }
}

async function onJoin(interaction, args) {
  const [action, id] = args;
  const t = interaction.t;
  if (!HEX24.test(id || '')) return interaction.reply({ content: t('slb.err.notFound'), ...eph });
  if (action === 'claim') return onClaimButton(interaction, id);
  if (action !== 'join') return;
  const box = await SpecialLootbox.findById(id).select('status endsAt maxTickets entryFee guildId lang').lean();
  if (!box || box.guildId !== interaction.guildId) return interaction.reply({ content: t('slb.err.notFound'), ...eph });
  if (box.status !== 'open' || box.endsAt <= new Date()) return interaction.reply({ content: t('slb.err.closed'), ...eph });
  if (box.maxTickets <= 1) return doEnter(interaction, id, 1);
  const mine = (await Entry.findOne({ lootboxId: id, userId: interaction.user.id }).select('tickets').lean())?.tickets || 0;
  const left = box.maxTickets - mine;
  if (left <= 0) return interaction.reply({ content: t('slb.err.limit', { max: box.maxTickets }), ...eph });
  const modal = new ModalBuilder().setCustomId(`slbm:qty:${id}`).setTitle(t('slb.modal.qtyTitle'))
    .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('qty').setLabel(t('slb.modal.qtyLabel', { max: left })).setStyle(TextInputStyle.Short).setValue('1').setRequired(true).setMaxLength(4)));
  return interaction.showModal(modal);
}

async function onModal(interaction, args) {
  const [action, id] = args;
  const t = interaction.t;
  if (!HEX24.test(id || '')) return interaction.reply({ content: t('slb.err.notFound'), ...eph });
  if (action === 'qty') {
    const qty = Number(interaction.fields.getTextInputValue('qty').trim());
    if (!Number.isSafeInteger(qty) || qty < 1) return interaction.reply({ content: t('slb.err.qty', { max: CFG.maxTicketsPerUser }), ...eph });
    return doEnter(interaction, id, qty);
  }
  if (action === 'wallet') {
    const wallet = interaction.fields.getTextInputValue('wallet').trim();
    if (!/^(ronin:)?0x[a-fA-F0-9]{40}$/.test(wallet)) return interaction.reply({ content: t('slb.claim.badWallet'), ...eph });
    const note = interaction.fields.getTextInputValue('note')?.trim().slice(0, 200) || '';
    const res = await Claim.updateMany({ lootboxId: id, userId: interaction.user.id, status: { $in: ['pending', 'requested'] } }, { status: 'requested', wallet, requestedAt: new Date(), ...(note ? { note } : {}) });
    if (!res.matchedCount) return interaction.reply({ content: t('slb.claim.none'), ...eph });
    await interaction.reply({ content: t('slb.claim.sent'), ...eph });
    const claims = await Claim.find({ lootboxId: id, userId: interaction.user.id, status: 'requested' }).lean();
    const { notifyAdmins } = require('../../utils/adminLog');
    notifyAdmins(interaction.client, { embeds: [new EmbedBuilder().setColor(0xffc233).setTitle(t('slb.claim.adminTitle')).setDescription(`<@${interaction.user.id}> — ${claims.map((c) => `**${c.label}** (#${c.place})`).join(', ')}\n\`${wallet}\``)] }).catch(() => {});
  }
}

async function onClaimButton(interaction, id) {
  const t = interaction.t;
  const claims = await Claim.find({ lootboxId: id, userId: interaction.user.id, status: { $in: ['pending', 'requested'] } }).lean();
  if (!claims.length) return interaction.reply({ content: t('slb.claim.none'), ...eph });
  const hint = claims.find((c) => c.wallet)?.wallet || claims.find((c) => c.walletHint)?.walletHint || '';
  const modal = new ModalBuilder().setCustomId(`slbm:wallet:${id}`).setTitle(t('slb.modal.walletTitle'))
    .addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('wallet').setLabel(t('slb.modal.walletLabel')).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60).setValue(hint)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('note').setLabel(t('slb.modal.noteLabel')).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200))
    );
  return interaction.showModal(modal);
}

module.exports = {
  adminOnly: true, // permisos reales en events/interactionCreate.js (+ SPECIAL_LOOTBOX_ADMIN_IDS aquí)
  data: new SlashCommandBuilder()
    .setName('lootbox-especial')
    .setDescription('(Admin) Lootbox Especial: bolsa de Coinks, Top 5, NFT y pozo en vivo')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => imageOptions(prizeOptions(s.setName('crear').setDescription('Crea una Lootbox Especial')
      .addStringOption((o) => o.setName('nombre').setDescription('Nombre de la lootbox').setRequired(true).setMaxLength(80))
      .addStringOption((o) => o.setName('duracion').setDescription('Cuánto dura abierta. Ej: 30m, 2h, 1d, 1h30m').setRequired(true))
      .addIntegerOption((o) => o.setName('bolsa').setDescription('Bolsa base de Coinks (por defecto la configurada en el bot)').setMinValue(0).setMaxValue(CFG.maxBasePool))
      .addIntegerOption((o) => o.setName('costo').setDescription('Coinks por ticket (0 = gratis)').setMinValue(0).setMaxValue(CFG.maxFee))
      .addIntegerOption((o) => o.setName('max-tickets').setDescription('Tickets máximos por usuario (1 = una sola entrada)').setMinValue(1).setMaxValue(CFG.maxTicketsPerUser))
      .addStringOption((o) => o.setName('curva').setDescription('Reparto Top 5 en %, debe sumar 100 (ej. 40,25,15,12,8)'))
      .addStringOption((o) => o.setName('descripcion').setDescription('Texto del embed').setMaxLength(400))
      .addChannelOption((o) => o.setName('canal').setDescription('Canal donde se publica (por defecto, este)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addChannelOption((o) => o.setName('canal-avisos').setDescription('Canal de los avisos de 1 h / 30 min').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addRoleOption((o) => o.setName('rol-ping').setDescription('Rol a mencionar en los avisos'))
      .addBooleanOption((o) => o.setName('abrir').setDescription('Abrir ya (por defecto sí). No = borrador para abrir luego')))))
    .addSubcommand((s) => imageOptions(prizeOptions(idOption(s.setName('editar').setDescription('Edita una lootbox en borrador o abierta'))
      .addStringOption((o) => o.setName('nombre').setDescription('Nuevo nombre').setMaxLength(80))
      .addStringOption((o) => o.setName('duracion').setDescription('Nueva duración contada desde AHORA (si está abierta)'))
      .addIntegerOption((o) => o.setName('bolsa').setDescription('Nueva bolsa base de Coinks').setMinValue(0).setMaxValue(CFG.maxBasePool))
      .addIntegerOption((o) => o.setName('costo').setDescription('Nuevo precio por ticket (solo si aún no hay tickets)').setMinValue(0).setMaxValue(CFG.maxFee))
      .addIntegerOption((o) => o.setName('max-tickets').setDescription('Nuevo máximo por usuario (solo si aún no hay tickets)').setMinValue(1).setMaxValue(CFG.maxTicketsPerUser))
      .addStringOption((o) => o.setName('curva').setDescription('Nuevo reparto Top 5 en %, suma 100'))
      .addStringOption((o) => o.setName('descripcion').setDescription('Nuevo texto del embed').setMaxLength(400))
      .addChannelOption((o) => o.setName('canal-avisos').setDescription('Nuevo canal de avisos').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addRoleOption((o) => o.setName('rol-ping').setDescription('Nuevo rol a mencionar'))
      .addBooleanOption((o) => o.setName('quitar-imagen').setDescription('Quitar el banner personalizado'))
      .addBooleanOption((o) => o.setName('quitar-ping').setDescription('Dejar de mencionar un rol')))))
    .addSubcommand((s) => idOption(s.setName('abrir').setDescription('Abre una lootbox en borrador y la publica'), 'Borrador'))
    .addSubcommand((s) => idOption(s.setName('cerrar').setDescription('Cierra YA las entradas y sortea'), 'Lootbox abierta'))
    .addSubcommand((s) => idOption(s.setName('cancelar').setDescription('Cancela una lootbox y reembolsa los tickets'), 'Lootbox abierta o borrador'))
    .addSubcommand((s) => s.setName('lista').setDescription('Lootboxes recientes y su pozo'))
    .addSubcommand((s) => s.setName('pendientes').setDescription('Premios NFT/cripto pendientes de entrega'))
    .addSubcommand((s) => s.setName('entregar').setDescription('Marca un premio NFT/cripto como entregado')
      .addStringOption((o) => o.setName('premio').setDescription('Premio pendiente').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('tx').setDescription('Hash de la transacción o nota de entrega').setMaxLength(120))),

  async autocomplete(interaction) {
    if (!canManage(interaction.user.id)) return interaction.respond([]);
    const focused = interaction.options.getFocused(true);
    if (focused.name === 'premio') {
      const claims = await Claim.find({ guildId: interaction.guildId, status: { $in: ['pending', 'requested'] } }).sort({ createdAt: -1 }).limit(25).lean();
      return interaction.respond(claims.map((c) => ({ name: `${c.kind === 'nft' ? '🖼️' : '💎'} #${c.place} ${c.label} → ${c.userId}`.slice(0, 100), value: String(c._id) })));
    }
    const sub = interaction.options.getSubcommand();
    const status = sub === 'abrir' ? ['draft'] : sub === 'editar' ? ['draft', 'open'] : sub === 'cerrar' ? ['open'] : ['draft', 'open'];
    const list = await SpecialLootbox.find({ guildId: interaction.guildId, status: { $in: status } }).select('name status').sort({ createdAt: -1 }).limit(25).lean();
    await interaction.respond(list.map((b) => ({ name: `${b.name} (${b.status})`.slice(0, 100), value: String(b._id) })));
  },

  async execute(interaction, client) {
    const t = interaction.t;
    if (!canManage(interaction.user.id)) return interaction.reply({ content: t('slb.err.admin'), ...eph });
    const sub = interaction.options.getSubcommand();

    try {
      if (sub === 'lista') {
        await interaction.deferReply(eph);
        const boxes = await SpecialLootbox.find({ guildId: interaction.guildId }).select('-imageData').sort({ createdAt: -1 }).limit(10).lean();
        if (!boxes.length) return interaction.editReply(t('slb.none'));
        return interaction.editReply(boxes.map((b) => `**${b.name}** · ${t(`slb.status.${b.status}`)} · ${ui.poolLine(interaction.lang, b)} · ${fmt(b.participants)}👥 ${fmt(b.totalTickets)}🎟️${b.endsAt && b.status === 'open' ? ` · <t:${Math.floor(new Date(b.endsAt).getTime() / 1000)}:R>` : ''}\n\`${b._id}\``).join('\n\n'));
      }

      if (sub === 'pendientes') {
        await interaction.deferReply(eph);
        const claims = await Claim.find({ guildId: interaction.guildId, status: { $in: ['pending', 'requested'] } }).sort({ createdAt: 1 }).limit(25).lean();
        if (!claims.length) return interaction.editReply(t('slb.claim.noneAdmin'));
        return interaction.editReply(claims.map((c) => `${c.kind === 'nft' ? '🖼️' : '💎'} **${c.label}** · #${c.place} · <@${c.userId}> · ${c.status === 'requested' ? `✅ \`${c.wallet}\`` : `⏳ ${c.walletHint ? `(\`${c.walletHint}\`)` : t('slb.claim.noWallet')}`}${c.note ? `\n└ ${c.note}` : ''}`).join('\n'));
      }

      if (sub === 'entregar') {
        await interaction.deferReply(eph);
        const id = interaction.options.getString('premio', true);
        if (!HEX24.test(id)) return interaction.editReply(t('slb.claim.none'));
        const c = await Claim.findOneAndUpdate({ _id: id, guildId: interaction.guildId, status: { $in: ['pending', 'requested'] } }, { status: 'delivered', deliveredBy: interaction.user.id, deliveredAt: new Date(), txHash: interaction.options.getString('tx') || null }, { new: true });
        if (!c) return interaction.editReply(t('slb.claim.none'));
        await audit({ guildId: interaction.guildId, action: 'slb_deliver', byId: interaction.user.id, targetId: c.userId, details: { claim: c._id, label: c.label, tx: c.txHash } });
        return interaction.editReply(t('slb.claim.delivered', { label: c.label, user: `<@${c.userId}>` }));
      }

      if (sub === 'crear') {
        await interaction.deferReply(eph);
        const ms = parseDuration(interaction.options.getString('duracion', true));
        if (!ms) return interaction.editReply(t('slb.err.duration'));
        const curveRaw = interaction.options.getString('curva');
        const channel = interaction.options.getChannel('canal') || interaction.channel;
        const box = await slb.create({
          guildId: interaction.guildId, channelId: channel.id, createdBy: interaction.user.id, lang: interaction.lang,
          name: interaction.options.getString('nombre', true), description: interaction.options.getString('descripcion'), durationMs: ms,
          basePool: interaction.options.getInteger('bolsa') ?? undefined, entryFee: interaction.options.getInteger('costo') ?? 0,
          maxTickets: interaction.options.getInteger('max-tickets') ?? 1, curveBp: curveRaw ? slb.parseCurve(curveRaw) : undefined,
          noticeChannelId: interaction.options.getChannel('canal-avisos')?.id, pingRoleId: interaction.options.getRole('rol-ping')?.id,
          ...(await readImage(interaction)), ...prizeInput(interaction),
        });
        await audit({ guildId: box.guildId, action: 'slb_create', byId: interaction.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, curveBp: box.curveBp } });
        if (interaction.options.getBoolean('abrir') === false) return interaction.editReply(`${t('slb.created')}\n${summary(t, box)}`);
        const opened = await slb.open(box._id);
        await ui.publish(client, opened);
        await audit({ guildId: box.guildId, action: 'slb_open', byId: interaction.user.id, details: { id: box._id } });
        return interaction.editReply(`${t('slb.opened', { channel: `<#${box.channelId}>` })}\n${summary(t, opened)}`);
      }

      // --- el resto trabaja sobre una caja existente
      await interaction.deferReply(eph);
      const id = interaction.options.getString('lootbox', true);
      if (!HEX24.test(id)) return interaction.editReply(t('slb.err.notFound'));
      const owned = await SpecialLootbox.exists({ _id: id, guildId: interaction.guildId });
      if (!owned) return interaction.editReply(t('slb.err.notFound'));

      if (sub === 'editar') {
        const o = interaction.options;
        const dur = o.getString('duracion');
        const durationMs = dur ? parseDuration(dur) : undefined;
        if (dur && !durationMs) return interaction.editReply(t('slb.err.duration'));
        const curve = o.getString('curva');
        const box = await slb.update(id, {
          name: o.getString('nombre'), description: o.getString('descripcion'), durationMs, basePool: o.getInteger('bolsa'), entryFee: o.getInteger('costo'),
          maxTickets: o.getInteger('max-tickets'), curveBp: curve ? slb.parseCurve(curve) : undefined,
          noticeChannelId: o.getChannel('canal-avisos')?.id, pingRoleId: o.getRole('rol-ping')?.id, clearPing: o.getBoolean('quitar-ping') === true,
          removeImage: o.getBoolean('quitar-imagen') === true, ...(await readImage(interaction)), ...prizeInput(interaction),
        });
        await audit({ guildId: box.guildId, action: 'slb_edit', byId: interaction.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, curveBp: box.curveBp, endsAt: box.endsAt } });
        if (box.status === 'open') await ui.refreshMessage(client, box, { force: true });
        return interaction.editReply(`${t('slb.edited')}\n${summary(t, box)}`);
      }

      if (sub === 'abrir') {
        const box = await slb.open(id);
        if (!box) return interaction.editReply(t('slb.err.notDraft'));
        await ui.publish(client, box);
        await audit({ guildId: box.guildId, action: 'slb_open', byId: interaction.user.id, details: { id: box._id } });
        return interaction.editReply(`${t('slb.opened', { channel: `<#${box.channelId}>` })}\n${summary(t, box)}`);
      }

      if (sub === 'cerrar') {
        const open = await SpecialLootbox.exists({ _id: id, status: 'open' });
        if (!open) return interaction.editReply(t('slb.err.closed'));
        await audit({ guildId: interaction.guildId, action: 'slb_close', byId: interaction.user.id, details: { id } });
        const box = await slb.closeAndDraw(id, { force: true });
        if (!box) return interaction.editReply(t('slb.err.closed'));
        await interaction.editReply(t('slb.closing', { n: box.winners.length }));
        await slb.payout(id);
        ui.announce(client, id).catch((e) => console.error('[slb] anuncio', e)); // el revelado escalonado sigue en segundo plano
        return;
      }

      if (sub === 'cancelar') {
        const box = await slb.cancel(id);
        if (!box) return interaction.editReply(t('slb.err.notEditable'));
        await audit({ guildId: box.guildId, action: 'slb_cancel', byId: interaction.user.id, details: { id: box._id, entriesPool: box.entriesPool } });
        await ui.refreshMessage(client, { ...box.toObject(), status: 'cancelled' }, { force: true });
        return interaction.editReply(t('slb.cancelled', { pool: fmt(box.entriesPool), emoji: config.currency.emoji }));
      }
    } catch (e) {
      const msg = errText(t, e);
      if (msg) return interaction.deferred || interaction.replied ? interaction.editReply(msg) : interaction.reply({ content: msg, ...eph });
      throw e;
    }
  },

  components: [
    { kind: 'button', prefix: 'slb', execute: (i, args) => onJoin(i, args) },
    { kind: 'modal', prefix: 'slbm', execute: (i, args) => onModal(i, args) },
  ],
};
