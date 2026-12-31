// /rumble-panel — (Admin) publica el panel privado de Piggy Rumble Royale + botón público "Unirme" (prefijo rmb).
//   Panel: ⚙️ Configurar · 🏆 Premios extra · 🚀 Lanzar ahora · ⏯️ Pausar/Reanudar · 🚫 Cancelar lobby · 📊 Estado · 🎁 Reclamos.
// Estabilidad: customId fijos (rmp:<acción>), sin collectors; cada handler responde a Discord LO PRIMERO (deferReply / showModal)
// y los modales con datos precargados leen MongoDB con límite de ~2 s. Errores siempre visibles para el admin.
const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, EmbedBuilder, PermissionsBitField,
} = require('discord.js');
const config = require('../../config');
const State = require('../../models/RumbleState');
const Run = require('../../models/RumbleRun');
const Claim = require('../../models/SpecialLootboxClaim');
const rumble = require('../../services/rumble');
const ui = require('../../services/rumbleDiscord');
const { audit } = require('../../utils/adminLog');
const { parseDuration, fmt } = require('../../utils/helpers');
const { langForGuild, t: tr } = require('../../utils/i18n');
const { MODIFIERS, NAMES } = require('../../data/rumble');

const eph = { flags: MessageFlags.Ephemeral };
const CFG = config.rumble;
const SLB = config.specialLootbox;
const EMOJI = config.currency.emoji;
const HEX24 = /^[a-f\d]{24}$/i;
const SOFT_MS = 2200;
const TIMEOUT = Symbol('timeout');
const within = (p, ms = SOFT_MS) => Promise.race([p, new Promise((r) => setTimeout(() => r(TIMEOUT), ms))]);

const canManage = (id) => !SLB.adminIds.length || SLB.adminIds.includes(id); // mismo criterio que la Lootbox Especial
const errText = (t, e) => (e instanceof rumble.RumbleError ? t(`rmb.err.${e.code}`, e.vars) : null);

// ------------------------------------------------------------------ utilidades de interacción
const show = (i, payload) => i.editReply({ content: '', embeds: [], components: [], ...payload, allowedMentions: { parse: [] } });
async function fail(i, t, e, where) {
  const msg = errText(t, e);
  if (!msg) console.error(`[rumble panel:${where}]`, e);
  const content = msg || t('rmb.errGeneric');
  try { if (i.deferred || i.replied) await i.followUp({ content, ...eph }); else await i.reply({ content, ...eph }); }
  catch (err) { console.error('[rumble panel] no pude avisar del error:', err.message); }
}
/** Admin + try/catch visible. Los handlers deciden cómo responden (defer o modal), siempre sin tocar la BD antes. */
const guarded = (where, fn) => async (i, args, client) => {
  try {
    if (!canManage(i.user.id)) return await i.reply({ content: i.t('rmb.err.admin'), ...eph });
    return await fn(i, args, client);
  } catch (e) { return fail(i, i.t, e, where); }
};

const input = (id, label, { style = TextInputStyle.Short, value, required = false, max = 100, placeholder } = {}) => {
  const x = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required).setMaxLength(max);
  if (value !== undefined && value !== null && String(value) !== '') x.setValue(String(value).slice(0, max));
  if (placeholder) x.setPlaceholder(placeholder.slice(0, 100));
  return new ActionRowBuilder().addComponents(x);
};
const val = (i, id) => (i.fields.getTextInputValue(id) ?? '').trim();
const fmtDur = (ms) => { let out = ''; for (const [u, v] of [['d', 864e5], ['h', 36e5], ['m', 6e4]]) { const n = Math.floor(ms / v); if (n) { out += `${n}${u}`; ms -= n * v; } } return out || '0m'; };
const intIn = (s, min, max, code = 'format') => { const n = Number(String(s).replace(/[.,_\s]/g, '')); if (!Number.isSafeInteger(n) || n < min || n > max) throw new rumble.RumbleError(code, { hint: s, min, max }); return n; };
const parts = (s) => String(s).split('|').map((x) => x.trim());

/** ¿Puede el bot escribir en el canal? */
async function canPost(client, channelId) {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch?.guild) return false;
  const me = ch.guild.members.me || (await ch.guild.members.fetchMe().catch(() => null));
  const p = me && ch.permissionsFor?.(me);
  return !!p?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);
}

// ------------------------------------------------------------------ vistas
async function statusEmbed(i) {
  const t = i.t;
  const state = await rumble.getState(i.guildId);
  const eff = rumble.effective(state);
  const run = state.activeRunId ? await Run.findById(state.activeRunId).lean() : null;
  const modMode = MODIFIERS[eff.modifier] ? (NAMES[i.lang] || NAMES.es)[eff.modifier][0] : eff.modifier === 'none' ? t('rmb.modNone') : t('rmb.modRotate');
  let ev = '—';
  try { ev = `x${rumble.expectedMult(eff.multWeights).toFixed(2)}`; } catch { /* pesos inválidos */ }
  const e = new EmbedBuilder().setColor(state.paused ? 0x7f8c8d : 0xffa8c5).setTitle(t('rmb.statusTitle'))
    .addFields(
      { name: t('rmb.stCycle'), value: state.paused ? t('rmb.stPaused') : state.nextSpawnAt ? t('rmb.stNext', { at: `<t:${Math.floor(state.nextSpawnAt.getTime() / 1000)}:R>`, w: rumble.parseWindows(eff.windows)[state.windowIndex]?.label || '—' }) : t('rmb.stNone') },
      { name: t('rmb.stRun'), value: run ? t('rmb.stRunLine', { status: t(`rmb.status.${run.status}`), n: run.playerCount, max: run.maxPlayers, pool: fmt(run.pool), emoji: EMOJI }) : t('rmb.stNoRun') },
      { name: t('rmb.stCfg'), value: t('rmb.stCfgLine', { fee: fmt(eff.entryFee), min: eff.minPlayers, max: eff.maxPlayers, lobby: fmtDur(eff.lobbyMs), notice: fmtDur(eff.noticeMs), windows: eff.windows, mod: modMode, ev, cap: eff.maxMultiplierPool > 0 ? fmt(eff.maxMultiplierPool) : '∞', channel: eff.channelId ? `<#${eff.channelId}>` : '⚠️ RUMBLE_CHANNEL_ID', ping: eff.pingRoleId ? `<@&${eff.pingRoleId}>` : t('rmb.noPing') }) },
      { name: t('rmb.stPrizes'), value: ui.prizeText(i.lang, { nftSlots: eff.nftSlots, crypto: eff.crypto }) || t('rmb.stNoPrizes') },
    );
  return e;
}

async function viewClaims(i) {
  const t = i.t;
  const claims = await Claim.find({ guildId: i.guildId, source: 'rumble', status: { $in: ['pending', 'requested'] } }).sort({ createdAt: 1 }).limit(25).lean();
  if (!claims.length) return show(i, { content: t('slb.claim.noneAdmin') });
  const detail = claims.map((c) => `${c.kind === 'nft' ? '🖼️' : '💎'} **${c.label}** · #${c.place} · <@${c.userId}> · ${c.status === 'requested' ? `✅ \`${c.wallet}\`` : `⏳ ${c.walletHint ? `(\`${c.walletHint}\`)` : t('slb.claim.noWallet')}`}${c.note ? `\n└ ${c.note}` : ''}`).join('\n');
  const menu = new StringSelectMenuBuilder().setCustomId('rmps:claim').setPlaceholder(t('slp.claimsPick'))
    .addOptions(claims.map((c) => ({ label: `${c.kind === 'nft' ? '🖼️' : '💎'} #${c.place} ${c.label}`.slice(0, 100), description: String(c.userId), value: String(c._id) })));
  return show(i, { content: detail.slice(0, 1900), components: [new ActionRowBuilder().addComponents(menu)] });
}

/** Vista de Canal / Ping (mensaje efímero): customId fijos rmps:chan / rmps:role y rmp:noping. */
async function chanView(i, note = '') {
  const t = i.t;
  const eff = rumble.effective(await rumble.getState(i.guildId));
  const rows = [
    new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('rmps:chan').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setPlaceholder(t('rmb.pickChan'))),
    new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('rmps:role').setPlaceholder(t('rmb.pickRole'))),
    new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('rmp:noping').setStyle(ButtonStyle.Secondary).setLabel(t('rmb.bNoPing'))),
  ];
  return { content: `${note ? `${note}\n\n` : ''}${t('rmb.chanHelp', { channel: eff.channelId ? `<#${eff.channelId}>` : '⚠️ —', ping: eff.pingRoleId ? `<@&${eff.pingRoleId}>` : t('rmb.noPing') })}`, components: rows };
}

// ------------------------------------------------------------------ acciones del panel (customId rmp:<acción>)
const ACTIONS = {
  /** Configurar: 1 modal (5 campos) con los valores actuales. No encadena más modales. */
  async cfg(i) {
    const t = i.t;
    const state = await within(rumble.getState(i.guildId));
    if (state === TIMEOUT) return i.reply({ content: t('rmb.busy'), ...eph });
    const e = rumble.effective(state);
    const mod = e.modifier === 'rotate' ? 'rotar' : e.modifier === 'none' ? 'ninguno' : e.modifier;
    return i.showModal(new ModalBuilder().setCustomId('rmpm:cfg').setTitle(t('rmb.mCfg')).addComponents(
      input('fee', t('rmb.fFee'), { required: true, max: 30, value: `${e.entryFee} | ${e.minPlayers} | ${e.maxPlayers}`, placeholder: '500 | 4 | 50' }),
      input('time', t('rmb.fTime'), { required: true, max: 20, value: `${fmtDur(e.lobbyMs)} | ${e.noticeMs ? fmtDur(e.noticeMs) : 'no'}`, placeholder: '10m | 20m' }),
      input('windows', t('rmb.fWindows'), { required: true, max: 80, value: e.windows, placeholder: '14:00-17:00,20:00-23:00' }),
      input('mod', t('rmb.fMod'), { required: true, max: 20, value: mod, placeholder: 'rotar | ninguno | mud | arsenal | ham | storm | truffle | golden' }),
      input('mult', t('rmb.fMult'), { required: true, max: 120, value: `${e.multWeights} | ${e.maxMultiplierPool || 0}`, placeholder: '1:55,2:25,3:10,5:3,10:0.5 | 0' })
    ));
  },
  async prizes(i) {
    const t = i.t;
    const state = await within(rumble.getState(i.guildId));
    if (state === TIMEOUT) return i.reply({ content: t('rmb.busy'), ...eph });
    const e = rumble.effective(state);
    const nft = (p) => e.nftSlots.find((s) => s.place === p)?.label || '';
    const c = e.crypto;
    return i.showModal(new ModalBuilder().setCustomId('rmpm:prizes').setTitle(t('rmb.mPrizes')).addComponents(
      input('nft1', t('slp.fNft', { n: 1 }), { max: 100, value: nft(1) }),
      input('nft2', t('slp.fNft', { n: 2 }), { max: 100, value: nft(2) }),
      input('nft3', t('slp.fNft', { n: 3 }), { max: 100, value: nft(3) }),
      input('crypto', t('slp.fCrypto'), { max: 160, value: c ? [c.amount, c.network || '', c.place || 1, c.note || ''].join(' | ') : '', placeholder: '0.05 | Ronin | 1 | nota' })
    ));
  },
  async launch(i, client) {
    await i.deferReply(eph);
    const t = i.t;
    const state = await rumble.getState(i.guildId);
    const eff = rumble.effective(state);
    if (!eff.channelId) throw new rumble.RumbleError('noChannel');
    if (!(await canPost(client, eff.channelId))) return show(i, { content: t('rmb.noPerms', { channel: `<#${eff.channelId}>` }) });
    const run = await rumble.createLobby(i.guildId, { source: 'manual', lang: i.lang });
    await ui.publishLobby(client, run);
    await audit({ guildId: i.guildId, action: 'rumble_launch', byId: i.user.id, details: { run: run._id, fee: run.entryFee, modifier: run.modifier } });
    return show(i, { content: t('rmb.launched', { channel: `<#${run.channelId}>` }) });
  },
  async toggle(i) {
    await i.deferReply(eph);
    const t = i.t;
    const state = await rumble.getState(i.guildId);
    const paused = !state.paused;
    await State.updateOne({ guildId: i.guildId }, { paused });
    if (!paused) await rumble.reschedule(i.guildId); // al reanudar se sortea una apertura nueva (la anterior pudo vencer)
    await audit({ guildId: i.guildId, action: paused ? 'rumble_pause' : 'rumble_resume', byId: i.user.id });
    return show(i, { content: t(paused ? 'rmb.paused' : 'rmb.resumed') });
  },
  async cancel(i, client) {
    await i.deferReply(eph);
    const t = i.t;
    const state = await rumble.getState(i.guildId);
    const run = state.activeRunId ? await Run.findOne({ _id: state.activeRunId, status: 'lobby' }).lean() : null;
    if (!run) return show(i, { content: t('rmb.noLobby') });
    const done = await rumble.cancel(run._id, 'admin');
    if (!done) return show(i, { content: t('rmb.noLobby') });
    await audit({ guildId: i.guildId, action: 'rumble_cancel', byId: i.user.id, details: { run: run._id, pool: run.pool } });
    await ui.announceCancel(client, done.toObject ? done.toObject() : done);
    return show(i, { content: t('rmb.cancelled', { n: run.playerCount, pool: fmt(run.pool), emoji: EMOJI }) });
  },
  /** Canal / Ping: selectores (solo canales de texto + rol opcional). Se guardan en MongoDB y aplican al instante. */
  async chan(i) { await i.deferReply(eph); return show(i, await chanView(i)); },
  /** Quitar el ping: se guarda '' (distinto de null) para que RUMBLE_PING_ROLE_ID no lo vuelva a poner. */
  async noping(i) {
    await i.deferUpdate();
    await rumble.saveConfig(i.guildId, { pingRoleId: '' });
    await audit({ guildId: i.guildId, action: 'rumble_config', byId: i.user.id, details: { pingRoleId: null } });
    return show(i, await chanView(i, i.t('rmb.pingCleared')));
  },
  async status(i) { await i.deferReply(eph); return show(i, { embeds: [await statusEmbed(i)] }); },
  async claims(i) { await i.deferReply(eph); return viewClaims(i); },
};
const onButton = guarded('button', async (i, args, client) => {
  if (!Object.hasOwn(ACTIONS, args[0])) return i.reply({ content: i.t('rmb.errGeneric'), ...eph });
  return ACTIONS[args[0]](i, client);
});

// ------------------------------------------------------------------ modales (rmpm:cfg / rmpm:prizes)
const MODALS = {
  async cfg(i) {
    await i.deferReply(eph);
    const t = i.t;
    const [feeS, minS, maxS] = parts(val(i, 'fee'));
    const entryFee = intIn(feeS, 0, CFG.maxFee), minPlayers = intIn(minS ?? CFG.minPlayers, 2, 100), maxPlayers = intIn(maxS ?? CFG.maxPlayers, minPlayers, 100);
    const [lobS, notS] = parts(val(i, 'time'));
    const lobbyMs = parseDuration(lobS); if (!lobbyMs || lobbyMs < CFG.minLobbyMs || lobbyMs > CFG.maxLobbyMs) throw new rumble.RumbleError('lobby');
    let noticeMs = 0;
    if (notS && !/^(no|0|-|none)$/i.test(notS)) { noticeMs = parseDuration(notS); if (!noticeMs || noticeMs > 6 * 3600_000) throw new rumble.RumbleError('notice'); }
    const windows = val(i, 'windows'); rumble.parseWindows(windows); // valida
    const m = val(i, 'mod').toLowerCase();
    const modifier = /^(rotar|rotate|rota)$/.test(m) ? 'rotate' : /^(ninguno|none|no|clasico|classic)$/.test(m) ? 'none' : MODIFIERS[m] ? m : null;
    if (!modifier) throw new rumble.RumbleError('modifier', { hint: 'rotar, ninguno, mud, arsenal, ham, storm, truffle, golden' });
    const [weights, capS] = parts(val(i, 'mult'));
    rumble.parseMult(weights); // valida
    const maxMultiplierPool = capS ? intIn(capS, 0, 1_000_000_000) : 0;
    const before = await rumble.getState(i.guildId);
    const prev = { windows: before.cfg?.windows, noticeMs: before.cfg?.noticeMs };
    const state = await rumble.saveConfig(i.guildId, { entryFee, minPlayers, maxPlayers, lobbyMs, noticeMs, windows, modifier, multWeights: weights, maxMultiplierPool }, i.lang);
    if (prev.windows !== windows && !state.activeRunId) await rumble.reschedule(i.guildId); // ventanas nuevas -> nueva hora aleatoria
    else if (prev.noticeMs !== noticeMs && state.nextSpawnAt) await State.updateOne({ guildId: i.guildId }, { noticeAt: new Date(state.nextSpawnAt.getTime() - noticeMs), noticeSent: false });
    await audit({ guildId: i.guildId, action: 'rumble_config', byId: i.user.id, details: { entryFee, minPlayers, maxPlayers, lobbyMs, noticeMs, windows, modifier, weights, maxMultiplierPool } });
    return show(i, { content: t('rmb.saved'), embeds: [await statusEmbed(i)] });
  },

  async prizes(i, args, client) {
    await i.deferReply(eph);
    const t = i.t;
    const nftSlots = [1, 2, 3].map((p) => ({ place: p, label: val(i, `nft${p}`) })).filter((s) => s.label && s.label !== '-');
    let crypto = null;
    const [amount, network, place, ...noteParts] = parts(val(i, 'crypto'));
    if (amount && amount !== '-') {
      const p = place ? Number(place) : 1;
      if (!Number.isInteger(p) || p < 1 || p > 3) throw new rumble.RumbleError('format', { hint: '0.05 | Ronin | 1 | nota' });
      crypto = { place: p, amount: amount.slice(0, 40), network: (network || '').slice(0, 30), note: noteParts.join(' | ').slice(0, 200) };
    }
    const state = await rumble.saveConfig(i.guildId, { nftSlots, crypto });
    // si hay un lobby abierto, sus premios se actualizan también (se ven en el embed)
    let live = '';
    if (state.activeRunId) {
      const run = await Run.findOneAndUpdate({ _id: state.activeRunId, status: 'lobby' }, { nftSlots, crypto }, { new: true });
      if (run) { await ui.refreshLobby(client, run.toObject ? run.toObject() : run, { force: true }); live = `\n${t('rmb.prizesLive')}`; }
    }
    await audit({ guildId: i.guildId, action: 'rumble_prizes', byId: i.user.id, details: { nftSlots, crypto } });
    return show(i, { content: `${t('rmb.saved')}${live}`, embeds: [await statusEmbed(i)] });
  },
};
const onModal = guarded('modal', async (i, args, client) => {
  const act = args[0];
  if (!Object.hasOwn(MODALS, act)) return i.reply({ content: i.t('rmb.errGeneric'), ...eph });
  return MODALS[act](i, args, client);
});

// ------------------------------------------------------------------ menú de reclamos (rmps:claim) -> modal de entrega (el de la Lootbox Especial)
const onSelect = guarded('select', async (i, args, client) => {
  const act = args[0];
  if (act === 'claim') {
    const v = i.values[0];
    if (!HEX24.test(v)) return i.reply({ content: i.t('slb.claim.none'), ...eph });
    return i.showModal(new ModalBuilder().setCustomId(`slpm:deliver:${v}`).setTitle(i.t('slp.mDeliver')).addComponents(input('tx', i.t('slp.fTx'), { max: 120 })));
  }
  if (act === 'chan' || act === 'role') {
    await i.deferUpdate(); // primero responder; luego comprobar permisos y guardar
    const t = i.t; const v = i.values[0];
    if (act === 'chan') {
      if (!(await canPost(client, v))) return show(i, await chanView(i, t('rmb.noPerms', { channel: `<#${v}>` })));
      await rumble.saveConfig(i.guildId, { channelId: v });
    } else await rumble.saveConfig(i.guildId, { pingRoleId: v });
    await audit({ guildId: i.guildId, action: 'rumble_config', byId: i.user.id, details: act === 'chan' ? { channelId: v } : { pingRoleId: v } });
    return show(i, await chanView(i, t('rmb.saved')));
  }
  return i.reply({ content: i.t('rmb.errGeneric'), ...eph });
});

// ------------------------------------------------------------------ jugadores: botón Unirme (público)
async function onJoin(i, args, client) {
  const t = i.t;
  try {
    await i.deferReply(eph); // primero responder, luego cobrar
    if (args[0] !== 'join' || !HEX24.test(args[1] || '')) return await i.editReply({ content: t('rmb.err.notFound') });
    const r = await rumble.join(args[1], i.user.id, { guildId: i.guildId });
    await i.editReply({ content: t('rmb.joined', { fee: r.fee > 0 ? t('rmb.paid', { price: fmt(r.fee), emoji: EMOJI }) : t('rmb.free'), n: r.run.playerCount, max: r.run.maxPlayers, pool: fmt(r.run.pool), emoji: EMOJI }) });
    ui.refreshLobby(client, r.run.toObject ? r.run.toObject() : r.run).catch(() => {});
  } catch (e) {
    const msg = errText(t, e);
    if (!msg) console.error('[rumble] unirse:', e);
    const content = msg || t('rmb.errGeneric');
    if (i.deferred || i.replied) await i.editReply({ content }).catch(() => {});
    else await i.reply({ content, ...eph }).catch(() => {});
  }
}

module.exports = {
  adminOnly: true,
  data: new SlashCommandBuilder()
    .setName('rumble-panel')
    .setDescription('(Admin) Publica el panel de gestión de Piggy Rumble Royale')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addChannelOption((o) => o.setName('canal').setDescription('Canal PRIVADO donde publicar el panel (por defecto, este)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),

  async execute(interaction, client) {
    const t = interaction.t;
    try {
      await interaction.deferReply(eph);
      if (!canManage(interaction.user.id)) return await interaction.editReply({ content: t('rmb.err.admin') });
      const chosen = interaction.options.getChannel('canal');
      const channel = await client.channels.fetch(chosen?.id || interaction.channelId).catch(() => null);
      if (!channel || !(await canPost(client, channel.id))) return await interaction.editReply({ content: t('rmb.noPerms', { channel: `<#${chosen?.id || interaction.channelId}>` }) });
      const L = langForGuild(interaction.guild);
      await rumble.saveConfig(interaction.guildId, {}, interaction.lang); // crea el estado: a partir de aquí corre el ciclo automático
      const embed = new EmbedBuilder().setColor(0xffa8c5).setTitle(tr(L, 'rmb.panelTitle')).setDescription(tr(L, 'rmb.panelDesc'));
      const b = (act, key, style) => new ButtonBuilder().setCustomId(`rmp:${act}`).setStyle(style).setLabel(tr(L, `rmb.${key}`));
      const rows = [
        new ActionRowBuilder().addComponents(b('cfg', 'bCfg', ButtonStyle.Primary), b('prizes', 'bPrizes', ButtonStyle.Primary), b('launch', 'bLaunch', ButtonStyle.Success), b('toggle', 'bToggle', ButtonStyle.Secondary), b('cancel', 'bCancel', ButtonStyle.Danger)),
        new ActionRowBuilder().addComponents(b('chan', 'bChan', ButtonStyle.Primary), b('status', 'bStatus', ButtonStyle.Secondary), b('claims', 'bClaims', ButtonStyle.Secondary)),
      ];
      const msg = await channel.send({ embeds: [embed], components: rows });
      await msg.pin().catch(() => {});
      await audit({ guildId: interaction.guildId, action: 'rumble_panel', byId: interaction.user.id, details: { channelId: channel.id, messageId: msg.id } });
      const warn = rumble.effective(await rumble.getState(interaction.guildId)).channelId ? '' : `\n${t('rmb.warnChannel')}`;
      return await interaction.editReply({ content: t('rmb.posted', { channel: `<#${channel.id}>` }) + warn });
    } catch (e) {
      console.error('[rumble] /rumble-panel:', e);
      const content = t('rmb.errGeneric');
      if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(() => {});
      else await interaction.reply({ content, ...eph }).catch(() => {});
    }
  },

  components: [
    { kind: 'button', prefix: 'rmb', execute: (i, args, c) => onJoin(i, args, c) }, // público: Unirme
    { kind: 'button', prefix: 'rmp', adminOnly: true, execute: (i, args, c) => onButton(i, args, c) },
    { kind: 'modal', prefix: 'rmpm', adminOnly: true, execute: (i, args, c) => onModal(i, args, c) },
    { kind: 'select', prefix: 'rmps', adminOnly: true, execute: (i, args, c) => onSelect(i, args, c) },
  ],
};
