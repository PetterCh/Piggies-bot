// Lootbox Especial en la mini app (pestaña "Lootbox"). Misma sesión que /arcade y /survivor.
//   GET  /api/lootbox                 cajas abiertas + última sorteada (con pozo Base + Entradas = Total, mis tickets y, si ya se sorteó, el registro del sorteo)
//   POST /api/lootbox/:id/enter       { qty }  compra tickets (misma lógica atómica que el botón de Discord)
//   GET  /slb/img/:id                 banner subido como adjunto (guardado en MongoDB)
// La gestión (crear/editar/abrir/cerrar/cancelar) es SOLO por comandos de Discord de /lootbox-especial.
const express = require('express');
const auth = require('../web/arcade/auth');
const config = require('../config');
const SpecialLootbox = require('../models/SpecialLootbox');
const Entry = require('../models/SpecialLootboxEntry');
const slb = require('../services/specialLootbox');
const whales = require('../web/whales');

const router = express.Router();
const HEX24 = /^[a-f\d]{24}$/i;

router.get('/slb/img/:id', async (req, res) => {
  if (!HEX24.test(req.params.id)) return res.status(404).type('text').send('Not found');
  const box = await SpecialLootbox.findById(req.params.id).select('+imageData imageType').catch(() => null);
  if (!box?.imageData || !box.imageType) return res.status(404).type('text').send('Not found');
  res.set({ 'Content-Type': box.imageType, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'cross-origin' });
  return res.send(box.imageData);
});

const guard = [
  (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
  auth.requireSession,
  auth.rateLimit({ windowMs: 10_000, max: 30, key: (req) => req.arcade.id }),
];
const guildOf = (req) => req.arcade.guildId || config.guildId || null;

router.get('/api/lootbox', guard, async (req, res) => {
  try {
    const guildId = guildOf(req);
    const f = guildId ? { guildId } : {};
    const [open, drawn] = await Promise.all([
      SpecialLootbox.find({ ...f, status: 'open' }).select('-imageData').sort({ endsAt: 1 }).limit(5).lean(),
      SpecialLootbox.find({ ...f, status: 'drawn', closedAt: { $gt: new Date(Date.now() - 7 * 24 * 3600_000) } }).select('-imageData').sort({ closedAt: -1 }).limit(1).lean(),
    ]);
    const boxes = [...open, ...drawn];
    const mine = new Map((await Entry.find({ lootboxId: { $in: boxes.map((b) => b._id) }, userId: req.arcade.id }).select('lootboxId tickets').lean()).map((e) => [String(e.lootboxId), e.tickets]));
    const names = await whales.lookup(guildId, [...new Set(boxes.flatMap((b) => (b.winners || []).map((w) => w.userId)))]).catch(() => ({}));
    res.json({
      ok: true, now: Date.now(), me: req.arcade.id,
      boxes: boxes.map((b) => {
        const v = slb.publicView(b, { mine: mine.get(String(b._id)) || 0 });
        v.image = b.imageType ? `/slb/img/${b._id}?v=${b.imageRev || 0}` : b.imageUrl || null; // ruta relativa: mismo origen
        v.winners = v.winners.map(({ userId, ...w }) => ({ ...w, name: names[userId]?.name || 'Piggy', avatar: names[userId]?.avatar || '', me: userId === req.arcade.id }));
        return v;
      }),
    });
  } catch (e) {
    console.error('[slb] api:', e.message);
    res.status(500).json({ error: 'server' });
  }
});

const post = [...guard, auth.csrf, express.json({ limit: '1kb' }), auth.rateLimit({ windowMs: 60_000, max: 12, key: (req) => `slb:${req.arcade.id}` })];
router.post('/api/lootbox/:id/enter', post, async (req, res) => {
  if (!HEX24.test(req.params.id)) return res.status(404).json({ error: 'notFound' });
  try {
    const qty = Number(req.body?.qty ?? 1);
    const r = await slb.enter(req.params.id, req.arcade.id, qty, { guildId: guildOf(req) });
    // El mensaje de Discord se actualiza en el siguiente ciclo del scheduler (el pozo ya es el real).
    return res.json({ ok: true, qty: r.qty, cost: r.cost, mine: r.entry.tickets, basePool: r.box.basePool, entriesPool: r.box.entriesPool, totalPool: slb.totalPool(r.box) });
  } catch (e) {
    if (e instanceof slb.SlbError) return res.status(400).json({ error: e.code, ...e.vars });
    console.error('[slb] enter:', e);
    return res.status(500).json({ error: 'server' });
  }
});

module.exports = router;
