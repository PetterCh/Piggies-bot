// /lootbox-panel — (Admin) publica el PANEL de la Lootbox Especial. Todo con botones, menús y modales:
//   ⚡ Crear (1 modal con valores del .env) · 📋 Plantillas (lanzar en 1 clic / borrar) · 📂 Gestionar · 🎁 Reclamos.
//   Gestor de una caja: Datos · Texto y avisos · Premios e imagen (opcional) · Canales/rol · Abrir / Cerrar y sortear · Cancelar · Guardar como plantilla.
//
// ESTABILIDAD (evita el "la aplicación no responde"):
//  - Sin collectors ni estado en memoria: todos los customId llevan el ID de la caja/plantilla (slp:<acción>:<id>) y funcionan tras un reinicio.
//  - Cada handler responde a Discord LO PRIMERO (deferUpdate / deferReply / showModal) y luego trabaja con la base de datos.
//    Los botones que abren un modal con datos precargados leen MongoDB con un límite de ~2 s; si no llega, avisan en vez de quedarse mudos.
//  - Cualquier error se captura y se muestra al admin (followUp/editReply) además de registrarse en consola.
// Los componentes PÚBLICOS (entrar con ticket y reclamar premio, prefijos slb / slbm) siguen igual: los mensajes ya publicados siguen funcionando.
const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, EmbedBuilder, PermissionsBitField,
} = require('discord.js');
const config = require('../../config');
const SpecialLootbox = require('../../models/SpecialLootbox');
const Entry = require('../../models/SpecialLootboxEntry');
const Claim = require('../../models/SpecialLootboxClaim');
const slb = require('../../services/specialLootbox');
const tpls = require('../../services/specialLootboxTemplates');
const ui = require('../../services/specialLootboxDiscord');
const { audit, notifyAdmins } = require('../../utils/adminLog');
const { parseDuration, fmt } = require('../../utils/helpers');
const { langForGuild, t: tr } = require('../../utils/i18n');

const eph = { flags: MessageFlags.Ephemeral };
const CFG = config.specialLootbox;
const HEX24 = /^[a-f\d]{24}$/i;
const EMOJI = config.currency.emoji;
const SOFT_MS = 2200; // margen para leer la BD antes de abrir un modal (Discord da 3 s)
const IMG_KEEP = '[guardada]'; // marca del campo imagen cuando el banner es un archivo guardado en MongoDB

const canManage = (userId) => !CFG.adminIds.length || CFG.adminIds.includes(userId);
const errText = (t, e) => (e instanceof slb.SlbError ? t(`slb.err.${e.code}`, e.vars) : null);
const TIMEOUT = Symbol('timeout');
const within = (p, ms = SOFT_MS) => Promise.race([p, new Promise((r) => setTimeout(() => r(TIMEOUT), ms))]);

// ------------------------------------------------------------------ utilidades de interacción
/** Responde a Discord al instante. mode: 'update' (mensaje efímero del gestor), 'reply' (mensaje nuevo efímero). */
async function ack(i, mode) {
  if (i.deferred || i.replied) return;
  if (mode === 'update' && (i.isButton?.() || i.isAnySelectMenu?.() || i.isFromMessage?.())) return i.deferUpdate();
  return i.deferReply(eph);
}
/** Muestra el resultado: siempre editReply (ya hemos respondido). `content` vacío limpia mensajes anteriores. */
const show = (i, payload) => i.editReply({ content: '', embeds: [], components: [], ...payload, allowedMentions: { parse: [] } });
/** Error visible para el admin sin perder la vista actual. */
async function fail(i, t, e, where) {
  const msg = errText(t, e);
  if (!msg) console.error(`[slb panel:${where}]`, e);
  const content = msg || t('slp.errGeneric');
  try {
    if (i.deferred || i.replied) await i.followUp({ content, ...eph });
    else await i.reply({ content, ...eph });
  } catch (err) { console.error('[slb panel] no pude avisar del error:', err.message); }
}
/** Envuelve un handler: comprueba permisos, responde rápido y captura errores. */
function guarded(where, mode, fn) {
  return async (i, args, client) => {
    const t = i.t;
    try {
      if (!canManage(i.user.id)) return await i.reply({ content: t('slb.err.admin'), ...eph });
      return await fn(i, args, client, mode);
    } catch (e) { return fail(i, t, e, where); }
  };
}

// ------------------------------------------------------------------ campos / parseo
const fmtDur = (ms) => { let out = ''; for (const [u, v] of [['d', 864e5], ['h', 36e5], ['m', 6e4]]) { const n = Math.floor(ms / v); if (n) { out += `${n}${u}`; ms -= n * v; } } return out || '1m'; };
const input = (id, label, { style = TextInputStyle.Short, value, required = false, max = 100, placeholder } = {}) => {
  const x = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required).setMaxLength(max);
  if (value !== undefined && value !== null && String(value) !== '') x.setValue(String(value).slice(0, max));
  if (placeholder) x.setPlaceholder(placeholder.slice(0, 100));
  return new ActionRowBuilder().addComponents(x);
};
const val = (i, id) => (i.fields.getTextInputValue(id) ?? '').trim();
const intOf = (s, code) => { const n = Number(String(s).replace(/[.,_\s]/g, '')); if (!Number.isSafeInteger(n) || n < 0) throw new slb.SlbError(code || 'format', { hint: s, max: code === 'fee' ? CFG.maxFee : code === 'tickets' ? CFG.maxTicketsPerUser : CFG.maxBasePool }); return n; };
const idOf = (args) => (HEX24.test(args[1] || '') ? args[1] : null);
function parseFeeMax(text) {
  const [a, b] = String(text).split(/[|;,/]/).map((x) => x.trim()).filter((x) => x !== '');
  if (a === undefined) throw new slb.SlbError('format', { hint: '1000 | 3' });
  return { entryFee: intOf(a, 'fee'), maxTickets: b !== undefined ? intOf(b, 'tickets') : undefined };
}
function parseNotify(text) {
  const s = text.toLowerCase();
  if (/^\s*(no|none|ninguno|off|-)\s*$/.test(s)) return { notify1h: false, notify30m: false };
  const n1 = /\b1\s*h/.test(s), n30 = /\b30\s*m?/.test(s);
  if (!n1 && !n30) throw new slb.SlbError('format', { hint: '1h, 30m' });
  return { notify1h: n1, notify30m: n30 };
}

// ------------------------------------------------------------------ vistas
const loadBox = (id) => SpecialLootbox.findById(id).select('-imageData').lean();

/** Embed + botones del gestor de una caja (mensaje efímero). Los customId llevan el ID de la caja. */
function managerView(t, box, note = '') {
  const L = ui.lang(box);
  const draft = box.status === 'draft', open = box.status === 'open';
  const chans = [`📢 <#${box.channelId}>`, `🔔 <#${box.noticeChannelId || box.channelId}>`, box.pingRoleId ? `🏷️ <@&${box.pingRoleId}>` : t('slp.noPing')].join(' · ');
  const endTs = box.endsAt ? Math.floor(new Date(box.endsAt).getTime() / 1000) : 0;
  const schedule = open ? `<t:${endTs}:R> (<t:${endTs}:f>)`
    : draft ? t('slp.durationDraft', { d: fmtDur(box.durationMs) }) : box.closedAt ? `<t:${Math.floor(new Date(box.closedAt).getTime() / 1000)}:f>` : '—';
  const flags = `1h ${box.notify1h ? '✅' : '❌'} · 30m ${box.notify30m ? '✅' : '❌'}`;
  const image = box.imageType ? t('slp.imgStored') : box.imageUrl ? t('slp.imgUrl') : t('slp.imgDefault');
  const e = new EmbedBuilder().setColor(open ? 0x42d77d : draft ? 0x7f8c8d : 0xffc233).setTitle(`🎁 ${box.name}`)
    .setDescription(`${t(`slb.status.${box.status}`)} · \`${box._id}\`${box.description ? `\n${box.description}` : ''}`)
    .addFields(
      { name: t('slb.fPool'), value: ui.poolLine(L, box) },
      { name: t('slb.fEntry'), value: `${box.entryFee > 0 ? t('slb.fee', { price: fmt(box.entryFee), emoji: EMOJI }) : t('slb.free')} · ${box.maxTickets > 1 ? t('slb.maxTix', { max: box.maxTickets }) : t('slb.oneTix')}`, inline: true },
      { name: t('slb.fPlayers'), value: t('slb.players', { players: fmt(box.participants), tickets: fmt(box.totalTickets) }), inline: true },
      { name: t('slp.fSchedule'), value: `${schedule}\n${flags}` },
      { name: t('slp.fChannels'), value: `${chans}\n🖼️ ${image}` },
      { name: t('slb.fPrizes'), value: ui.prizeLines(L, box).slice(0, 1000) },
    );
  if (draft) e.setFooter({ text: t('slp.optionalHint') });
  const id = box._id;
  const b = (act, key, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`slp:${act}:${id}`).setStyle(style).setLabel(t(`slp.${key}`));
  const rows = [];
  if (draft || open) {
    rows.push(new ActionRowBuilder().addComponents(b('data', 'bData'), b('text', 'bText'), b('prizes', 'bPrizes'), b('chan', 'bChan')));
    rows.push(new ActionRowBuilder().addComponents(
      draft ? b('open', 'bOpen', ButtonStyle.Success) : b('close', 'bClose', ButtonStyle.Danger),
      b('cancel', 'bCancel', ButtonStyle.Danger),
      b('tplsave', 'bTpl', ButtonStyle.Primary),
      b('view', 'bRefresh')
    ));
  } else rows.push(new ActionRowBuilder().addComponents(b('tplsave', 'bTpl', ButtonStyle.Primary), b('view', 'bRefresh')));
  return { content: note, embeds: [e], components: rows };
}

/** Recarga la caja y muestra el gestor. */
async function renderBox(i, id, note = '') {
  const t = i.t;
  const box = await loadBox(id);
  if (!box || box.guildId !== i.guildId) return show(i, { content: t('slb.err.notFound') });
  return show(i, managerView(t, box, note));
}

/** ¿Puede el bot escribir en el canal? (evita abrir una caja sin mensaje) */
async function canPost(client, channelId) {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch?.guild) return false;
  const me = ch.guild.members.me || (await ch.guild.members.fetchMe().catch(() => null));
  const p = me && ch.permissionsFor?.(me);
  return !!p?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);
}

/** Abre (publica) una caja en borrador. Devuelve un texto de estado. */
async function publishBox(i, client, id) {
  const t = i.t;
  const b = await loadBox(id);
  if (!b || b.status !== 'draft') return t('slb.err.notDraft');
  if (!(await canPost(client, b.channelId))) return t('slp.noPerms', { channel: `<#${b.channelId}>` });
  const box = await slb.open(id);
  if (!box) return t('slb.err.notDraft');
  await ui.publish(client, box);
  await audit({ guildId: box.guildId, action: 'slb_open', byId: i.user.id, details: { id: box._id } });
  return t('slb.opened', { channel: `<#${box.channelId}>` });
}

// ------------------------------------------------------------------ vistas de lista (Gestionar / Plantillas / Reclamos)
async function viewManage(i) {
  const t = i.t;
  const boxes = await SpecialLootbox.find({ guildId: i.guildId }).select('-imageData').sort({ createdAt: -1 }).limit(25).lean();
  if (!boxes.length) return show(i, { content: t('slp.manageNone') });
  const lines = boxes.slice(0, 10).map((b) => `**${b.name}** · ${t(`slb.status.${b.status}`)} · ${ui.poolLine(i.lang, b)} · ${fmt(b.participants)}👥 ${fmt(b.totalTickets)}🎟️${b.endsAt && b.status === 'open' ? ` · <t:${Math.floor(new Date(b.endsAt).getTime() / 1000)}:R>` : ''}`);
  const menu = new StringSelectMenuBuilder().setCustomId('slps:pick').setPlaceholder(t('slp.managePick'))
    .addOptions(boxes.map((b) => ({ label: `${b.name}`.slice(0, 100), description: `${t(`slb.status.${b.status}`)} · ${fmt(slb.totalPool(b))}`.slice(0, 100), value: String(b._id) })));
  return show(i, { content: lines.join('\n').slice(0, 1900), components: [new ActionRowBuilder().addComponents(menu)] });
}

async function viewTemplates(i, note = '') {
  const t = i.t;
  const list = await tpls.list(i.guildId);
  if (!list.length) return show(i, { content: `${note ? `${note}\n\n` : ''}${t('slp.tplNone')}` });
  const lines = list.map((x) => `**${x.name}** · ${fmt(x.basePool)} ${EMOJI} · ${x.entryFee > 0 ? `${fmt(x.entryFee)}/ticket` : t('slb.free')} · ${fmtDur(x.durationMs)} · ${x.nftSlots.length ? '🖼️' : ''}${x.crypto ? '💎' : ''}`);
  const opt = (x) => ({ label: x.name.slice(0, 100), description: `${fmt(x.basePool)} · ${fmtDur(x.durationMs)}`.slice(0, 100), value: String(x._id) });
  const go = new StringSelectMenuBuilder().setCustomId('slps:tplgo').setPlaceholder(t('slp.tplLaunch')).addOptions(list.slice(0, 25).map(opt));
  const del = new StringSelectMenuBuilder().setCustomId('slps:tpldel').setPlaceholder(t('slp.tplDelete')).addOptions(list.slice(0, 25).map(opt));
  return show(i, { content: `${note ? `${note}\n\n` : ''}${t('slp.tplHelp')}\n\n${lines.join('\n')}`.slice(0, 1900), components: [new ActionRowBuilder().addComponents(go), new ActionRowBuilder().addComponents(del)] });
}

async function viewClaims(i) {
  const t = i.t;
  const claims = await Claim.find({ guildId: i.guildId, status: { $in: ['pending', 'requested'] } }).sort({ createdAt: 1 }).limit(25).lean();
  if (!claims.length) return show(i, { content: t('slb.claim.noneAdmin') });
  const detail = claims.map((c) => `${c.kind === 'nft' ? '🖼️' : '💎'} **${c.label}** · #${c.place} · <@${c.userId}> · ${c.status === 'requested' ? `✅ \`${c.wallet}\`` : `⏳ ${c.walletHint ? `(\`${c.walletHint}\`)` : t('slb.claim.noWallet')}`}${c.note ? `\n└ ${c.note}` : ''}`).join('\n');
  const menu = new StringSelectMenuBuilder().setCustomId('slps:claim').setPlaceholder(t('slp.claimsPick'))
    .addOptions(claims.map((c) => ({ label: `${c.kind === 'nft' ? '🖼️' : '💎'} #${c.place} ${c.label}`.slice(0, 100), description: String(c.userId), value: String(c._id) })));
  return show(i, { content: detail.slice(0, 1900), components: [new ActionRowBuilder().addComponents(menu)] });
}

// ------------------------------------------------------------------ botones del PANEL público (mensaje nuevo efímero)
const PANEL = {
  /** Crear: un solo modal con los valores por defecto del .env. No toca la BD: se abre al instante. */
  async new(i) {
    const t = i.t;
    return i.showModal(new ModalBuilder().setCustomId(`slpm:new:${i.channelId}`).setTitle(t('slp.mNew')).addComponents(
      input('name', t('slp.fName'), { required: true, max: 80 }),
      input('dur', t('slp.fDur'), { required: true, max: 20, value: CFG.defaultDuration, placeholder: '2h, 1d, 1h30m' }),
      input('base', t('slp.fBase'), { required: true, max: 12, value: CFG.defaultBasePool }),
      input('feemax', t('slp.fFeeMax'), { required: true, max: 20, value: `${CFG.defaultFee} | ${CFG.defaultMaxTickets}`, placeholder: '1000 | 3' }),
      input('curve', t('slp.fCurve'), { required: true, max: 40, value: CFG.defaultCurve })
    ));
  },
  manage: async (i) => { await ack(i, 'reply'); return viewManage(i); },
  templates: async (i) => { await ack(i, 'reply'); return viewTemplates(i); },
  claims: async (i) => { await ack(i, 'reply'); return viewClaims(i); },
};

// ------------------------------------------------------------------ botones del GESTOR (customId slp:<acción>:<idCaja>)
/** Abre un modal precargado: lee la BD con límite de tiempo para no pasarse de los 3 s de Discord. */
async function modalFor(i, id, build) {
  const t = i.t;
  const box = await within(loadBox(id));
  if (box === TIMEOUT) return i.reply({ content: t('slp.busy'), ...eph });
  if (!box || box.guildId !== i.guildId) return i.reply({ content: t('slb.err.notFound'), ...eph });
  return i.showModal(build(box, t));
}

const MANAGE = {
  view: async (i, id) => { await ack(i, 'update'); return renderBox(i, id); },

  data: (i, id) => modalFor(i, id, (b, t) => new ModalBuilder().setCustomId(`slpm:data:${id}`).setTitle(t('slp.mData')).addComponents(
    input('name', t('slp.fName'), { required: true, max: 80, value: b.name }),
    input('dur', b.status === 'open' ? t('slp.fDurEdit') : t('slp.fDur'), { required: b.status === 'draft', max: 20, value: b.status === 'draft' ? fmtDur(b.durationMs) : '', placeholder: '2h, 1d, 1h30m' }),
    input('base', t('slp.fBase'), { required: true, max: 12, value: b.basePool }),
    input('feemax', t('slp.fFeeMax'), { required: true, max: 20, value: `${b.entryFee} | ${b.maxTickets}` }),
    input('curve', t('slp.fCurve'), { required: true, max: 40, value: b.curveBp.map((v) => v / 100).join(',') })
  )),

  text: (i, id) => modalFor(i, id, (b, t) => new ModalBuilder().setCustomId(`slpm:text:${id}`).setTitle(t('slp.mText')).addComponents(
    input('desc', t('slp.fDesc'), { style: TextInputStyle.Paragraph, max: 400, value: b.description }),
    input('notify', t('slp.fNotify'), { required: true, max: 20, value: [b.notify1h ? '1h' : null, b.notify30m ? '30m' : null].filter(Boolean).join(', ') || 'no', placeholder: '1h, 30m' })
  )),

  prizes: (i, id) => modalFor(i, id, (b, t) => {
    const nft = (p) => b.nftSlots.find((s) => s.place === p)?.label || '';
    const c = b.crypto;
    return new ModalBuilder().setCustomId(`slpm:prizes:${id}`).setTitle(t('slp.mPrizes')).addComponents(
      input('nft1', t('slp.fNft', { n: 1 }), { max: 100, value: nft(1) }),
      input('nft2', t('slp.fNft', { n: 2 }), { max: 100, value: nft(2) }),
      input('nft3', t('slp.fNft', { n: 3 }), { max: 100, value: nft(3) }),
      input('crypto', t('slp.fCrypto'), { max: 160, value: c ? [c.amount, c.network || '', c.place || 1, c.note || ''].join(' | ') : '', placeholder: '0.05 | Ronin | 1 | nota' }),
      input('image', t('slp.fImage'), { max: 400, value: b.imageType ? IMG_KEEP : b.imageUrl || '', placeholder: 'https://…' })
    );
  }),

  tplsave: (i, id) => modalFor(i, id, (b, t) => new ModalBuilder().setCustomId(`slpm:tplsave:${id}`).setTitle(t('slp.mTpl')).addComponents(
    input('name', t('slp.fTplName'), { required: true, max: 80, value: b.name })
  )),

  async chan(i, id) {
    await ack(i, 'update');
    const t = i.t; const b = await loadBox(id);
    if (!b) return renderBox(i, id);
    const types = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
    const rows = [];
    if (b.status === 'draft') rows.push(new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(`slps:cpub:${id}`).setChannelTypes(...types).setPlaceholder(t('slp.pickPub'))));
    rows.push(new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(`slps:cnot:${id}`).setChannelTypes(...types).setPlaceholder(t('slp.pickNotice'))));
    rows.push(new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(`slps:role:${id}`).setPlaceholder(t('slp.pickRole'))));
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`slp:noping:${id}`).setStyle(ButtonStyle.Secondary).setLabel(t('slp.bNoPing')),
      new ButtonBuilder().setCustomId(`slp:view:${id}`).setStyle(ButtonStyle.Primary).setLabel(t('slp.bBack'))
    ));
    return show(i, { content: t('slp.chanHelp'), components: rows });
  },
  async noping(i, id) { await ack(i, 'update'); await slb.update(id, { clearPing: true }); return renderBox(i, id, i.t('slp.saved')); },

  // Acciones directas (sin pantallas de confirmación): el botón ya dice exactamente lo que hace.
  async open(i, id, client) { await ack(i, 'update'); const note = await publishBox(i, client, id); return renderBox(i, id, note); },

  async close(i, id, client) {
    await ack(i, 'update');
    const t = i.t;
    if (!(await SpecialLootbox.exists({ _id: id, guildId: i.guildId, status: 'open' }))) return renderBox(i, id, t('slb.err.closed'));
    await audit({ guildId: i.guildId, action: 'slb_close', byId: i.user.id, details: { id } });
    const box = await slb.closeAndDraw(id, { force: true });
    if (!box) return renderBox(i, id, t('slb.err.closed'));
    await slb.payout(id);
    ui.announce(client, id).catch((e) => console.error('[slb] anuncio', e)); // el revelado escalonado sigue en segundo plano
    return renderBox(i, id, t('slb.closing', { n: box.winners.length }));
  },

  async cancel(i, id, client) {
    await ack(i, 'update');
    const t = i.t;
    const box = await slb.cancel(id);
    if (!box) return renderBox(i, id, t('slb.err.notEditable'));
    await audit({ guildId: box.guildId, action: 'slb_cancel', byId: i.user.id, details: { id: box._id, entriesPool: box.entriesPool } });
    await ui.refreshMessage(client, { ...box.toObject(), status: 'cancelled' }, { force: true });
    return renderBox(i, id, t('slb.cancelled', { pool: fmt(box.entriesPool), emoji: EMOJI }));
  },
};

const onAdminButton = guarded('button', 'update', async (i, args, client) => {
  const act = args[0];
  if (Object.hasOwn(PANEL, act)) return PANEL[act](i, client);
  const id = idOf(args);
  if (!id || !Object.hasOwn(MANAGE, act)) return i.reply({ content: i.t('slb.err.notFound'), ...eph });
  return MANAGE[act](i, id, client);
});

// ------------------------------------------------------------------ modales (slpm:<acción>:<id>)
/** Cada modal responde (defer) antes de tocar la BD y termina editando el mensaje del gestor. */
const MODALS = {
  async new(i, args, client) {
    const t = i.t;
    await ack(i, 'reply'); // mensaje nuevo: el modal salió del panel público
    const ms = parseDuration(val(i, 'dur'));
    if (!ms) throw new slb.SlbError('duration');
    const { entryFee, maxTickets } = parseFeeMax(val(i, 'feemax'));
    const channelId = /^\d+$/.test(args[1] || '') ? args[1] : i.channelId;
    const box = await slb.create({
      guildId: i.guildId, channelId, createdBy: i.user.id, lang: i.lang, name: val(i, 'name'), durationMs: ms, basePool: intOf(val(i, 'base'), 'base'),
      entryFee, maxTickets: maxTickets ?? 1, curveBp: slb.parseCurve(val(i, 'curve')),
    });
    await audit({ guildId: box.guildId, action: 'slb_create', byId: i.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, curveBp: box.curveBp } });
    return show(i, managerView(t, box.toObject(), t('slb.created')));
  },

  async data(i, args) {
    await ack(i, 'update');
    const id = idOf(args);
    const patch = { name: val(i, 'name'), basePool: intOf(val(i, 'base'), 'base'), curveBp: slb.parseCurve(val(i, 'curve')), ...parseFeeMax(val(i, 'feemax')) };
    const dur = val(i, 'dur');
    if (dur) { patch.durationMs = parseDuration(dur); if (!patch.durationMs) throw new slb.SlbError('duration'); }
    if (patch.maxTickets === undefined) delete patch.maxTickets;
    const box = await slb.update(id, patch);
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, max: box.maxTickets, curveBp: box.curveBp, endsAt: box.endsAt } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return renderBox(i, id, i.t('slb.edited'));
  },

  async text(i, args) {
    await ack(i, 'update');
    const id = idOf(args);
    const box = await slb.update(id, { description: val(i, 'desc'), ...parseNotify(val(i, 'notify')) });
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, notify1h: box.notify1h, notify30m: box.notify30m } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return renderBox(i, id, i.t('slb.edited'));
  },

  async prizes(i, args) {
    await ack(i, 'update');
    const id = idOf(args);
    const patch = {};
    for (const n of [1, 2, 3]) patch[`nft${n}`] = val(i, `nft${n}`) || '-'; // el formulario muestra el estado completo: vacío = quitar
    const [amount, network, place, ...noteParts] = val(i, 'crypto').split('|').map((x) => x.trim());
    if (!amount) patch.cryptoAmount = '-';
    else {
      patch.cryptoAmount = amount; patch.cryptoNetwork = network || ''; patch.cryptoNote = noteParts.join(' | ');
      if (place) { const p = Number(place); if (!Number.isInteger(p) || p < 1 || p > slb.PLACES) throw new slb.SlbError('format', { hint: '0.05 | Ronin | 1 | nota' }); patch.cryptoPlace = p; }
    }
    const img = val(i, 'image');
    if (img !== IMG_KEEP) Object.assign(patch, !img || img === '-' ? { removeImage: true } : await slb.imageFromLink(img)); // enlace de Discord -> se guarda en MongoDB
    const box = await slb.update(id, patch);
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, nftSlots: box.nftSlots, crypto: box.crypto, image: img === IMG_KEEP ? 'kept' : patch.removeImage ? 'removed' : patch.image ? 'stored' : patch.imageUrl } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return renderBox(i, id, i.t('slb.edited'));
  },

  async tplsave(i, args) {
    await ack(i, 'update');
    const id = idOf(args);
    const { tpl, created } = await tpls.saveFromBox(id, val(i, 'name'), i.user.id);
    await audit({ guildId: i.guildId, action: 'slb_template_save', byId: i.user.id, details: { template: tpl._id, name: tpl.name, fromBox: id, created } });
    return renderBox(i, id, i.t(created ? 'slp.tplSaved' : 'slp.tplUpdated', { name: tpl.name }));
  },

  async deliver(i, args) {
    const t = i.t; const id = args[1];
    await ack(i, 'reply');
    if (!HEX24.test(id || '')) return show(i, { content: t('slb.claim.none') });
    const c = await Claim.findOneAndUpdate({ _id: id, guildId: i.guildId, status: { $in: ['pending', 'requested'] } }, { status: 'delivered', deliveredBy: i.user.id, deliveredAt: new Date(), txHash: val(i, 'tx') || null }, { new: true });
    if (!c) return show(i, { content: t('slb.claim.none') });
    await audit({ guildId: i.guildId, action: 'slb_deliver', byId: i.user.id, targetId: c.userId, details: { claim: c._id, label: c.label, tx: c.txHash } });
    return show(i, { content: t('slb.claim.delivered', { label: c.label, user: `<@${c.userId}>` }) });
  },
};

const onAdminModal = guarded('modal', 'update', async (i, args, client) => {
  const act = args[0];
  if (!Object.hasOwn(MODALS, act)) return i.reply({ content: i.t('slb.err.notFound'), ...eph });
  if (act !== 'new' && act !== 'deliver' && !idOf(args)) return i.reply({ content: i.t('slb.err.notFound'), ...eph });
  try { return await MODALS[act](i, args, client); } catch (e) { return fail(i, i.t, e, `modal:${act}`); }
});

// ------------------------------------------------------------------ menús (slps:<acción>[:<id>])
const SELECTS = {
  async pick(i) {
    await ack(i, 'update');
    const v = i.values[0];
    if (!HEX24.test(v)) return show(i, { content: i.t('slb.err.notFound') });
    return renderBox(i, v);
  },
  /** Reclamos: el modal se abre al instante (sin BD). */
  async claim(i) {
    const t = i.t; const v = i.values[0];
    if (!HEX24.test(v)) return i.reply({ content: t('slb.claim.none'), ...eph });
    return i.showModal(new ModalBuilder().setCustomId(`slpm:deliver:${v}`).setTitle(t('slp.mDeliver')).addComponents(input('tx', t('slp.fTx'), { max: 120 })));
  },
  /** Plantilla → crea la lootbox y la abre en 1 clic (si no puede publicar, la deja en borrador y lo dice). */
  async tplgo(i, args, client) {
    await ack(i, 'update');
    const t = i.t; const v = i.values[0];
    if (!HEX24.test(v)) return viewTemplates(i, t('slb.err.tplNotFound'));
    const box = await tpls.createBox(v, { guildId: i.guildId, channelId: i.channelId, createdBy: i.user.id, lang: i.lang });
    await audit({ guildId: i.guildId, action: 'slb_create', byId: i.user.id, details: { id: box._id, name: box.name, template: v } });
    const note = await publishBox(i, client, box._id);
    const fresh = await loadBox(box._id);
    return show(i, managerView(t, fresh, `${t('slp.tplLaunched')}\n${note}`));
  },
  async tpldel(i) {
    await ack(i, 'update');
    const t = i.t; const v = i.values[0];
    if (!HEX24.test(v)) return viewTemplates(i, t('slb.err.tplNotFound'));
    const r = await tpls.remove(v, i.guildId);
    await audit({ guildId: i.guildId, action: 'slb_template_delete', byId: i.user.id, details: { template: v, name: r.name } });
    return viewTemplates(i, t('slp.tplDeleted', { name: r.name }));
  },
  async cpub(i, args) { return setChannelOrRole(i, args, 'cpub'); },
  async cnot(i, args) { return setChannelOrRole(i, args, 'cnot'); },
  async role(i, args) { return setChannelOrRole(i, args, 'role'); },
};
async function setChannelOrRole(i, args, act) {
  await ack(i, 'update');
  const t = i.t; const id = idOf(args); const v = i.values[0];
  if (!id) return show(i, { content: t('slb.err.notFound') });
  if ((act === 'cpub' || act === 'cnot') && !(await canPost(i.client, v))) return renderBox(i, id, t('slp.noPerms', { channel: `<#${v}>` }));
  const patch = act === 'cpub' ? { channelId: v } : act === 'cnot' ? { noticeChannelId: v } : { pingRoleId: v };
  await slb.update(id, patch);
  await audit({ guildId: i.guildId, action: 'slb_edit', byId: i.user.id, details: { id, ...patch } });
  return renderBox(i, id, t('slp.saved'));
}
const onAdminSelect = guarded('select', 'update', async (i, args, client) => {
  const act = args[0];
  if (!Object.hasOwn(SELECTS, act)) return i.reply({ content: i.t('slb.err.notFound'), ...eph });
  return SELECTS[act](i, args, client);
});

// ------------------------------------------------------------------ jugadores (botones / modales PÚBLICOS)
async function doEnter(interaction, id, qty, deferred) {
  const t = interaction.t;
  try {
    if (!deferred) await interaction.deferReply(eph);
    const r = await slb.enter(id, interaction.user.id, qty, { guildId: interaction.guildId });
    await interaction.editReply({ content: t('slb.joined', { qty: r.qty, cost: r.cost > 0 ? t('slb.paid', { price: fmt(r.cost), emoji: EMOJI }) : t('slb.free'), mine: r.entry.tickets, pool: ui.poolLine(interaction.lang, r.box) }) });
    ui.refreshMessage(interaction.client, r.box).catch(() => {});
  } catch (e) {
    const msg = errText(t, e);
    if (!msg) console.error('[slb] entrar:', e);
    const content = msg || t('slp.errGeneric');
    if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(() => {});
    else await interaction.reply({ content, ...eph }).catch(() => {});
  }
}
async function onJoin(interaction, args) {
  const [action, id] = args;
  const t = interaction.t;
  try {
    if (!HEX24.test(id || '')) return await interaction.reply({ content: t('slb.err.notFound'), ...eph });
    if (action === 'claim') return await onClaimButton(interaction, id);
    if (action !== 'join') return;
    const box = await within(SpecialLootbox.findById(id).select('status endsAt maxTickets entryFee guildId lang').lean());
    if (box === TIMEOUT) return await interaction.reply({ content: t('slp.busy'), ...eph });
    if (!box || box.guildId !== interaction.guildId) return await interaction.reply({ content: t('slb.err.notFound'), ...eph });
    if (box.status !== 'open' || box.endsAt <= new Date()) return await interaction.reply({ content: t('slb.err.closed'), ...eph });
    if (box.maxTickets <= 1) return await doEnter(interaction, id, 1, false);
    const mineDoc = await within(Entry.findOne({ lootboxId: id, userId: interaction.user.id }).select('tickets').lean());
    if (mineDoc === TIMEOUT) return await interaction.reply({ content: t('slp.busy'), ...eph });
    const left = box.maxTickets - (mineDoc?.tickets || 0);
    if (left <= 0) return await interaction.reply({ content: t('slb.err.limit', { max: box.maxTickets }), ...eph });
    return await interaction.showModal(new ModalBuilder().setCustomId(`slbm:qty:${id}`).setTitle(t('slb.modal.qtyTitle'))
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('qty').setLabel(t('slb.modal.qtyLabel', { max: left })).setStyle(TextInputStyle.Short).setValue('1').setRequired(true).setMaxLength(4))));
  } catch (e) {
    console.error('[slb] join:', e);
    const content = t('slp.errGeneric');
    if (interaction.deferred || interaction.replied) await interaction.followUp({ content, ...eph }).catch(() => {});
    else await interaction.reply({ content, ...eph }).catch(() => {});
  }
}
async function onModal(interaction, args) {
  const [action, id] = args;
  const t = interaction.t;
  try {
    if (!HEX24.test(id || '')) return await interaction.reply({ content: t('slb.err.notFound'), ...eph });
    if (action === 'qty') {
      await interaction.deferReply(eph);
      const qty = Number(interaction.fields.getTextInputValue('qty').trim());
      if (!Number.isSafeInteger(qty) || qty < 1) return await interaction.editReply({ content: t('slb.err.qty', { max: CFG.maxTicketsPerUser }) });
      return await doEnter(interaction, id, qty, true);
    }
    if (action === 'wallet') {
      await interaction.deferReply(eph);
      const wallet = interaction.fields.getTextInputValue('wallet').trim();
      if (!/^(ronin:)?0x[a-fA-F0-9]{40}$/.test(wallet)) return await interaction.editReply({ content: t('slb.claim.badWallet') });
      const note = interaction.fields.getTextInputValue('note')?.trim().slice(0, 200) || '';
      const res = await Claim.updateMany({ lootboxId: id, userId: interaction.user.id, status: { $in: ['pending', 'requested'] } }, { status: 'requested', wallet, requestedAt: new Date(), ...(note ? { note } : {}) });
      if (!res.matchedCount) return await interaction.editReply({ content: t('slb.claim.none') });
      await interaction.editReply({ content: t('slb.claim.sent') });
      const claims = await Claim.find({ lootboxId: id, userId: interaction.user.id, status: 'requested' }).lean();
      notifyAdmins(interaction.client, { embeds: [new EmbedBuilder().setColor(0xffc233).setTitle(t('slb.claim.adminTitle')).setDescription(`<@${interaction.user.id}> — ${claims.map((c) => `**${c.label}** (#${c.place})`).join(', ')}\n\`${wallet}\``)] }).catch(() => {});
    }
  } catch (e) {
    console.error('[slb] modal público:', e);
    const content = t('slp.errGeneric');
    if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(() => {});
    else await interaction.reply({ content, ...eph }).catch(() => {});
  }
}
async function onClaimButton(interaction, id) {
  const t = interaction.t;
  const claims = await within(Claim.find({ lootboxId: id, userId: interaction.user.id, status: { $in: ['pending', 'requested'] } }).lean());
  if (claims === TIMEOUT) return interaction.reply({ content: t('slp.busy'), ...eph });
  if (!claims.length) return interaction.reply({ content: t('slb.claim.none'), ...eph });
  const hint = claims.find((c) => c.wallet)?.wallet || claims.find((c) => c.walletHint)?.walletHint || '';
  const wallet = new TextInputBuilder().setCustomId('wallet').setLabel(t('slb.modal.walletLabel')).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60);
  if (hint) wallet.setValue(hint);
  return interaction.showModal(new ModalBuilder().setCustomId(`slbm:wallet:${id}`).setTitle(t('slb.modal.walletTitle')).addComponents(
    new ActionRowBuilder().addComponents(wallet),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('note').setLabel(t('slb.modal.noteLabel')).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200))
  ));
}

module.exports = {
  adminOnly: true,
  data: new SlashCommandBuilder()
    .setName('lootbox-panel')
    .setDescription('(Admin) Publica el panel de gestión de la Lootbox Especial')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addChannelOption((o) => o.setName('canal').setDescription('Canal donde publicar el panel (por defecto, este)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),

  async execute(interaction, client) {
    const t = interaction.t;
    try {
      await interaction.deferReply(eph);
      if (!canManage(interaction.user.id)) return await interaction.editReply({ content: t('slb.err.admin') });
      const chosen = interaction.options.getChannel('canal');
      const channel = await client.channels.fetch(chosen?.id || interaction.channelId).catch(() => null);
      if (!channel || !(await canPost(client, channel.id))) return await interaction.editReply({ content: t('slp.noPerms', { channel: `<#${chosen?.id || interaction.channelId}>` }) });
      const L = langForGuild(interaction.guild);
      const embed = new EmbedBuilder().setColor(0xffc233).setTitle(tr(L, 'slp.title')).setDescription(tr(L, 'slp.desc'));
      const b = (act, key, style) => new ButtonBuilder().setCustomId(`slp:${act}`).setStyle(style).setLabel(tr(L, `slp.${key}`));
      const row = new ActionRowBuilder().addComponents(b('new', 'btnNew', ButtonStyle.Success), b('templates', 'btnTemplates', ButtonStyle.Primary), b('manage', 'btnManage', ButtonStyle.Secondary), b('claims', 'btnClaims', ButtonStyle.Secondary));
      const msg = await channel.send({ embeds: [embed], components: [row] });
      await msg.pin().catch(() => {}); // fijado si el bot tiene "Gestionar mensajes"
      await audit({ guildId: interaction.guildId, action: 'slb_panel', byId: interaction.user.id, details: { channelId: channel.id, messageId: msg.id } });
      return await interaction.editReply({ content: t('slp.posted', { channel: `<#${channel.id}>` }) });
    } catch (e) {
      console.error('[slb] /lootbox-panel:', e);
      const content = t('slp.errGeneric');
      if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(() => {});
      else await interaction.reply({ content, ...eph }).catch(() => {});
    }
  },

  components: [
    { kind: 'button', prefix: 'slb', execute: (i, args) => onJoin(i, args) }, // público: entrar / reclamar
    { kind: 'modal', prefix: 'slbm', execute: (i, args) => onModal(i, args) }, // público
    { kind: 'button', prefix: 'slp', adminOnly: true, execute: (i, args, c) => onAdminButton(i, args, c) },
    { kind: 'modal', prefix: 'slpm', adminOnly: true, execute: (i, args, c) => onAdminModal(i, args, c) },
    { kind: 'select', prefix: 'slps', adminOnly: true, execute: (i, args, c) => onAdminSelect(i, args, c) },
  ],
};
