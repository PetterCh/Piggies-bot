const config = require('../config');
const { tick } = require('../services/rumbleDiscord');

/** Scheduler de Piggy Rumble (cada 30 s): avisos previos, apertura de lobbies en la hora aleatoria de cada ventana, inicio de partidas y recuperación tras reinicios.
 *  Todo el estado (nextSpawnAt, activeRunId, paused, plan/cursor de la partida) está en MongoDB: un reinicio en Railway ni pierde ni duplica partidas. */
function start(client) {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try { await tick(client); } catch (e) { console.error('[rumble] ciclo:', e); } finally { busy = false; }
  };
  setTimeout(run, 15_000); // recuperación rápida tras arrancar
  setInterval(run, config.rumble.checkIntervalMs).unref?.();
  console.log('[tasks] Piggy Rumble: scheduler activo');
}

module.exports = { start };
