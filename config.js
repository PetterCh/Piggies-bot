// Configuración central. Todo lo "ajustable" vive aquí para no tocar la lógica.
require('dotenv').config();

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
const adminRoleIds = list(process.env.ADMIN_ROLE_IDS || process.env.ECONOMY_ADMIN_ROLE_IDS);

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID || null,
  mongoUri: process.env.MONGODB_URI,

  // Roles (además de Administrator) que pueden usar TODOS los comandos de administración del bot.
  adminRoleIds,
  economyAdminRoleIds: adminRoleIds, // alias por compatibilidad con la versión anterior

  // Canal donde el bot avisa a los admins (pedidos de tienda, NFTs ganados...). Opcional.
  logChannelId: process.env.ADMIN_LOG_CHANNEL_ID || null,

  // Idioma por defecto si no se puede detectar (el usuario siempre puede forzarlo con /idioma).
  defaultLang: process.env.DEFAULT_LANG === 'es' ? 'es' : 'en', // inglés salvo que pongas DEFAULT_LANG=es

  currency: { name: 'Coinks', emoji: '🪙' },

  chains: {
    EVM: { rpcUrl: process.env.RPC_EVM_URL || 'https://eth.llamarpc.com' },
    RONIN: { rpcUrl: process.env.RPC_RONIN_URL || 'https://api.roninchain.com/rpc' },
  },

  wallets: { maxPerUser: Number(process.env.MAX_WALLETS_PER_USER) || 5 },

  nft: {
    cron: process.env.NFT_SYNC_CRON || '0 3 * * *',
    timezone: process.env.CRON_TIMEZONE || 'UTC',
    maxTokensPerWallet: 300, // con metadatos (reglas por rasgo)
    maxIdsPerWallet: 3000, // solo IDs (roles por Token ID), sin metadatos
    concurrency: Number(process.env.NFT_RPC_CONCURRENCY) || 3, // lecturas RPC simultáneas; bájalo si tu proveedor limita (400/429)
    walletConcurrency: 3,
    metadataTimeoutMs: 8000,
    ipfsGateway: 'https://ipfs.io/ipfs/',
    // Índice interno de Token IDs (roles 1/1): el bot lo llena solo, en segundo plano y muy despacio (ver services/tokenOwners.js).
    tokenOwners: {
      auto: process.env.TOKEN_OWNERS_AUTO !== 'off', // TOKEN_OWNERS_AUTO=off lo desactiva (solo import/actualizar manual)
      cron: process.env.TOKEN_OWNERS_CRON || '30 2 * * *', // refresco diario, antes de la sincronización de las 03:00
      delayMs: Number(process.env.TOKEN_OWNERS_DELAY_MS) || 400, // pausa entre lecturas
    },
  },

  // Leaderboard mensual. Zona horaria del cierre de mes: LEADERBOARD_TIMEZONE (o CRON_TIMEZONE, o UTC).
  leaderboard: {
    timezone: process.env.LEADERBOARD_TIMEZONE || process.env.CRON_TIMEZONE || 'UTC',
    seasonCron: process.env.LEADERBOARD_SEASON_CRON || '5 0 1 * *', // día 1 de cada mes, 00:05
    refreshMinutes: Number(process.env.LEADERBOARD_REFRESH_MIN) || 10, // refresco automático del panel
    size: 10,
    liveRoles: process.env.LEADERBOARD_LIVE_ROLES !== 'off', // true = los roles por puesto se actualizan al refrescar el panel; 'off' = solo al cerrar la temporada
    // IDs de Discord que NUNCA salen en la tabla (separados por comas). Se suman a los que añadas con /leaderboard-admin excluir.
    blacklistIds: (process.env.LEADERBOARD_BLACKLIST_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  },

  colorGame: { defaultEntry: 100, minEntry: 1, maxEntry: 100000, lobbySeconds: 30, minPlayers: 2, roundDelayMs: 3000 },

  expeditions: { checkIntervalMs: 30_000 },

  // Lootbox Especial (solo admin): sorteo con bolsa de Coinks, pozo acumulativo y premios NFT/cripto manuales. Ver services/specialLootbox.js.
  specialLootbox: {
    // Si defines SPECIAL_LOOTBOX_ADMIN_IDS (IDs de Discord separados por comas), SOLO esos usuarios pueden gestionarla.
    // Si queda vacío, la gestionan los admins del bot (permiso Gestionar servidor / roles de /set-admin-role).
    adminIds: list(process.env.SPECIAL_LOOTBOX_ADMIN_IDS),
    defaultBasePool: Number(process.env.SLB_DEFAULT_BASE_POOL) || 500_000,
    defaultCurve: process.env.SLB_DEFAULT_CURVE || '40,25,15,12,8', // % del pozo para el 1.º…5.º puesto (debe sumar 100)
    defaultDuration: process.env.SLB_DEFAULT_DURATION || '24h', // duración propuesta en el formulario de Crear (2h, 1d, 1h30m…)
    defaultFee: Number(process.env.SLB_DEFAULT_FEE) || 0, // precio por ticket propuesto (0 = gratis)
    defaultMaxTickets: Number(process.env.SLB_DEFAULT_MAX_TICKETS) || 1,
    maxTemplates: 20, // plantillas por servidor
    maxBasePool: 1_000_000_000,
    maxFee: 1_000_000,
    maxTicketsPerUser: Number(process.env.SLB_MAX_TICKETS) || 100, // tope duro de tickets por usuario
    checkIntervalMs: 60_000, // scheduler: cierres, sorteos y avisos
    minDurationMs: 5 * 60_000,
    maxDurationMs: 60 * 24 * 3600_000,
    noticeChannelId: process.env.SLB_NOTICE_CHANNEL_ID || null, // canal de avisos por defecto (si no se indica al crear)
    defaultImageUrl: process.env.SLB_DEFAULT_IMAGE_URL || null, // imagen de respaldo (si falta, se usa /app/lootbox-default.png con PUBLIC_URL)
    maxImageBytes: 3 * 1024 * 1024,
  },

  // Piggy Rumble Royale: batalla campal de cerditos con entrada en Coinks y ciclo automático en 2 ventanas diarias. Ver services/rumble.js.
  // Todo lo configurable desde el panel (/rumble-panel) se guarda en MongoDB y manda sobre estos valores por defecto.
  rumble: {
    channelId: process.env.RUMBLE_CHANNEL_ID || null, // canal público (lobby, eliminaciones, ganador)
    pingRoleId: process.env.RUMBLE_PING_ROLE_ID || null, // rol a mencionar en avisos y apertura (opcional)
    windows: process.env.RUMBLE_WINDOWS || '14:00-17:00,20:00-23:00', // HH:MM-HH:MM separadas por comas: se sortea una hora aleatoria en cada una
    utcOffsetMin: Number(process.env.RUMBLE_UTC_OFFSET_MIN ?? -300), // zona horaria de las ventanas, en minutos respecto a UTC (Ecuador = -300)
    entryFee: Number(process.env.RUMBLE_ENTRY_FEE ?? 500),
    minPlayers: Number(process.env.RUMBLE_MIN_PLAYERS) || 4,
    maxPlayers: Number(process.env.RUMBLE_MAX_PLAYERS) || 50,
    lobbyMinutes: Number(process.env.RUMBLE_LOBBY_MINUTES) || 10,
    noticeMinutes: Number(process.env.RUMBLE_NOTICE_MINUTES) || 20, // aviso previo a la apertura del lobby
    modifier: process.env.RUMBLE_MODIFIER || 'rotate', // 'rotate' (rota sin repetir), 'none' o el id de un modificador fijo
    // Multiplicador del pozo (1x-10x): "valor:peso,valor:peso". El valor esperado se muestra en el panel para controlar la inflación.
    multWeights: process.env.RUMBLE_MULT_WEIGHTS || '1:55,2:25,3:10,4:5,5:3,7:1.5,10:0.5',
    maxMultiplierPool: Number(process.env.RUMBLE_MAX_PAYOUT) || 0, // tope del premio total (pozo x multiplicador); 0 = sin tope
    // Equipo y boosts: aportan como mucho +maxBonus sobre la fuerza base (1.0), así cualquiera sin ítems sigue pudiendo ganar.
    maxBonus: Number(process.env.RUMBLE_MAX_BONUS) || 0.45,
    gearCap: 0.30, // tope del bonus de equipo (suma de bonus de arma/armadura/casco)
    roundDelayMs: Number(process.env.RUMBLE_ROUND_DELAY_MS) || 7000, // pausa entre bloques de eliminaciones (rate limits de Discord)
    maxRounds: 8,
    checkIntervalMs: 30_000,
    minLobbyMs: 2 * 60_000,
    maxLobbyMs: 6 * 3600_000,
    maxFee: 1_000_000,
  },

  // ephemeral=true: el resultado de abrir una caja desde el panel lo ve solo quien la abre. LOOTBOX_PUBLIC=on lo hace público en el canal.
  lootbox: { openDelayMs: 2500, ephemeral: process.env.LOOTBOX_PUBLIC !== 'on' },

  // Eventos globales sorpresa: tras terminar uno, el siguiente aparece pasadas entre minGapHours y maxGapHours.
  events: { checkIntervalMs: 60_000, minGapHours: 8, maxGapHours: 72 },

  // Log de compras: una compra de esta cantidad o más (o un NFT, o un objeto épico/legendario) sale destacada.
  purchases: { highlightMinCoins: Number(process.env.PURCHASE_HIGHLIGHT_MIN) || 5000 },

  // Tienda de expedición rotativa
  // Dos frecuencias INDEPENDIENTES: común/poco común/raro rotan cada `rotationHours` (12 h) y épico/legendario cada `slowRotationHours` (24 h).
  expShop: {
    rotationHours: Number(process.env.EXPSHOP_ROTATION_HOURS) || 12,
    slowRotationHours: Number(process.env.EXPSHOP_SLOW_ROTATION_HOURS) || 24,
    checkIntervalMs: 60_000,
  },
};
