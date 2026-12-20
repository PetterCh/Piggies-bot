// Rutas de Piggy Survivor (independientes del resto del bot). Usa la MISMA autenticación firmada del Arcade (web/arcade/auth.js):
//   GET  /survivor/enter?t=<token firmado>   canjea el enlace de /survivor (o de /arcade) por la cookie de sesión y redirige a /survivor/
//   *    /api/survivor/...                   API (requiere la cookie; las POST exigen la cabecera X-Arcade: 1)
const express = require('express');
const auth = require('../web/arcade/auth');
const svc = require('../web/survivor/service');

const router = express.Router();

const page = (res, status, es, en) => res.status(status).type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Piggy Survivor</title><body style="font-family:system-ui;background:#1b1626;color:#f3e9ff;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:16px"><p>🐷 ${es}<br><small>${en}</small></p></body>`);

/** ?p=<id del Piggie> (solo dígitos) para jugar con el sprite de ese Piggie. */
const piggieQuery = (req) => (/^\d{1,6}$/.test(String(req.query.p || '')) ? `&p=${req.query.p}` : '');

const enterLimit = auth.rateLimit({ windowMs: 60_000, max: 20, key: (req) => req.ip });
router.get('/survivor/enter', enterLimit, (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const link = auth.verify(req.query.t, 'link');
  if (!link) return page(res, 400, 'Enlace inválido o caducado. Usa <b>/survivor</b> otra vez en Discord.', 'Invalid or expired link. Use <b>/survivor</b> again on Discord.');
  const existing = auth.sessionFrom(req);
  if (!auth.markUsed(link.j, link.exp)) {
    if (existing && existing.u === link.u) return res.redirect(302, `/app/?tab=survivor${piggieQuery(req)}`);
    return page(res, 400, 'Este enlace ya se usó. Pide uno nuevo con <b>/survivor</b>.', 'This link was already used. Get a new one with <b>/survivor</b>.');
  }
  res.setHeader('Set-Cookie', auth.sessionCookie(auth.createSessionToken(link), req));
  return res.redirect(302, `/app/?tab=survivor${piggieQuery(req)}`);
});

const api = express.Router();
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(auth.requireSession);
api.use(auth.rateLimit({ windowMs: 10_000, max: 40, key: (req) => req.arcade.id }));
api.use(auth.csrf);
api.use(express.json({ limit: '2kb' }));

const wrap = (fn) => async (req, res) => {
  try {
    res.json({ ok: true, ...(await fn(req)) });
  } catch (err) {
    if (err instanceof svc.SurvivorError) return res.status(err.status).json({ error: err.code, ...(err.extra || {}) });
    console.error('[survivor]', err);
    res.status(500).json({ error: 'server' });
  }
};
const startLimit = auth.rateLimit({ windowMs: 60_000, max: 8, key: (req) => req.arcade.id });

api.get('/me', wrap((req) => svc.me(req.arcade)));
api.post('/start', startLimit, wrap((req) => svc.start(req.arcade)));
api.post('/finish', wrap((req) => svc.finish(req.arcade, req.body && typeof req.body === 'object' ? req.body.result : null)));

router.use('/api/survivor', api);

module.exports = router;
