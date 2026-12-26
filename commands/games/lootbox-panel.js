// /lootbox-panel — (Admin) publica el PANEL de la Lootbox Especial. Todo se gestiona con botones, menús y modales:
//   Crear · Gestionar (editar datos / curva y avisos / premios / imagen / canales · abrir · cerrar y sortear · cancelar) · Estado · Reclamos.
// Los botones del panel y del gestor son solo para admins (se comprueba en events/interactionCreate.js y aquí con SPECIAL_LOOTBOX_ADMIN_IDS).
// Los componentes PÚBLICOS (entrar con ticket y reclamar premio, prefijos slb / slbm) siguen igual que en la v7.24: los mensajes ya publicados siguen funcionando.
const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, EmbedBuilder, PermissionsBitField,
} = require('discord.js');
const config = require('../../config');
const SpecialLootbox = require('../../models/SpecialLootbox');
const Entry = require('../../models/SpecialLootboxEntry');
const Claim = require('../../models/SpecialLootboxClaim');
const slb = require('../../services/specialLootbox');
const ui = require('../../services/specialLootboxDiscord');
const { audit, notifyAdmins } = require('../../utils/adminLog');
const { parseDuration, fmt } = require('../../utils/helpers');
const { langForGuild, t: tr } = require('../../utils/i18n');

const eph = { flags: MessageFlags.Ephemeral };
const CFG = config.specialLootbox;
const HEX24 = /^[a-f\d]{24}$/i;
const EMOJI = config.currency.emoji;
const canManage = (userId) => !CFG.adminIds.length || CFG.adminIds.includes(userId);
const errText = (t, e) => (e instanceof slb.SlbError ? t(`slb.err.${e.code}`, e.vars) : null);

/** ms -> "2h30m" (para rellenar el modal). */
function fmtDur(ms) {
  const parts = [['d', 864e5], ['h', 36e5], ['m', 6e4]];
  let out = '';
  for (const [u, v] of parts) { const n = Math.floor(ms / v); if (n) { out += `${n}${u}`; ms -= n * v; } }
  return out || '1m';
}
const input = (id, label, { style = TextInputStyle.Short, value, required = false, max = 100, placeholder } = {}) => {
  const i = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required).setMaxLength(max);
  if (value) i.setValue(String(value).slice(0, max));
  if (placeholder) i.setPlaceholder(placeholder.slice(0, 100));
  return new ActionRowBuilder().addComponents(i);
};
const val = (i, id) => (i.fields.getTextInputValue(id) ?? '').trim();
const intOf = (s, code) => { const n = Number(String(s).replace(/[.,_\s]/g, '')); if (!Number.isSafeInteger(n) || n < 0) throw new slb.SlbError(code || 'format', { hint: s, max: code === 'fee' ? CFG.maxFee : code === 'tickets' ? CFG.maxTicketsPerUser : CFG.maxBasePool }); return n; };
const idOf = (args) => (HEX24.test(args[1] || '') ? args[1] : null);

// ------------------------------------------------------------------ vistas
const loadBox = (id) => SpecialLootbox.findById(id).select('-imageData').lean();

/** Embed + botones de la caja que se está gestionando (mensaje efímero). */
function managerView(t, box) {
  const L = ui.lang(box);
  const draft = box.status === 'draft', open = box.status === 'open';
  const chans = [`📢 <#${box.channelId}>`, `🔔 <#${box.noticeChannelId || box.channelId}>`, box.pingRoleId ? `🏷️ <@&${box.pingRoleId}>` : t('slp.noPing')].join(' · ');
  const schedule = open
    ? `<t:${Math.floor(new Date(box.endsAt).getTime() / 1000)}:R> (<t:${Math.floor(new Date(box.endsAt).getTime() / 1000)}:f>)`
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
  const id = box._id;
  const b = (act, key, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`slp:${act}:${id}`).setStyle(style).setLabel(t(`slp.${key}`));
  const rows = [];
  if (draft || open) {
    rows.push(new ActionRowBuilder().addComponents(b('data', 'bData'), b('curve', 'bCurve'), b('prizes', 'bPrizes'), b('img', 'bImg')));
    rows.push(new ActionRowBuilder().addComponents(
      b('chan', 'bChan'),
      draft ? b('open', 'bOpen', ButtonStyle.Success) : b('close', 'bClose', ButtonStyle.Danger),
      b('cancel', 'bCancel', ButtonStyle.Danger),
      b('view', 'bRefresh')
    ));
  } else rows.push(new ActionRowBuilder().addComponents(b('view', 'bRefresh')));
  return { embeds: [e], components: rows };
}

async function showBox(interaction, id, extra = '', { update = true } = {}) {
  const t = interaction.t;
  const box = await loadBox(id);
  if (!box || box.guildId !== interaction.guildId) {
    const p = { content: t('slb.err.notFound'), embeds: [], components: [] };
    return update ? interaction.update(p) : interaction.reply({ ...p, ...eph });
  }
  const view = managerView(t, box);
  const payload = { content: extra || '', ...view };
  return update ? interaction.update(payload) : interaction.reply({ ...payload, ...eph });
}

const confirmRow = (id, act, t) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`slp:${act}ok:${id}`).setStyle(ButtonStyle.Danger).setLabel(t('slp.bConfirm')),
  new ButtonBuilder().setCustomId(`slp:view:${id}`).setStyle(ButtonStyle.Secondary).setLabel(t('slp.bBack'))
);

/** Comprueba que el bot puede publicar en el canal antes de abrir (evita una caja abierta sin mensaje). */
async function canPost(client, channelId) {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch?.guild) return false;
  const me = ch.guild.members.me || (await ch.guild.members.fetchMe().catch(() => null));
  const p = me && ch.permissionsFor?.(me);
  return !!p?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);
}

// ------------------------------------------------------------------ botones del panel (admin)
const PANEL = {
  async new(interaction) {
    const t = interaction.t;
    const modal = new ModalBuilder().setCustomId(`slpm:new:${interaction.channelId}`).setTitle(t('slp.mNew'))
      .addComponents(
        input('name', t('slp.fName'), { required: true, max: 80 }),
        input('dur', t('slp.fDur'), { required: true, max: 20, placeholder: '2h, 1d, 1h30m' }),
        input('base', t('slp.fBase'), { required: true, max: 12, value: CFG.defaultBasePool }),
        input('feemax', t('slp.fFeeMax'), { required: true, max: 20, value: '0 | 1', placeholder: '1000 | 3' }),
        input('curve', t('slp.fCurve'), { required: true, max: 40, value: CFG.defaultCurve })
      );
    return interaction.showModal(modal);
  },

  async manage(interaction) {
    const t = interaction.t;
    await interaction.deferReply(eph);
    const boxes = await SpecialLootbox.find({ guildId: interaction.guildId }).select('-imageData').sort({ createdAt: -1 }).limit(25).lean();
    if (!boxes.length) return interaction.editReply(t('slp.manageNone'));
    const menu = new StringSelectMenuBuilder().setCustomId('slps:pick').setPlaceholder(t('slp.managePick'))
      .addOptions(boxes.map((b) => ({ label: `${b.name}`.slice(0, 100), description: `${t(`slb.status.${b.status}`)} · ${fmt(slb.totalPool(b))}`.slice(0, 100), value: String(b._id) })));
    return interaction.editReply({ content: t('slp.managePick'), components: [new ActionRowBuilder().addComponents(menu)] });
  },

  async list(interaction) {
    const t = interaction.t;
    await interaction.deferReply(eph);
    const boxes = await SpecialLootbox.find({ guildId: interaction.guildId }).select('-imageData').sort({ createdAt: -1 }).limit(10).lean();
    if (!boxes.length) return interaction.editReply(t('slb.none'));
    const lines = boxes.map((b) => `**${b.name}** · ${t(`slb.status.${b.status}`)} · ${ui.poolLine(interaction.lang, b)} · ${fmt(b.participants)}👥 ${fmt(b.totalTickets)}🎟️${b.endsAt && b.status === 'open' ? ` · <t:${Math.floor(new Date(b.endsAt).getTime() / 1000)}:R>` : ''}\n\`${b._id}\``);
    return interaction.editReply({ content: lines.join('\n\n').slice(0, 1900) });
  },

  async claims(interaction) {
    const t = interaction.t;
    await interaction.deferReply(eph);
    const claims = await Claim.find({ guildId: interaction.guildId, status: { $in: ['pending', 'requested'] } }).sort({ createdAt: 1 }).limit(25).lean();
    if (!claims.length) return interaction.editReply(t('slb.claim.noneAdmin'));
    const detail = claims.map((c) => `${c.kind === 'nft' ? '🖼️' : '💎'} **${c.label}** · #${c.place} · <@${c.userId}> · ${c.status === 'requested' ? `✅ \`${c.wallet}\`` : `⏳ ${c.walletHint ? `(\`${c.walletHint}\`)` : t('slb.claim.noWallet')}`}${c.note ? `\n└ ${c.note}` : ''}`).join('\n');
    const menu = new StringSelectMenuBuilder().setCustomId('slps:claim').setPlaceholder(t('slp.claimsPick'))
      .addOptions(claims.map((c) => ({ label: `${c.kind === 'nft' ? '🖼️' : '💎'} #${c.place} ${c.label}`.slice(0, 100), description: String(c.userId), value: String(c._id) })));
    return interaction.editReply({ content: detail.slice(0, 1900), components: [new ActionRowBuilder().addComponents(menu)], allowedMentions: { parse: [] } });
  },
};

// ------------------------------------------------------------------ botones del gestor (admin)
const MANAGE = {
  view: (i, id) => showBox(i, id),

  async data(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b) return showBox(i, id);
    return i.showModal(new ModalBuilder().setCustomId(`slpm:data:${id}`).setTitle(t('slp.mData')).addComponents(
      input('name', t('slp.fName'), { required: true, max: 80, value: b.name }),
      input('desc', t('slp.fDesc'), { style: TextInputStyle.Paragraph, max: 400, value: b.description }),
      input('dur', t('slp.fDurEdit'), { max: 20, placeholder: b.status === 'draft' ? fmtDur(b.durationMs) : '2h, 1d, 1h30m' }),
      input('base', t('slp.fBase'), { required: true, max: 12, value: b.basePool }),
      input('feemax', t('slp.fFeeMax'), { required: true, max: 20, value: `${b.entryFee} | ${b.maxTickets}` })
    ));
  },

  async curve(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b) return showBox(i, id);
    const notify = [b.notify1h ? '1h' : null, b.notify30m ? '30m' : null].filter(Boolean).join(', ') || 'no';
    return i.showModal(new ModalBuilder().setCustomId(`slpm:curve:${id}`).setTitle(t('slp.mCurve')).addComponents(
      input('curve', t('slp.fCurve'), { required: true, max: 40, value: b.curveBp.map((v) => v / 100).join(',') }),
      input('notify', t('slp.fNotify'), { required: true, max: 20, value: notify, placeholder: '1h, 30m' })
    ));
  },

  async prizes(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b) return showBox(i, id);
    const nft = (p) => b.nftSlots.find((s) => s.place === p)?.label || '';
    const c = b.crypto;
    return i.showModal(new ModalBuilder().setCustomId(`slpm:prizes:${id}`).setTitle(t('slp.mPrizes')).addComponents(
      input('nft1', t('slp.fNft', { n: 1 }), { max: 100, value: nft(1) }),
      input('nft2', t('slp.fNft', { n: 2 }), { max: 100, value: nft(2) }),
      input('nft3', t('slp.fNft', { n: 3 }), { max: 100, value: nft(3) }),
      input('crypto', t('slp.fCrypto'), { max: 80, value: c ? [c.amount, c.network || '', c.place || 1].join(' | ') : '', placeholder: '0.05 | Ronin | 1' }),
      input('cnote', t('slp.fCryptoNote'), { max: 120, value: c?.note || '' })
    ));
  },

  async img(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b) return showBox(i, id);
    return i.showModal(new ModalBuilder().setCustomId(`slpm:img:${id}`).setTitle(t('slp.mImg')).addComponents(
      input('url', t('slp.fImage'), { max: 400, value: b.imageUrl || '', placeholder: 'https://…' })
    ));
  },

  async chan(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b) return showBox(i, id);
    const types = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
    const rows = [];
    if (b.status === 'draft') rows.push(new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(`slps:cpub:${id}`).setChannelTypes(...types).setPlaceholder(t('slp.pickPub'))));
    rows.push(new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(`slps:cnot:${id}`).setChannelTypes(...types).setPlaceholder(t('slp.pickNotice'))));
    rows.push(new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(`slps:role:${id}`).setPlaceholder(t('slp.pickRole'))));
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`slp:noping:${id}`).setStyle(ButtonStyle.Secondary).setLabel(t('slp.bNoPing')),
      new ButtonBuilder().setCustomId(`slp:view:${id}`).setStyle(ButtonStyle.Primary).setLabel(t('slp.bBack'))
    ));
    return i.update({ content: t('slp.chanHelp'), embeds: [], components: rows });
  },

  async noping(i, id) {
    await slb.update(id, { clearPing: true });
    return showBox(i, id, i.t('slp.saved'));
  },

  async open(i, id, client) {
    const t = i.t; const b = await loadBox(id);
    if (!b || b.status !== 'draft') return showBox(i, id, t('slb.err.notDraft'));
    if (!(await canPost(client, b.channelId))) return showBox(i, id, t('slp.noPerms', { channel: `<#${b.channelId}>` }));
    const box = await slb.open(id);
    if (!box) return showBox(i, id, t('slb.err.notDraft'));
    await ui.publish(client, box);
    await audit({ guildId: box.guildId, action: 'slb_open', byId: i.user.id, details: { id: box._id } });
    return showBox(i, id, t('slb.opened', { channel: `<#${box.channelId}>` }));
  },

  async close(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b || b.status !== 'open') return showBox(i, id, t('slb.err.closed'));
    return i.update({ content: t('slp.confirmClose', { name: b.name, tickets: fmt(b.totalTickets), pool: ui.poolLine(ui.lang(b), b) }), embeds: [], components: [confirmRow(id, 'close', t)] });
  },
  async closeok(i, id, client) {
    const t = i.t;
    if (!(await SpecialLootbox.exists({ _id: id, guildId: i.guildId, status: 'open' }))) return showBox(i, id, t('slb.err.closed'));
    await i.update({ content: t('slp.closing'), embeds: [], components: [] });
    await audit({ guildId: i.guildId, action: 'slb_close', byId: i.user.id, details: { id } });
    const box = await slb.closeAndDraw(id, { force: true });
    if (!box) return i.editReply({ content: t('slb.err.closed') });
    await slb.payout(id);
    ui.announce(client, id).catch((e) => console.error('[slb] anuncio', e)); // el revelado escalonado sigue en segundo plano
    return i.editReply({ content: t('slb.closing', { n: box.winners.length }), components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`slp:view:${id}`).setStyle(ButtonStyle.Secondary).setLabel(t('slp.bBack')))] });
  },

  async cancel(i, id) {
    const t = i.t; const b = await loadBox(id);
    if (!b || !['draft', 'open'].includes(b.status)) return showBox(i, id, t('slb.err.notEditable'));
    return i.update({ content: t('slp.confirmCancel', { name: b.name, pool: fmt(b.entriesPool), emoji: EMOJI }), embeds: [], components: [confirmRow(id, 'cancel', t)] });
  },
  async cancelok(i, id, client) {
    const t = i.t;
    if (!(await SpecialLootbox.exists({ _id: id, guildId: i.guildId }))) return showBox(i, id);
    const box = await slb.cancel(id);
    if (!box) return showBox(i, id, t('slb.err.notEditable'));
    await audit({ guildId: box.guildId, action: 'slb_cancel', byId: i.user.id, details: { id: box._id, entriesPool: box.entriesPool } });
    await ui.refreshMessage(client, { ...box.toObject(), status: 'cancelled' }, { force: true });
    return showBox(i, id, t('slb.cancelled', { pool: fmt(box.entriesPool), emoji: EMOJI }));
  },
};

async function onAdminButton(i, args, client) {
  const t = i.t;
  if (!canManage(i.user.id)) return i.reply({ content: t('slb.err.admin'), ...eph });
  const act = args[0];
  try {
    if (PANEL[act]) return await PANEL[act](i, client);
    const id = idOf(args);
    if (!id) return i.reply({ content: t('slb.err.notFound'), ...eph });
    if (!MANAGE[act]) return;
    const owned = await SpecialLootbox.exists({ _id: id, guildId: i.guildId });
    if (!owned) return showBox(i, id);
    return await MANAGE[act](i, id, client);
  } catch (e) {
    const msg = errText(t, e);
    if (!msg) throw e;
    return i.replied || i.deferred ? i.editReply({ content: msg }) : i.reply({ content: msg, ...eph });
  }
}

// ------------------------------------------------------------------ modales (admin)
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

/** Los modales abiertos desde el gestor (mensaje efímero) actualizan ese mismo mensaje; el de "Crear" (abierto desde el panel público) responde aparte. */
const finish = (i, id, extra) => (i.isFromMessage?.() ? showBox(i, id, extra) : showBox(i, id, extra, { update: false }));

const MODALS = {
  async new(i, args) {
    const t = i.t;
    const ms = parseDuration(val(i, 'dur'));
    if (!ms) throw new slb.SlbError('duration');
    const { entryFee, maxTickets } = parseFeeMax(val(i, 'feemax'));
    const channelId = /^\d+$/.test(args[1] || '') ? args[1] : i.channelId;
    const box = await slb.create({
      guildId: i.guildId, channelId, createdBy: i.user.id, lang: i.lang, name: val(i, 'name'), durationMs: ms, basePool: intOf(val(i, 'base'), 'base'),
      entryFee, maxTickets: maxTickets ?? 1, curveBp: slb.parseCurve(val(i, 'curve')),
    });
    await audit({ guildId: box.guildId, action: 'slb_create', byId: i.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, curveBp: box.curveBp } });
    const view = managerView(t, box.toObject());
    return i.reply({ content: t('slb.created'), ...view, ...eph });
  },

  async data(i, args) {
    const id = idOf(args); const patch = { name: val(i, 'name'), description: val(i, 'desc'), basePool: intOf(val(i, 'base'), 'base'), ...parseFeeMax(val(i, 'feemax')) };
    const dur = val(i, 'dur');
    if (dur) { patch.durationMs = parseDuration(dur); if (!patch.durationMs) throw new slb.SlbError('duration'); }
    if (patch.maxTickets === undefined) delete patch.maxTickets;
    const box = await slb.update(id, patch);
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, name: box.name, basePool: box.basePool, fee: box.entryFee, max: box.maxTickets, endsAt: box.endsAt } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return finish(i, id, i.t('slb.edited'));
  },

  async curve(i, args) {
    const id = idOf(args);
    const box = await slb.update(id, { curveBp: slb.parseCurve(val(i, 'curve')), ...parseNotify(val(i, 'notify')) });
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, curveBp: box.curveBp, notify1h: box.notify1h, notify30m: box.notify30m } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return finish(i, id, i.t('slb.edited'));
  },

  async prizes(i, args) {
    const id = idOf(args);
    const patch = {};
    for (const n of [1, 2, 3]) patch[`nft${n}`] = val(i, `nft${n}`) || '-'; // el formulario muestra el estado completo: vacío = quitar
    const [amount, network, place] = val(i, 'crypto').split('|').map((x) => x.trim());
    if (!amount) patch.cryptoAmount = '-';
    else {
      patch.cryptoAmount = amount; patch.cryptoNetwork = network || ''; patch.cryptoNote = val(i, 'cnote');
      if (place) { const p = Number(place); if (!Number.isInteger(p) || p < 1 || p > slb.PLACES) throw new slb.SlbError('format', { hint: '0.05 | Ronin | 1' }); patch.cryptoPlace = p; }
    }
    const box = await slb.update(id, patch);
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, nftSlots: box.nftSlots, crypto: box.crypto } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return finish(i, id, i.t('slb.edited'));
  },

  async img(i, args) {
    const id = idOf(args);
    const url = val(i, 'url');
    const patch = !url || url === '-' ? { removeImage: true } : await slb.imageFromLink(url); // enlace de Discord (subido a un canal) -> se guarda en MongoDB
    const box = await slb.update(id, patch);
    await audit({ guildId: box.guildId, action: 'slb_edit', byId: i.user.id, details: { id: box._id, image: patch.removeImage ? 'removed' : patch.image ? 'stored' : patch.imageUrl } });
    if (box.status === 'open') await ui.refreshMessage(i.client, box.toObject(), { force: true });
    return finish(i, id, i.t('slb.edited'));
  },

  async deliver(i, args) {
    const t = i.t; const id = args[1];
    if (!HEX24.test(id || '')) return i.reply({ content: t('slb.claim.none'), ...eph });
    const c = await Claim.findOneAndUpdate({ _id: id, guildId: i.guildId, status: { $in: ['pending', 'requested'] } }, { status: 'delivered', deliveredBy: i.user.id, deliveredAt: new Date(), txHash: val(i, 'tx') || null }, { new: true });
    if (!c) return i.reply({ content: t('slb.claim.none'), ...eph });
    await audit({ guildId: i.guildId, action: 'slb_deliver', byId: i.user.id, targetId: c.userId, details: { claim: c._id, label: c.label, tx: c.txHash } });
    return i.reply({ content: t('slb.claim.delivered', { label: c.label, user: `<@${c.userId}>` }), allowedMentions: { parse: [] }, ...eph });
  },
};

async function onAdminModal(i, args) {
  const t = i.t;
  if (!canManage(i.user.id)) return i.reply({ content: t('slb.err.admin'), ...eph });
  const fn = MODALS[args[0]];
  if (!fn) return;
  try {
    if (args[0] !== 'new' && args[0] !== 'deliver') {
      const id = idOf(args);
      if (!id || !(await SpecialLootbox.exists({ _id: id, guildId: i.guildId }))) return i.reply({ content: t('slb.err.notFound'), ...eph });
    }
    return await fn(i, args);
  } catch (e) {
    const msg = errText(t, e);
    if (!msg) throw e;
    return i.reply({ content: msg, ...eph });
  }
}

// ------------------------------------------------------------------ menús (admin)
async function onAdminSelect(i, args) {
  const t = i.t;
  if (!canManage(i.user.id)) return i.reply({ content: t('slb.err.admin'), ...eph });
  const [act] = args; const id = idOf(args); const v = i.values[0];
  try {
    if (act === 'pick') {
      if (!HEX24.test(v)) return i.update({ content: t('slb.err.notFound'), components: [] });
      return await showBox(i, v);
    }
    if (act === 'claim') {
      if (!HEX24.test(v)) return i.reply({ content: t('slb.claim.none'), ...eph });
      return await i.showModal(new ModalBuilder().setCustomId(`slpm:deliver:${v}`).setTitle(t('slp.mDeliver')).addComponents(input('tx', t('slp.fTx'), { max: 120 })));
    }
    if (!id || !(await SpecialLootbox.exists({ _id: id, guildId: i.guildId }))) return i.reply({ content: t('slb.err.notFound'), ...eph });
    const patch = act === 'cpub' ? { channelId: v } : act === 'cnot' ? { noticeChannelId: v } : act === 'role' ? { pingRoleId: v } : null;
    if (!patch) return;
    if (act === 'cpub' || act === 'cnot') {
      const ch = await i.client.channels.fetch(v).catch(() => null);
      if (!(await canPost(i.client, v)) || !ch) return i.reply({ content: t('slp.noPerms', { channel: `<#${v}>` }), ...eph });
    }
    await slb.update(id, patch);
    await audit({ guildId: i.guildId, action: 'slb_edit', byId: i.user.id, details: { id, ...patch } });
    return await showBox(i, id, t('slp.saved'));
  } catch (e) {
    const msg = errText(t, e);
    if (!msg) throw e;
    return i.reply({ content: msg, ...eph });
  }
}

// ------------------------------------------------------------------ jugadores (botones / modales PÚBLICOS, igual que v7.24)
async function replyEntered(interaction, box, cost, qty, mine) {
  const t = interaction.t;
  await interaction.reply({ content: t('slb.joined', { qty, cost: cost > 0 ? t('slb.paid', { price: fmt(cost), emoji: EMOJI }) : t('slb.free'), mine, pool: ui.poolLine(interaction.lang, box) }), ...eph });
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
  adminOnly: true,
  data: new SlashCommandBuilder()
    .setName('lootbox-panel')
    .setDescription('(Admin) Publica el panel de gestión de la Lootbox Especial')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addChannelOption((o) => o.setName('canal').setDescription('Canal donde publicar el panel (por defecto, este)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),

  async execute(interaction, client) {
    const t = interaction.t;
    if (!canManage(interaction.user.id)) return interaction.reply({ content: t('slb.err.admin'), ...eph });
    const chosen = interaction.options.getChannel('canal');
    const channel = await client.channels.fetch(chosen?.id || interaction.channelId).catch(() => null);
    if (!channel || !(await canPost(client, channel.id))) return interaction.reply({ content: t('slp.noPerms', { channel: `<#${chosen?.id || interaction.channelId}>` }), ...eph });
    const L = langForGuild(interaction.guild);
    const embed = new EmbedBuilder().setColor(0xffc233).setTitle(tr(L, 'slp.title')).setDescription(tr(L, 'slp.desc'));
    const b = (act, key, style) => new ButtonBuilder().setCustomId(`slp:${act}`).setStyle(style).setLabel(tr(L, `slp.${key}`));
    const row = new ActionRowBuilder().addComponents(b('new', 'btnNew', ButtonStyle.Success), b('manage', 'btnManage', ButtonStyle.Primary), b('list', 'btnList', ButtonStyle.Secondary), b('claims', 'btnClaims', ButtonStyle.Secondary));
    const msg = await channel.send({ embeds: [embed], components: [row] });
    await msg.pin().catch(() => {}); // fijado si el bot tiene "Gestionar mensajes"
    await audit({ guildId: interaction.guildId, action: 'slb_panel', byId: interaction.user.id, details: { channelId: channel.id, messageId: msg.id } });
    return interaction.reply({ content: t('slp.posted', { channel: `<#${channel.id}>` }), ...eph });
  },

  components: [
    { kind: 'button', prefix: 'slb', execute: (i, args) => onJoin(i, args) }, // público: entrar / reclamar
    { kind: 'modal', prefix: 'slbm', execute: (i, args) => onModal(i, args) }, // público
    { kind: 'button', prefix: 'slp', adminOnly: true, execute: (i, args, c) => onAdminButton(i, args, c) },
    { kind: 'modal', prefix: 'slpm', adminOnly: true, execute: (i, args) => onAdminModal(i, args) },
    { kind: 'select', prefix: 'slps', adminOnly: true, execute: (i, args) => onAdminSelect(i, args) },
  ],
};
