// Simulador de balance de Piggy Survivor:  npm run survivor:sim [partidas] [semilla]
// Juega con bots de distinto nivel (motor real, sin navegador) y muestra tasa de victoria, oleada alcanzada y Coinks medios.
// Los bots NO son humanos: un bot "bueno" esquiva con un campo de fuerzas simple y elige mejoras con criterio; el "malo" reacciona lento
// y elige mejoras al azar. Una persona con habilidad debería quedar entre ambos o por encima del bot bueno.
const C = require('../public/survivor/config.js');
const E = require('../public/survivor/engine.js');

const PRIORITY = { acorn: 9, horseshoe: 8.5, ham: 7, snort: 6.5, might: 7.5, haste: 7.2, vigor: 6.8, speed: 6, regen: 5.5, magnet: 4.5, heal: 2, boom: 7.4 };
function choosePolicy(S, mode, rng) {
  if (mode === 'random') return Math.floor(rng() * 3);
  let best = 0, bs = -1;
  S.choices.forEach((c, i) => {
    let s = PRIORITY[c.id] || 1;
    if (c.t === 'weapon' && c.lvl === 1) s += 1.5; // armas nuevas valen más
    if (c.t === 'weapon' && c.lvl >= 4) s += 0.5;
    if (c.id === 'heal') s = S.p.hp < S.p.maxHp * 0.5 ? 9 : 1;
    if (s > bs) { bs = s; best = i; }
  });
  return best;
}

function botInput(S, skill, state) {
  const p = S.p; let fx = 0, fy = 0, danger = 0;
  const R = skill === 'good' ? 300 : 230;
  for (const e of S.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    const range = e.boss ? R + 130 : R;
    if (d < range) { const w = ((range - d) / range) ** 2 * (e.boss ? 2.2 : e.r / 20); fx += (dx / d) * w; fy += (dy / d) * w; danger += w; }
    if (e.boss && e.dash) { const a = e.dash.a; const dot = dx * Math.cos(a) + dy * Math.sin(a); if (d < 650) { const px = -Math.sin(a), py = Math.cos(a), sgn = (dx * px + dy * py) >= 0 ? 1 : -1; fx += px * sgn * 3; fy += py * sgn * 3; } }
  }
  for (const s of S.eshots) {
    const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
    if (d < 170) { const sp = Math.hypot(s.vx, s.vy), px = -s.vy / sp, py = s.vx / sp, sgn = (dx * px + dy * py) >= 0 ? 1 : -1; const w = (170 - d) / 170 * 2.2; fx += px * sgn * w; fy += py * sgn * w; danger += w; }
  }
  // zona segura: el bot bueno se aparta del borde con margen; el lento solo reacciona cuando ya está fuera
  const dc = Math.hypot(p.x, p.y), margin = skill === 'good' ? 130 : -10;
  if (dc > S.zoneR - margin) { const k = Math.min(4, 1 + (dc - (S.zoneR - margin)) / 60); fx += (-p.x / dc) * k * 2; fy += (-p.y / dc) * k * 2; danger += 2; }
  // tangente para no quedar acorralado
  const m = Math.hypot(fx, fy);
  if (m > 0.05) { fx += (-fy / m) * 0.55 * state.dir * Math.min(1, m); fy += (fx / (m || 1)) * 0 + (fx / m) * 0.55 * state.dir * Math.min(1, m); }
  if (S.chests.length && danger < 3) { // cofres: el bot los recoge si no hay demasiado peligro
    let bc = null, bd = 700 * 700; for (const c of S.chests) { if (Math.hypot(c.x, c.y) > S.zoneR - 20) continue; const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < bd) { bd = d; bc = c; } }
    if (bc) { const d = Math.sqrt(bd) || 1; fx += ((bc.x - p.x) / d) * 1.4; fy += ((bc.y - p.y) / d) * 1.4; }
  }
  if (danger < 1.2) { // tranquilo: recoger gemas
    let bg = null, bd = 420 * 420;
    for (const g of S.gems) { if (Math.hypot(g.x, g.y) > S.zoneR - 40) continue; const d = (g.x - p.x) ** 2 + (g.y - p.y) ** 2; if (d < bd) { bd = d; bg = g; } }
    if (bg) { const d = Math.sqrt(bd) || 1; fx += ((bg.x - p.x) / d) * 0.7; fy += ((bg.y - p.y) / d) * 0.7; }
    else if (S.enemies.length) { // acercarse a los enemigos para que las armas orbitales/pulso peguen
      let ne = null, nd = 1e12; for (const e of S.enemies) { const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2; if (d < nd) { nd = d; ne = e; } }
      const d = Math.sqrt(nd) || 1; if (d > 200) { fx += ((ne.x - p.x) / d) * 0.4; fy += ((ne.y - p.y) / d) * 0.4; }
    }
  }
  const l = Math.hypot(fx, fy) || 1;
  return { x: fx / l, y: fy / l };
}

function play(seed, skill, policy) {
  const S = E.create(seed), rng = E.mulberry32(seed * 7919 + 1);
  const dt = 1 / 30, react = skill === 'good' ? 0.1 : 0.35;
  const st = { dir: rng() < 0.5 ? 1 : -1, t: 0, inp: { x: 0, y: 0 } };
  let guard = 0;
  while (S.status !== 'won' && S.status !== 'dead' && guard++ < 30 * 900) {
    if (S.status === 'levelup') { E.choose(S, choosePolicy(S, policy, rng)); continue; }
    st.t -= dt; if (st.t <= 0) { st.t = react; st.inp = botInput(S, skill, st); if (rng() < 0.03) st.dir *= -1; }
    E.step(S, dt, st.inp);
  }
  const r = E.result(S); r.ev = S.ev.count; r.zoneT = S.zoneT; return r;
}

const N = Number(process.argv[2]) || 30, seed0 = Number(process.argv[3]) || 1, ONLY = process.argv[4]; // 4.º arg opcional: 'good' = solo el bot bueno con mejoras buenas (más rápido)
const modes = [['bot bueno + mejoras buenas', 'good', 'smart'], ['bot lento + mejoras buenas', 'weak', 'smart'], ['bot bueno + mejoras al azar', 'good', 'random'], ['bot lento + mejoras al azar', 'weak', 'random']];
const pad = (s, n) => String(s).padEnd(n);
console.log(`${N} partidas por perfil · duración de las oleadas: ${C.TOTAL_WAVES_SEC}s + jefe\n`);
console.log(pad('perfil', 32), pad('victorias', 11), pad('oleada media', 13), pad('nivel medio', 12), pad('bajas', 7), pad('tiempo', 8), 'Coinks medios (sin tope diario)');
for (const [name, skill, policy] of modes) {
  if (ONLY === 'good' && !(skill === 'good' && policy === 'smart')) continue;
  let wins = 0, wave = 0, lvl = 0, kills = 0, time = 0, coins = 0, evs = 0, zt = 0, bad = 0; const hist = {};
  for (let i = 0; i < N; i++) {
    const r = play(seed0 + i, skill, policy);
    if (r.boss) wins++;
    evs += r.ev; zt += r.zoneT; if (r.level > 1 + Math.floor(r.kills / 2) + 2 || r.kills > C.spawnBudget(r.timeMs / 1000)) bad++; wave += r.wave; lvl += r.level; kills += r.kills; time += r.timeMs / 1000; coins += C.rewardFor(r); hist[r.wave] = (hist[r.wave] || 0) + 1;
  }
  console.log(pad(name, 32), pad(`${Math.round((wins / N) * 100)}%`, 11), pad((wave / N).toFixed(2), 13), pad((lvl / N).toFixed(1), 12), pad(Math.round(kills / N), 7), pad(`${Math.round(time / N)}s`, 8), `${Math.round(coins / N)}   [ev ${(evs / N).toFixed(1)} · fuera ${(zt / N).toFixed(1)}s · val.fallos ${bad}]  muertes por etapa: ${JSON.stringify(hist)}`);
}
