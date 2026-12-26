// Espejo de SOLO LECTURA del ranking "Liga de Ballenas del Chiquero" para la mini app web.
// No calcula nada propio: usa services/leaderboard.js (computeTop / myRank), la misma fuente y las mismas exclusiones que el panel de Discord.
// Necesita el cliente de Discord (setClient desde events/ready.js) para saber quién sigue en el servidor y mostrar nombres/avatares.
const config = require('../config');
const lb = require('../services/leaderboard');
const { getGuildConfig } = require('../utils/guildConfig');

let client = null;
const setClient = (c) => { client = c; };

const TOP = 100; // profundidad máxima que se puede paginar
const TTL = 60_000;
const cache = new Map(); // guildId -> { at, rows, pending }

const cleanAvatar = (u) => (typeof u === 'string' && /^https:\/\/cdn\.discordapp\.com\/[\w\-/.?=&]{1,200}$/.test(u) ? u : '');

function guildFor(guildId) {
  if (!client) return null;
  return client.guilds.cache.get(guildId || '') || client.guilds.cache.get(config.guildId || '') || client.guilds.cache.first() || null;
}

async function load(guild) {
  const cfg = await getGuildConfig(guild.id);
  const top = await lb.computeTop(guild, cfg, TOP);
  const rows = top.map((p, i) => {
    const m = guild.members.cache.get(p.id);
    return {
      rank: i + 1, id: p.id, coinks: p.coinks, exp: p.exp || 0,
      name: String(m?.displayName || m?.user?.username || 'Piggy').slice(0, 40),
      avatar: cleanAvatar(m?.displayAvatarURL?.({ extension: 'png', size: 64 })),
    };
  });
  return { cfg, rows };
}

async function board(guild) {
  const hit = cache.get(guild.id);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  if (hit?.pending) return hit.pending;
  const pending = load(guild).then((data) => { cache.set(guild.id, { at: Date.now(), data }); return data; }).catch((e) => { cache.delete(guild.id); throw e; });
  cache.set(guild.id, { at: hit?.at || 0, data: hit?.data, pending });
  return pending;
}

/** Página del ranking + posición del jugador que consulta. */
async function page({ guildId, userId, page = 1, size = 10 }) {
  const guild = guildFor(guildId);
  if (!guild) return { unavailable: true };
  size = Math.min(25, Math.max(1, Number(size) || 10));
  const { cfg, rows } = await board(guild);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  page = Math.min(pages, Math.max(1, Number(page) || 1));
  const mine = rows.find((r) => r.id === userId);
  let me = null;
  if (mine) me = { rank: mine.rank, coinks: mine.coinks, approx: false };
  else {
    const r = await lb.myRank(guild, cfg, userId).catch(() => null);
    if (r && r.rank) me = { rank: r.rank, coinks: r.coinks, approx: !!r.approx };
  }
  return {
    season: lb.seasonKey(), page, pages, size, total: rows.length,
    rows: rows.slice((page - 1) * size, page * size).map((r) => ({ rank: r.rank, name: r.name, avatar: r.avatar, coinks: r.coinks, exp: r.exp, me: r.id === userId })),
    me,
  };
}

/** Nombre y avatar (CDN de Discord) de varios miembros: caché del servidor y, si faltan, una sola petición. Para pantallas que muestran ganadores. */
async function lookup(guildId, ids) {
  const out = {};
  const guild = guildFor(guildId);
  if (!guild || !ids.length) return out;
  const missing = ids.filter((id) => !guild.members.cache.has(id));
  if (missing.length) await guild.members.fetch({ user: missing }).catch(() => null);
  for (const id of ids) {
    const m = guild.members.cache.get(id);
    out[id] = { name: String(m?.displayName || m?.user?.username || 'Piggy').slice(0, 40), avatar: cleanAvatar(m?.displayAvatarURL?.({ extension: 'png', size: 64 })) };
  }
  return out;
}

module.exports = { setClient, page, lookup, TOP };
