const config = require('../config');
const { tick } = require('../services/specialLootboxDiscord');

/** Scheduler ligero (cada 60 s): cierra y sortea lo vencido, paga, anuncia, reembolsa cancelaciones y envía los avisos de 1 h / 30 min.
 *  Todo el estado (endsAt, notified1h/notified30m, payoutDone...) está en MongoDB: un reinicio en Railway no pierde ni duplica nada. */
function start(client) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try { await tick(client); } catch (e) { console.error('[slb] ciclo:', e); } finally { busy = false; }
  };
  setTimeout(run, 10_000); // recuperación rápida tras arrancar
  setInterval(run, config.specialLootbox.checkIntervalMs).unref?.();
  console.log('[tasks] Lootbox Especial: scheduler activo');
}

module.exports = { start };
