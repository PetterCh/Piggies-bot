// Mini app unificada (/app): pestañas Arcade · Piggy Survivor · Piggy Whales.
//   GET /app/enter?t=<token>[&tab=][&p=]   canjea el enlace (igual que /arcade/enter y /survivor/enter) y abre /app/
//   GET /api/app/me                        quién eres + qué pestañas están activas
//   GET /api/whales?page=&size=            ranking mensual de Ballenas (solo lectura, mismo origen de datos que Discord)
// Las rutas antiguas /arcade/enter y /survivor/enter siguen funcionando y redirigen aquí.
const express = require('express');
const auth = require('../web/arcade/auth');
const whales = require('../web/whales');

const router = express.Router();
const on = (name) => !['off', 'false', '0', 'no'].includes(String(process.env[name] || 'on').toLowerCase());

const TABS = new Set(['arcade', 'survivor', 'whales', 'lootbox']);
/** URL de destino dentro de la mini app. */
function appUrl(tab, p) {
  const q = [];
  if (TABS.has(tab)) q.push(`tab=${tab}`);
  if (/^\d{1,6}$/.test(String(p || ''))) q.push(`p=${p}`);
  return `/app/${q.length ? `?${q.join('&')}` : ''}`;
}

const page = (res, status, es, en) => res.status(status).type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Piggy App</title><body style="font-family:system-ui;background:#1b1626;color:#f3e9ff;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:16px"><p>🐷 ${es}<br><small>${en}</small></p></body>`);

/** Canjea el enlace de 1 hora (un solo uso) y deja la cookie de sesión. Misma lógica que las rutas antiguas. */
function enter(defaultTab, cmd) {
  return (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const dest = appUrl(req.query.tab || defaultTab, req.query.p);
    const link = auth.verify(req.query.t, 'link');
    if (!link) return page(res, 400, `Enlace inválido o caducado. Usa <b>/${cmd}</b> otra vez en Discord.`, `Invalid or expired link. Use <b>/${cmd}</b> again on Discord.`);
    const existing = auth.sessionFrom(req);
    if (!auth.markUsed(link.j, link.exp)) {
      if (existing && existing.u === link.u) return res.redirect(302, dest);
      return page(res, 400, `Este enlace ya se usó. Pide uno nuevo con <b>/${cmd}</b>.`, `This link was already used. Get a new one with <b>/${cmd}</b>.`);
    }
    res.setHeader('Set-Cookie', auth.sessionCookie(auth.createSessionToken(link), req));
    return res.redirect(302, dest);
  };
}
const enterLimit = auth.rateLimit({ windowMs: 60_000, max: 20, key: (req) => req.ip });
router.get('/app/enter', enterLimit, enter('arcade', 'arcade'));

const guard = [
  (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
  auth.requireSession,
  auth.rateLimit({ windowMs: 10_000, max: 30, key: (req) => req.arcade.id }),
];

router.get('/api/app/me', guard, (req, res) => res.json({
  ok: true, name: req.arcade.name, avatar: req.arcade.avatar,
  tabs: { arcade: on('ARCADE_ENABLED'), survivor: on('SURVIVOR_ENABLED'), whales: true, lootbox: true },
}));
router.get('/api/whales', guard, async (req, res) => {
  try {
    const out = await whales.page({ guildId: req.arcade.guildId, userId: req.arcade.id, page: req.query.page, size: req.query.size });
    if (out.unavailable) return res.status(503).json({ error: 'unavailable' });
    return res.json({ ok: true, ...out });
  } catch (e) {
    console.error('[whales]', e.message);
    return res.status(500).json({ error: 'server' });
  }
});

module.exports = router;
module.exports.appUrl = appUrl;
module.exports.enter = enter;
