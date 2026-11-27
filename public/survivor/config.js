// Piggy Survivor — datos de balance. Archivo UNIVERSAL: lo usan el navegador (juego) y el servidor (validación anti-trampas + recompensas).
// Todo el balance vive aquí: cambia números y vuelve a probar con `npm run survivor:sim`.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.SurvivorConfig = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const VIEW = { w: 960, h: 540 }; // resolución lógica del canvas

  // ---------------- RITMO (v7.20): un solo sitio para acelerar o frenar toda la partida ----------------
  //   player = velocidad del Piggy · cd = multiplicador de recarga de armas (menor = dispara más rápido) · orbit = giro de herraduras/jamones
  //   enemy = velocidad de los enemigos · spawn = frecuencia de aparición · pull = velocidad con la que las gemas vuelan al Piggy
  const PACE = { player: 1.15, cd: 0.88, orbit: 1.12, enemy: 1.10, spawn: 1.12, pull: 1.25, magnet: 1.2 };

  // Tamaños en pantalla (px). Los PNG se dibujan a estos tamaños; diseña tus sprites a 100x100 y se escalan solos.
  //   draw = lado del sprite dibujado · r = radio de golpe (más pequeño que el dibujo: el juego perdona los roces)
  const PLAYER = { draw: 80, r: 20, hp: 100, speed: Math.round(170 * PACE.player), iframes: 0.6, magnet: Math.round(90 * PACE.magnet), regen: 0 };
  const ORBIT = { drawInner: 40, drawOuter: 44, rInner: 95, rOuter: 150 }; // radio > mitad del Piggy (40) + mitad del ítem (22): no se solapan
  const PROJ = { draw: 22, r: 9 };
  const GEM = { draw: 20, r: 8 };

  const ENEMIES = {
    rat:    { name: 'Rata',      hp: 5,   speed: 82,  dmg: 7,  draw: 58,  r: 17, xp: 1 },
    bat:    { name: 'Murciélago', hp: 4,  speed: 128, dmg: 6,  draw: 52,  r: 15, xp: 1, wobble: true },
    boar:   { name: 'Jabalí',    hp: 26,  speed: 62,  dmg: 12, draw: 84,  r: 27, xp: 4 },
    wizard: { name: 'Brujo',     hp: 14,  speed: 56,  dmg: 8,  draw: 70,  r: 21, xp: 3, ranged: { cd: 2.4, speed: 170, dmg: 8, keep: 280 } },
    brute:  { name: 'Verraco Élite', hp: 150, speed: 64, dmg: 18, draw: 110, r: 36, xp: 20 },
  };

  // Oleadas (5) + etapa del jefe. rate = enemigos por segundo (rampa lineal r0 -> r1). bursts = anillos de enemigos alrededor del jugador.
  const WAVES_RAW = [
    { id: 1, name: 'Claro del Bosque',     dur: 60, r0: 1.7, r1: 3.0, mix: [['rat', 1]], hp: 1.0, dmg: 1.0, spd: 1.0, bg: '#2c5a3a' },
    { id: 2, name: 'Cueva de Murciélagos', dur: 65, r0: 2.6, r1: 4.4, mix: [['rat', 45], ['bat', 55]], hp: 1.35, dmg: 1.12, spd: 1.0, bg: '#3a3358' },
    { id: 3, name: 'Pantano del Jabalí',   dur: 70, r0: 3.0, r1: 4.8, mix: [['rat', 30], ['bat', 20], ['boar', 50]], hp: 1.8, dmg: 1.25, spd: 1.02, bg: '#2f4a3f', bursts: [{ at: 22, n: 14, type: 'bat' }, { at: 48, n: 14, type: 'bat' }] },
    { id: 4, name: 'Torre del Brujo',      dur: 75, r0: 3.4, r1: 5.2, mix: [['rat', 25], ['boar', 30], ['wizard', 30], ['bat', 15]], hp: 2.35, dmg: 1.4, spd: 1.04, elites: [{ at: 25, type: 'brute' }, { at: 55, type: 'brute' }], bursts: [{ at: 40, n: 16, type: 'rat' }], bg: '#4a3a2c' },
    { id: 5, name: 'Noche Roja',           dur: 80, r0: 4.0, r1: 6.2, mix: [['rat', 25], ['bat', 20], ['boar', 25], ['wizard', 30]], hp: 3.0, dmg: 1.6, spd: 1.08, elites: [{ at: 20, type: 'brute' }, { at: 45, type: 'brute' }, { at: 68, type: 'brute' }], bursts: [{ at: 15, n: 18, type: 'bat' }, { at: 35, n: 18, type: 'rat' }, { at: 58, n: 20, type: 'bat' }], bg: '#4a2830' },
  ];
  const BOSS_STAGE = { name: 'Guarida del Gran Verraco', rate: 1.6 * PACE.spawn, mix: [['rat', 60], ['bat', 40]], hp: 3.0, dmg: 1.6, spd: 1.08, bg: '#3a1820' };
  // La frecuencia de aparición se escala aquí (PACE.spawn) y spawnBudget() la hereda: la validación anti-trampas sigue cuadrando.
  const WAVES = WAVES_RAW.map((w) => ({ ...w, r0: w.r0 * PACE.spawn, r1: w.r1 * PACE.spawn }));
  const BOSS = { name: 'Gran Verraco', hp: 3400, draw: 240, r: 82, speed: 52, contact: 22, xp: 0, summon: { every: 7, n: 5, type: 'rat' } };

  const MAX_ALIVE = 230; // tope de enemigos vivos en pantalla (rendimiento): lo que sobra se pospone, no se acumula
  const WAVE_HEAL = 22; // curación al superar una oleada

  // XP necesaria para pasar del nivel n al n+1
  const xpNeed = (n) => Math.round(7 + 6 * n + 0.55 * n * n);

  // ---------------- Armas y mejoras (5 niveles cada una) ----------------
  const WEAPONS = {
    acorn:     { icon: '🌰', kind: 'proj',  dmg: [6, 6, 7, 8, 10],   cd: [0.62, 0.56, 0.52, 0.46, 0.38], n: [1, 2, 2, 3, 4], pierce: [0, 1, 1, 2, 3], speed: 440, life: 1.3 },
    horseshoe: { icon: '🧲', kind: 'orbit', dmg: [5, 5, 7, 7, 9],   n: [1, 2, 2, 3, 3], rps: [2.5, 2.7, 3.0, 3.2, 3.5], hit: 0.45 },
    ham:       { icon: '🍖', kind: 'orbit', dmg: [6, 6, 8, 9, 11],  n: [1, 2, 2, 3, 4], rps: [-1.9, -2.0, -2.2, -2.4, -2.6], hit: 0.5 },
    snort:     { icon: '💨', kind: 'pulse', dmg: [8, 10, 12, 15, 20], cd: [3.4, 3.0, 2.7, 2.4, 2.0], radius: [115, 130, 145, 165, 190], knock: 70 },
  };
  const PASSIVES = {
    speed:  { icon: '👟', per: 0.08 },  // +8 % velocidad
    might:  { icon: '💪', per: 0.13 },  // +13 % daño
    haste:  { icon: '⚡', per: 0.08 },  // -8 % recarga
    magnet: { icon: '🧿', per: 0.35 },  // +35 % radio del imán
    vigor:  { icon: '❤️', per: 25 },    // +25 vida máx. (y cura 25)
    regen:  { icon: '🌿', per: 0.55 },  // +0.55 vida/s
  };
  const MAX_LEVEL = 5;

  // ---------------- Jefe: umbrales de fase y patrones (ver engine.js) ----------------
  const BOSS_PHASES = [0.66, 0.33]; // fase 2 por debajo de 66 % de vida, fase 3 por debajo de 33 %

  // ---------------- Zona segura que se cierra (estilo Battle Royale) ----------------
  // Círculo centrado en el punto de salida. Su radio baja de forma lineal durante cada oleada hasta el valor de `ends[oleada-1]`.
  // Fuera de ella el Piggy recibe un tick de daño cada `tick` segundos (dps[etapa] * tick). No da invulnerabilidad ni lo mata de golpe.
  const ZONE = { r0: 1050, ends: [880, 760, 650, 560, 490], boss: 450, dps: [6, 8, 10, 12, 14, 16], tick: 0.5, warn: 140 };
  function zoneRadius(wave, waveT) {
    if (wave > WAVES.length) { const e = ZONE.ends[ZONE.ends.length - 1]; return e + (ZONE.boss - e) * Math.min(1, Math.max(0, waveT / 10)); } // el último tramo hasta la arena del jefe tarda 10 s
    const from = wave === 1 ? ZONE.r0 : ZONE.ends[wave - 2], to = ZONE.ends[wave - 1];
    return from + (to - from) * Math.min(1, Math.max(0, waveT / WAVES[wave - 1].dur));
  }
  const zoneDps = (wave) => ZONE.dps[Math.min(wave, ZONE.dps.length) - 1];

  // ---------------- Eventos aleatorios (uno a la vez; avisados en pantalla) ----------------
  // good = beneficio · dur = segundos · el resto son parámetros de cada evento (ver engine.js). Nunca se encadenan dos castigos seguidos,
  // no se lanzan castigos con poca vida y en la etapa del jefe solo salen beneficios.
  const EVENTS = {
    first: [25, 35],   // el primer evento llega entre estos segundos
    gap: [18, 30],     // pausa entre el final de un evento y el siguiente
    minCycle: 22,      // ciclo mínimo (duración + pausa): lo usa la validación para acotar las emboscadas
    badMinHp: 0.4,     // por debajo de este % de vida no se lanzan castigos
    types: {
      frenzy: { good: true,  dur: 10, icon: '⚡', speed: 1.3, cd: 0.72 },
      magnet: { good: true,  dur: 9,  icon: '🧲', magnet: 5 },
      heal:   { good: true,  dur: 7,  icon: '💚', hps: 5 },
      shield: { good: true,  dur: 12, icon: '🛡️', hp: 35 },
      xp2:    { good: true,  dur: 12, icon: '✨', xp: 2 },
      ambush: { good: false, dur: 4,  icon: '🐗', delay: 1.5, nBase: 12, nPerWave: 2, nMax: 22, ring: 500, gap: 0.2 },
      heavy:  { good: false, dur: 8,  icon: '🪨', speed: 0.78 },
      fog:    { good: false, dur: 9,  icon: '🌫️', vis: 270 },
      rage:   { good: false, dur: 8,  icon: '😡', enemy: 1.25 },
    },
  };

  // ---------------- Recompensas (Coinks) — calculadas en el SERVIDOR ----------------
  // ===== ECONOMÍA DE PIGGY SURVIVOR (único sitio donde se cambian los premios) =====
  // Victoria completa (5 oleadas + ~1.200 bajas + jefe) = 2.700 + 1.200 + 6.000 ≈ 9.900 Coinks.
  // 5 victorias seguidas ≈ 50.000 (= tope diario). Morir en la oleada 4 paga ~1.700 + bajas.
  // Presets (cambia solo estos números):
  //   MODERADO ~20-25k/día: perWave [120,170,240,330,440], perKill 0.5, killCap 650, boss 3000, entry 500, dailyCap 25000
  //   ACTUAL   ~50k/día  : el de abajo
  const REWARD = {
    perWave: [250, 350, 500, 700, 900], // por oleada superada (acumulable): total 2.700
    perKill: 1.0, killCap: 1300,        // 1 por baja, máx. 1.300 por partida (premia el rendimiento)
    boss: 6000,                         // derrotar al Gran Verraco (~60 % de una victoria)
    entry: 1000,                        // coste de entrada (solo en partidas con recompensa)
    dailyRuns: 5,                       // partidas con recompensa por día
    dailyCap: 50000,                    // Coinks máximos por día desde Piggy Survivor
  };

  // ---------------- Validación (servidor) ----------------
  const waveEnd = (i) => WAVES.slice(0, i + 1).reduce((s, w) => s + w.dur, 0); // segundos de juego hasta terminar la oleada i (0-based)
  const TOTAL_WAVES_SEC = waveEnd(WAVES.length - 1);
  const BOSS_MIN_SEC = 30; // el jefe no puede morir en menos de esto (vida enorme y fase 3)

  /** Máximo de enemigos que pueden haber APARECIDO tras `t` segundos de juego (cota superior de las bajas). */
  function spawnBudget(t) {
    let total = 0, start = 0;
    for (const w of WAVES) {
      const d = Math.min(Math.max(t - start, 0), w.dur);
      total += w.r0 * d + ((w.r1 - w.r0) * d * d) / (2 * w.dur);
      for (const b of w.bursts || []) if (d >= b.at) total += b.n;
      for (const e of w.elites || []) if (d >= e.at) total += 1;
      start += w.dur;
    }
    if (t > TOTAL_WAVES_SEC) {
      const d = t - TOTAL_WAVES_SEC;
      total += 1 + d * BOSS_STAGE.rate + Math.ceil(d / BOSS.summon.every) * BOSS.summon.n;
    }
    total += (Math.floor(t / EVENTS.minCycle) + 1) * EVENTS.types.ambush.nMax; // cota de las emboscadas (eventos)
    return Math.ceil(total * 1.08) + 5; // margen por redondeos de acumuladores
  }

  /** Recompensa bruta (sin tope diario) a partir de un resultado ya validado. */
  function rewardFor({ cleared, kills, boss }) {
    let c = 0;
    for (let i = 0; i < Math.min(cleared, REWARD.perWave.length); i++) c += REWARD.perWave[i];
    c += Math.min(REWARD.killCap, Math.floor(kills * REWARD.perKill));
    if (boss) c += REWARD.boss;
    return c;
  }

  return { VIEW, PLAYER, ORBIT, PROJ, GEM, ENEMIES, WAVES, BOSS_STAGE, BOSS, BOSS_PHASES, MAX_ALIVE, WAVE_HEAL, xpNeed, WEAPONS, PASSIVES, MAX_LEVEL, PACE, ZONE, zoneRadius, zoneDps, EVENTS, REWARD, waveEnd, TOTAL_WAVES_SEC, BOSS_MIN_SEC, spawnBudget, rewardFor };
});
