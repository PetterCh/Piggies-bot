// Piggy Survivor — motor del juego (sin DOM). Lo usa el navegador (survivor.js) y el simulador de balance (scripts/survivor-sim.js).
// Es determinista dado un `seed`: el mismo seed y los mismos movimientos dan la misma partida.
(function (root, factory) {
  const C = typeof module === 'object' && module.exports ? require('./config.js') : root.SurvivorConfig;
  const m = factory(C);
  if (typeof module === 'object' && module.exports) module.exports = m; else root.SurvivorEngine = m;
})(typeof self !== 'undefined' ? self : this, function (C) {
  const TAU = Math.PI * 2;
  const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  function create(seed = 1) {
    const S = {
      rng: mulberry32(seed), t: 0, wave: 1, waveT: 0, cleared: 0, status: 'play', kills: 0, level: 1, xp: 0, need: C.xpNeed(1), nextId: 1,
      p: { x: 0, y: 0, hp: C.PLAYER.hp, maxHp: C.PLAYER.hp, inv: 0, face: 1, moving: false, speedMul: 1, dmgMul: 1, cdMul: 1, magnet: C.PLAYER.magnet, regen: 0, hurtT: 0, shield: 0, boom: 0 },
      weapons: { acorn: 1 }, passives: {}, wcd: { acorn: 0.3, snort: 1.5 }, orbitAngle: { horseshoe: 0, ham: 0 },
      enemies: [], shots: [], eshots: [], gems: [], fx: [], spawnAcc: 0, done: {}, boss: null, bossDefeated: false, choices: null,
      banner: { id: 'wave:1', t: 3 }, spawned: 0, grid: new Map(),
      // v7.20: zona segura, eventos y modificadores temporales
      props: [], chests: [], shake: 0, flash: { c: '255,255,255', t: 0, max: 0.3 }, nextBarrel: 0, surgeOn: false, chestPick: false, boomCount: 0,
      zoneR: C.ZONE.r0, outside: false, zoneTick: C.ZONE.tick, zoneT: 0, zoneFlash: 0,
      ev: { cur: null, next: 0, lastBad: false, lastId: null, amb: null, count: 0 }, evBanner: { id: '', t: 0 }, mods: { speed: 1, cd: 1, magnet: 1, xp: 1, enemy: 1, fog: 0 },
    };
    S.ev.next = rnd(S, C.EVENTS.first); S.nextBarrel = rnd(S, C.BARREL.first);
    return S;
  }

  // ---------- utilidades ----------
  const rnd = (S, [a, b]) => a + S.rng() * (b - a);
  const shake = (S, a) => { S.shake = Math.max(S.shake, a); };
  const flash = (S, c, t = 0.25) => { S.flash = { c, t, max: t }; };
  const insideZone = (S, x, y, m = 50) => { const d = Math.hypot(x, y), r = Math.max(120, S.zoneR - m); return d > r ? [(x / d) * r, (y / d) * r] : [x, y]; };
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  function pickWeighted(S, mix) {
    let tot = 0; for (const [, w] of mix) tot += w;
    let r = S.rng() * tot;
    for (const [t, w] of mix) { r -= w; if (r < 0) return t; }
    return mix[0][0];
  }
  const waveCfg = (S) => (S.wave <= C.WAVES.length ? C.WAVES[S.wave - 1] : C.BOSS_STAGE);

  function makeEnemy(S, type, x, y, w) {
    const d = C.ENEMIES[type];
    const e = { id: S.nextId++, type, x, y, hp: d.hp * w.hp, maxHp: d.hp * w.hp, r: d.r, dmg: d.dmg * w.dmg, speed: d.speed * w.spd * C.PACE.enemy, draw: d.draw, xp: d.xp, flash: 0, kx: 0, ky: 0, oc: {}, wob: S.rng() * TAU, shootCd: 1 + S.rng() * 1.5, face: 1, chg: null, chgCd: 1 + S.rng() * 2 };
    S.enemies.push(e); S.spawned++;
    return e;
  }
  function ringPos(S, dist, jitter = 60) {
    const a = S.rng() * TAU, d = dist + S.rng() * jitter;
    return [S.p.x + Math.cos(a) * d, S.p.y + Math.sin(a) * d];
  }

  // ---------- jefe ----------
  function spawnBoss(S, w) {
    const [x, y] = ringPos(S, 480, 20);
    const b = { id: S.nextId++, type: 'boss', boss: true, x, y, hp: C.BOSS.hp, maxHp: C.BOSS.hp, r: C.BOSS.r, dmg: C.BOSS.contact * w.dmg, speed: C.BOSS.speed, draw: C.BOSS.draw, xp: 0, flash: 0, kx: 0, ky: 0, oc: {}, wob: 0, face: 1,
      phase: 1, tRadial: 2.5, tAim: 1.5, tDash: 5, tSummon: C.BOSS.summon.every, tSpiral: 0, spin: 0, dash: null };
    S.enemies.push(b); S.boss = b; S.spawned++; shake(S, 14); flash(S, '255,40,60', 0.5);
  }
  function eshot(S, x, y, ang, speed, dmg, life = 5, r = 10) { S.eshots.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, dmg, life, r }); }
  function bossAI(S, b, dt, w) {
    const f = b.hp / b.maxHp;
    const newPhase = f > C.BOSS_PHASES[0] ? 1 : f > C.BOSS_PHASES[1] ? 2 : 3;
    if (newPhase !== b.phase) { b.phase = newPhase; S.banner = { id: `phase:${newPhase}`, t: 2.2 }; b.dash = null; shake(S, 12); flash(S, '255,120,60', 0.35); dropChest(S, S.p.x + 140, S.p.y - 60); }
    const p = S.p, ang = Math.atan2(p.y - b.y, p.x - b.x), dm = 10 * w.dmg;
    const sp = [0, C.BOSS.speed, C.BOSS.speed * 1.2, C.BOSS.speed * 1.45][b.phase];
    if (b.dash) { // embestida con aviso (línea roja) para poder esquivarla
      b.dash.t -= dt;
      if (b.dash.state === 'tele') { if (b.dash.t <= 0) { b.dash = { state: 'go', t: 0.55, a: b.dash.a }; } }
      else { b.x += Math.cos(b.dash.a) * 430 * dt; b.y += Math.sin(b.dash.a) * 430 * dt; if (b.dash.t <= 0) b.dash = null; }
    } else {
      b.x += Math.cos(ang) * sp * dt; b.y += Math.sin(ang) * sp * dt;
    }
    b.face = Math.cos(ang) >= 0 ? 1 : -1;
    b.tRadial -= dt; b.tAim -= dt; b.tDash -= dt; b.tSummon -= dt;
    if (b.tRadial <= 0) { b.tRadial = [0, 3.2, 4.0, 3.6][b.phase]; const n = b.phase === 3 ? 16 : 12, o = S.rng() * TAU; for (let i = 0; i < n; i++) eshot(S, b.x, b.y, o + (i * TAU) / n, 150, dm); }
    if (b.phase >= 2 && b.tAim <= 0) { b.tAim = b.phase === 2 ? 2.0 : 1.7; for (const d of [-0.22, 0, 0.22]) eshot(S, b.x, b.y, ang + d, 215, dm + 1); }
    if (b.phase >= 2 && b.tDash <= 0 && !b.dash) { b.tDash = b.phase === 2 ? 6.5 : 5.2; b.dash = { state: 'tele', t: 0.9, a: ang }; }
    if (b.phase === 3) {
      b.tSpiral -= dt; if (b.tSpiral <= 0) { b.tSpiral = 0.38; b.spin += 0.55; eshot(S, b.x, b.y, b.spin, 140, dm - 1); eshot(S, b.x, b.y, b.spin + Math.PI, 140, dm - 1); }
      if (b.tSummon <= 0) { b.tSummon = C.BOSS.summon.every; for (let i = 0; i < C.BOSS.summon.n; i++) { const [x, y] = ringPos(S, 420, 80); makeEnemy(S, C.BOSS.summon.type, x, y, w); } }
    }
  }

  // ---------- armas ----------
  const wl = (S, id) => S.weapons[id] || 0;
  const lv = (S, id, key) => C.WEAPONS[id][key][wl(S, id) - 1];
  function hurt(S, e, dmg, kb = 0, from = null) {
    e.hp -= dmg; e.flash = 0.09;
    if (kb && from && !e.boss) { const d = Math.hypot(e.x - from.x, e.y - from.y) || 1; e.kx += ((e.x - from.x) / d) * kb; e.ky += ((e.y - from.y) / d) * kb; }
  }
  function nearest(S, maxD) {
    let best = null, bd = maxD * maxD;
    for (const e of S.enemies) { const d = dist2(e, S.p); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function orbitPositions(S) {
    const out = [];
    for (const id of ['horseshoe', 'ham']) {
      if (!wl(S, id)) continue;
      const n = lv(S, id, 'n'), rad = id === 'horseshoe' ? C.ORBIT.rInner : C.ORBIT.rOuter;
      for (let i = 0; i < n; i++) { const a = S.orbitAngle[id] + (i * TAU) / n; out.push({ id, x: S.p.x + Math.cos(a) * rad, y: S.p.y + Math.sin(a) * rad, a, r: (id === 'horseshoe' ? C.ORBIT.drawInner : C.ORBIT.drawOuter) * 0.5 - 2 }); }
    }
    return out;
  }
  function weapons(S, dt) {
    const p = S.p, cdm = p.cdMul * C.PACE.cd * S.mods.cd;
    if (wl(S, 'acorn')) {
      S.wcd.acorn -= dt;
      if (S.wcd.acorn <= 0) {
        const tg = nearest(S, 560);
        if (tg) {
          S.wcd.acorn = lv(S, 'acorn', 'cd') * cdm;
          const n = lv(S, 'acorn', 'n'), base = Math.atan2(tg.y - p.y, tg.x - p.x), sp = C.WEAPONS.acorn.speed;
          for (let i = 0; i < n; i++) { const a = base + (i - (n - 1) / 2) * 0.16; S.shots.push({ x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: lv(S, 'acorn', 'dmg') * p.dmgMul, pierce: lv(S, 'acorn', 'pierce'), bounce: lv(S, 'acorn', 'bounce'), life: C.WEAPONS.acorn.life, hit: [] }); }
        } else S.wcd.acorn = 0.05;
      }
    }
    for (const id of ['horseshoe', 'ham']) if (wl(S, id)) S.orbitAngle[id] += lv(S, id, 'rps') * C.PACE.orbit * dt * (1 + 0.1 * (p.cdMul < 1 ? (1 - p.cdMul) * 3 : 0));
    if (wl(S, 'snort')) {
      S.wcd.snort -= dt;
      if (S.wcd.snort <= 0) {
        const rad = lv(S, 'snort', 'radius'), r2 = rad * rad;
        let any = false;
        for (const e of S.enemies) if (dist2(e, p) < (rad + e.r) ** 2) { any = true; break; }
        if (any) {
          S.wcd.snort = lv(S, 'snort', 'cd') * cdm;
          const dmg = lv(S, 'snort', 'dmg') * p.dmgMul;
          for (const e of S.enemies) if (dist2(e, p) < (rad + e.r) ** 2) hurt(S, e, dmg, C.WEAPONS.snort.knock * 4, p);
          S.fx.push({ k: 'ring', x: p.x, y: p.y, r: rad, t: 0.35, max: 0.35 });
          for (const pr of S.props) if (dist2(pr, p) < (rad + pr.r) ** 2) hitProp(S, pr, dmg);
          const rg = C.WEAPONS.snort.ring;
          if (wl(S, 'acorn') >= rg.needAcorn && wl(S, 'snort') >= rg.needSnort) { // sinergia: oleada de proyectiles
            const o = S.rng() * TAU;
            for (let i = 0; i < rg.n; i++) { const a = o + (i * TAU) / rg.n; S.shots.push({ x: p.x, y: p.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, dmg: lv(S, 'acorn', 'dmg') * p.dmgMul * rg.dmgMul, pierce: 1, bounce: 0, life: 1.1, hit: [] }); }
          }
        } else S.wcd.snort = 0.1;
      }
    }
  }

  // ---------- explosiones, cofres y barriles ----------
  function explode(S, x, y, r, dmg, kind) {
    for (const e of S.enemies) if (e.hp > 0 && dist2(e, { x, y }) < (r + e.r) ** 2) hurt(S, e, dmg, 160, { x, y });
    for (const pr of S.props) if (dist2(pr, { x, y }) < (r + pr.r) ** 2) pr.hp -= dmg;
    S.fx.push({ k: 'blast', x, y, r, t: 0.35, max: 0.35, kind });
    shake(S, kind === 'bomb' ? 9 : 4);
  }
  function dropChest(S, x, y) {
    const [cx, cy] = insideZone(S, x, y, 40);
    S.chests.push({ x: cx, y: cy, t: C.CHEST.life });
    S.fx.push({ k: 'ring', x: cx, y: cy, r: 70, t: 0.5, max: 0.5 });
  }
  function hitProp(S, pr, dmg) { pr.hp -= dmg; pr.flash = 0.1; }
  function breakProp(S, pr) {
    const B = C.BARREL, p = S.p, hpF = p.hp / p.maxHp;
    const drops = B.drops.map(([k, w]) => [k, k === 'heal' && hpF < 0.5 ? w * 2.5 : w]);
    let tot = 0; for (const [, w] of drops) tot += w;
    let r = S.rng() * tot, kind = drops[0][0]; for (const [k, w] of drops) { r -= w; if (r < 0) { kind = k; break; } }
    S.fx.push({ k: 'pop', x: pr.x, y: pr.y, t: 0.3, max: 0.3 });
    if (kind === 'gems') for (let i = 0; i < B.gem.n; i++) { const a = (i * TAU) / B.gem.n, d = 20 + S.rng() * 50; S.gems.push({ x: pr.x + Math.cos(a) * d, y: pr.y + Math.sin(a) * d, v: B.gem.v }); }
    else if (kind === 'heal') { p.hp = Math.min(p.maxHp, p.hp + B.heal); flash(S, '66,215,125', 0.25); S.fx.push({ k: 'heal', x: p.x, y: p.y, t: 0.7, max: 0.7 }); }
    else if (kind === 'bomb') explode(S, pr.x, pr.y, B.explode.r, B.explode.dmg, 'bomb');
    else if (kind === 'magnet') { for (const g of S.gems) g.pull = true; flash(S, '110,193,255', 0.25); }
    pr.kind = kind;
    shake(S, 3);
  }
  function reapProps(S) {
    for (let guard = 0; guard < 8; guard++) {
      const dead = S.props.filter((pr) => pr.hp <= 0); if (!dead.length) break;
      S.props = S.props.filter((pr) => pr.hp > 0);
      for (const pr of dead) breakProp(S, pr);
    }
  }
  function reap(S) { // muertes de enemigos: bajas, gemas, cofre de élites, explosiones en cadena
    const p = S.p, B = C.PASSIVES.boom; let booms = 0;
    for (let guard = 0; guard < 25; guard++) {
      if (!S.enemies.some((e) => e.hp <= 0)) break;
      const alive = [], dead = [];
      for (const e of S.enemies) (e.hp > 0 ? alive : dead).push(e);
      S.enemies = alive;
      for (const e of dead) {
        S.kills++;
        if (e.boss) { S.bossDefeated = true; S.status = 'won'; S.boss = null; S.fx.push({ k: 'boom', x: e.x, y: e.y, t: 1.2, max: 1.2 }); shake(S, 18); flash(S, '255,230,150', 0.6); continue; }
        S.gems.push({ x: e.x, y: e.y, v: e.xp });
        if (S.fx.length < 90) S.fx.push({ k: 'pop', x: e.x, y: e.y, t: 0.22, max: 0.22 });
        if (e.type === 'brute') { dropChest(S, e.x, e.y); shake(S, 6); }
        if (p.boom && booms < B.chain && S.rng() < p.boom * B.per) { booms++; explode(S, e.x, e.y, B.radius, B.dmg * p.dmgMul, 'boom'); }
      }
      if (S.bossDefeated) { S.enemies = []; break; }
    }
    reapProps(S);
  }

  // ---------- cuadrícula espacial (separación de enemigos) ----------
  const CELL = 70;
  const key = (cx, cy) => ((cx & 0xffff) << 16) | (cy & 0xffff);
  function separate(S, dt) {
    const g = S.grid; g.clear();
    for (const e of S.enemies) { if (e.boss) continue; const k = key(Math.floor(e.x / CELL), Math.floor(e.y / CELL)); let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(e); }
    for (const e of S.enemies) {
      if (e.boss) continue;
      const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const a = g.get(key(cx + ox, cy + oy)); if (!a) continue;
        for (const o of a) {
          if (o.id <= e.id) continue;
          const dx = e.x - o.x, dy = e.y - o.y, min = (e.r + o.r) * 0.8, d2 = dx * dx + dy * dy;
          if (d2 < min * min && d2 > 0.01) { const d = Math.sqrt(d2), push = ((min - d) / d) * 0.5; e.x += dx * push * 0.5; e.y += dy * push * 0.5; o.x -= dx * push * 0.5; o.y -= dy * push * 0.5; }
        }
      }
    }
  }

  // ---------- eventos aleatorios ----------
  function pickEvent(S) {
    const T = C.EVENTS.types, hpF = S.p.hp / S.p.maxHp, inBoss = S.wave > C.WAVES.length;
    const good = inBoss || S.ev.lastBad || hpF < C.EVENTS.badMinHp || S.rng() < 0.5; // nunca dos castigos seguidos ni con poca vida
    const ids = Object.keys(T).filter((id) => T[id].good === good && id !== S.ev.lastId);
    let tot = 0; const ws = ids.map((id) => { const x = good && hpF < 0.55 && (id === 'heal' || id === 'shield') ? 3 : 1; tot += x; return x; });
    let r = S.rng() * tot, i = 0; for (; i < ids.length; i++) { r -= ws[i]; if (r < 0) break; }
    return ids[Math.min(i, ids.length - 1)];
  }
  function startEvent(S) {
    const id = pickEvent(S), d = C.EVENTS.types[id], p = S.p;
    S.ev.cur = { id, t: d.dur, max: d.dur, good: d.good }; S.ev.lastBad = !d.good; S.ev.lastId = id; S.ev.count++;
    S.evBanner = { id: `ev:${id}`, t: 2.6 };
    if (id === 'shield') p.shield = d.hp;
    if (id === 'magnet') for (const g of S.gems) g.pull = true;
    if (id === 'ambush') S.ev.amb = { delay: d.delay, left: Math.min(d.nMax, d.nBase + d.nPerWave * Math.min(S.wave, C.WAVES.length)), total: 0, acc: 0, gapA: S.rng() * TAU };
    if (id === 'ambush') S.ev.amb.total = S.ev.amb.left;
  }
  function ambushSpawn(S, amb, w) {
    const d = C.EVENTS.types.ambush;
    amb.left--;
    if (S.enemies.length >= C.MAX_ALIVE) return;
    const a = amb.gapA + (d.gap + (1 - d.gap) * S.rng()) * TAU, dist = d.ring + S.rng() * 50; // queda un hueco libre para escapar
    makeEnemy(S, pickWeighted(S, w.mix), S.p.x + Math.cos(a) * dist, S.p.y + Math.sin(a) * dist, w);
  }
  function events(S, dt, w) {
    const ev = S.ev, p = S.p, m = S.mods;
    m.speed = 1; m.cd = 1; m.magnet = 1; m.xp = 1; m.enemy = 1; m.fog = 0;
    if (S.evBanner.t > 0) S.evBanner.t -= dt;
    if (!ev.cur) { if (S.t >= ev.next && S.banner.t <= 0 && S.status === 'play') startEvent(S); if (!ev.cur) return; }
    const cur = ev.cur, d = C.EVENTS.types[cur.id];
    cur.t -= dt;
    if (cur.id === 'frenzy') { m.speed = d.speed; m.cd = d.cd; }
    else if (cur.id === 'magnet') m.magnet = d.magnet;
    else if (cur.id === 'heal') p.hp = Math.min(p.maxHp, p.hp + d.hps * dt);
    else if (cur.id === 'xp2') m.xp = d.xp;
    else if (cur.id === 'heavy') m.speed = d.speed;
    else if (cur.id === 'fog') m.fog = d.vis;
    else if (cur.id === 'rage') m.enemy = d.enemy;
    else if (cur.id === 'ambush' && ev.amb) {
      const amb = ev.amb;
      if (amb.delay > 0) amb.delay -= dt;
      else { amb.acc += (amb.total / Math.max(0.5, d.dur - d.delay)) * dt; while (amb.acc >= 1 && amb.left > 0) { amb.acc -= 1; ambushSpawn(S, amb, w); } }
    }
    if (cur.t <= 0) {
      if (cur.id === 'ambush' && ev.amb) while (ev.amb.left > 0) ambushSpawn(S, ev.amb, w);
      if (cur.id === 'shield') p.shield = 0;
      ev.amb = null; ev.cur = null; ev.next = S.t + rnd(S, C.EVENTS.gap);
    }
  }

  // ---------- zona segura ----------
  function zone(S, dt) {
    const p = S.p, z = C.ZONE;
    S.zoneR = C.zoneRadius(S.wave, S.waveT);
    S.zoneFlash = Math.max(0, S.zoneFlash - dt);
    S.outside = Math.hypot(p.x, p.y) > S.zoneR;
    if (!S.outside) { S.zoneTick = z.tick; return; }
    S.zoneT += dt; S.zoneTick -= dt;
    while (S.zoneTick <= 0) { S.zoneTick += z.tick; p.hp -= C.zoneDps(S.wave) * z.tick; S.zoneFlash = 0.22; shake(S, 3); } // daño directo: no da invulnerabilidad ni se frena con el escudo
  }

  // ---------- paso principal ----------
  function step(S, dtIn, input) {
    if (S.status !== 'play') return;
    const dt = Math.min(dtIn, 0.05);
    S.t += dt; S.waveT += dt;
    const p = S.p, w = waveCfg(S);
    if (S.banner.t > 0) S.banner.t -= dt;
    S.shake = Math.max(0, S.shake - dt * 18); if (S.flash.t > 0) S.flash.t -= dt;

    // jugador
    let ix = input?.x || 0, iy = input?.y || 0;
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    p.moving = len > 0.05;
    if (p.moving) { const spd = C.PLAYER.speed * p.speedMul * S.mods.speed; p.x += ix * spd * dt; p.y += iy * spd * dt; if (Math.abs(ix) > 0.1) p.face = ix > 0 ? 1 : -1; }
    p.inv = Math.max(0, p.inv - dt); p.hurtT = Math.max(0, p.hurtT - dt);
    if (p.regen) p.hp = Math.min(p.maxHp, p.hp + p.regen * dt);
    zone(S, dt);
    events(S, dt, w);

    // aparición de enemigos
    if (S.wave <= C.WAVES.length) {
      const k = S.waveT / w.dur;
      const surge = C.surgeOn(S.waveT);
      if (surge && !S.surgeOn) { S.evBanner = { id: 'surge', t: 1.6 }; shake(S, 4); }
      S.surgeOn = surge;
      S.spawnAcc += (w.r0 + (w.r1 - w.r0) * Math.min(1, k)) * (surge ? C.SURGE.mul : 1) * dt;
      for (const b of w.bursts || []) { const id = `b${S.wave}:${b.at}`; if (!S.done[id] && S.waveT >= b.at) { S.done[id] = 1; const sh = b.shape || 'ring', base = S.rng() * TAU;
          for (let i = 0; i < b.n; i++) {
            let x, y;
            if (sh === 'pincer') { const a = base + (i % 2) * Math.PI + ((i >> 1) / Math.max(1, b.n / 2) - 0.5) * 0.9; x = p.x + Math.cos(a) * 560; y = p.y + Math.sin(a) * 560; }
            else if (sh === 'line') { const off = (i - (b.n - 1) / 2) * 46; x = p.x + Math.cos(base) * 580 - Math.sin(base) * off; y = p.y + Math.sin(base) * 580 + Math.cos(base) * off; }
            else { const a = (i * TAU) / b.n; x = p.x + Math.cos(a) * 560; y = p.y + Math.sin(a) * 560; }
            makeEnemy(S, b.type, x, y, w);
          }
          S.banner = { id: sh === 'ring' ? `ring:${b.type}` : `burst:${sh}`, t: 2 }; shake(S, 3); } }
      for (const e of w.elites || []) { const id = `e${S.wave}:${e.at}`; if (!S.done[id] && S.waveT >= e.at) { S.done[id] = 1; const [x, y] = ringPos(S, 560, 40); makeEnemy(S, e.type, x, y, w); S.banner = { id: 'elite', t: 2 }; shake(S, 4); } }
    } else if (!S.bossDefeated) S.spawnAcc += w.rate * dt;
    while (S.spawnAcc >= 1) {
      S.spawnAcc -= 1;
      if (S.enemies.length >= C.MAX_ALIVE) { S.spawnAcc = Math.min(S.spawnAcc, 1); continue; }
      const [x, y] = ringPos(S, 560, 70);
      makeEnemy(S, pickWeighted(S, w.mix), x, y, w);
    }

    // enemigos
    for (const e of S.enemies) {
      e.flash = Math.max(0, e.flash - dt);
      if (e.boss) { bossAI(S, e, dt, w); continue; }
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const def = C.ENEMIES[e.type];
      if (def.charge) { // embiste en línea recta tras un aviso de parpadeo
        const ch = def.charge; e.chgCd -= dt;
        if (e.chg) {
          e.chg.t -= dt; e.face = ux >= 0 ? 1 : -1;
          if (e.chg.state === 'tele') { if (e.chg.t <= 0) e.chg = { state: 'go', t: ch.dur, a: e.chg.a }; }
          else { e.x += Math.cos(e.chg.a) * ch.speed * S.mods.enemy * dt; e.y += Math.sin(e.chg.a) * ch.speed * S.mods.enemy * dt; if (e.chg.t <= 0) { e.chg = null; e.chgCd = ch.cd; } }
          continue;
        }
        if (e.chgCd <= 0 && d < ch.range && d > 130) e.chg = { state: 'tele', t: ch.tele, a: Math.atan2(dy, dx) };
      }
      let mx = ux, my = uy;
      if (def.wobble) { const s = Math.sin(S.t * 6 + e.wob) * 0.7; mx = ux - uy * s; my = uy + ux * s; }
      if (def.ranged) {
        const keep = def.ranged.keep;
        if (d < keep - 50) { mx = -ux; my = -uy; } else if (d < keep + 20) { mx = -uy * 0.6; my = ux * 0.6; }
        e.shootCd -= dt;
        if (e.shootCd <= 0 && d < 520) { e.shootCd = def.ranged.cd; eshot(S, e.x, e.y, Math.atan2(dy, dx), def.ranged.speed, def.ranged.dmg * (e.dmg / def.dmg), 4, 9); }
      }
      const es = e.speed * S.mods.enemy; e.x += (mx * es + e.kx) * dt; e.y += (my * es + e.ky) * dt;
      e.kx *= Math.max(0, 1 - 7 * dt); e.ky *= Math.max(0, 1 - 7 * dt);
      e.face = ux >= 0 ? 1 : -1;
      if (d > 1100) { const [x, y] = ringPos(S, 560, 60); e.x = x; e.y = y; } // los rezagados vuelven al anillo: presión constante
    }
    separate(S, dt);

    // armas
    weapons(S, dt);
    const orbs = orbitPositions(S);
    for (const o of orbs) {
      const dmg = lv(S, o.id, 'dmg') * p.dmgMul, hitCd = C.WEAPONS[o.id].hit;
      for (const e of S.enemies) {
        if ((e.oc[o.id] || 0) > S.t) continue;
        if (dist2(e, o) < (e.r + o.r) ** 2) { e.oc[o.id] = S.t + hitCd; hurt(S, e, dmg, 150, o); }
      }
    }
    for (const o of orbs) { const dmg = lv(S, o.id, 'dmg') * p.dmgMul; for (const pr of S.props) { if ((pr.oc[o.id] || 0) > S.t) continue; if (dist2(pr, o) < (pr.r + o.r) ** 2) { pr.oc[o.id] = S.t + 0.4; hitProp(S, pr, dmg); } } }
    S.orbs = orbs;
    for (const s of S.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      for (const e of S.enemies) {
        if (s.life <= 0) break;
        if (s.hit.includes(e.id)) continue;
        if (dist2(e, s) < (e.r + C.PROJ.r) ** 2) {
          hurt(S, e, s.dmg, 60, s); s.hit.push(e.id);
          if (s.pierce-- <= 0) {
            if (s.bounce > 0) { // rebota hacia otro enemigo cercano
              let nb = null, bd = 300 * 300; for (const o of S.enemies) { if (o.hp <= 0 || s.hit.includes(o.id)) continue; const d = dist2(o, s); if (d < bd) { bd = d; nb = o; } }
              if (nb) { const a = Math.atan2(nb.y - s.y, nb.x - s.x), sp = C.WEAPONS.acorn.speed; s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp; s.bounce--; s.pierce = 0; s.life = Math.max(s.life, 0.6); S.fx.push({ k: 'pop', x: s.x, y: s.y, t: 0.18, max: 0.18 }); } else s.life = 0;
            } else s.life = 0;
          }
        }
      }
    }
    for (const s of S.shots) for (const pr of S.props) if (s.life > 0 && dist2(pr, s) < (pr.r + C.PROJ.r) ** 2) { hitProp(S, pr, s.dmg); s.life = 0; }
    S.shots = S.shots.filter((s) => s.life > 0);
    // barriles: aparecen cada cierto tiempo, caducan y se rompen al tocarlos
    if (S.t >= S.nextBarrel) {
      S.nextBarrel = S.t + rnd(S, C.BARREL.gap);
      if (S.props.length < C.BARREL.max) { const a = S.rng() * TAU, d = rnd(S, C.BARREL.near), [bx, by] = insideZone(S, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 70); S.props.push({ id: S.nextId++, x: bx, y: by, hp: C.BARREL.hp, r: C.BARREL.r, t: C.BARREL.life, flash: 0, oc: {}, kind: '' }); }
    }
    for (const pr of S.props) { pr.t -= dt; pr.flash = Math.max(0, pr.flash - dt); if (dist2(pr, p) < (pr.r + C.PLAYER.r) ** 2) pr.hp = 0; else if (pr.t <= 0) pr.hp = -1e9; }
    S.props = S.props.filter((pr) => pr.hp > -1e8); // caducados: desaparecen sin soltar nada
    // cofres: tocarlos da una mejora gratis
    for (const c of S.chests) c.t -= dt;
    S.chests = S.chests.filter((c) => c.t > 0);
    for (let i = 0; i < S.chests.length; i++) if (S.status === 'play' && dist2(S.chests[i], p) < (C.CHEST.r + C.PLAYER.r) ** 2) {
      S.chests.splice(i, 1); S.choices = rollChoices(S); S.status = 'levelup'; S.chestPick = true; flash(S, '255,210,74', 0.35); S.fx.push({ k: 'lvl', x: p.x, y: p.y, t: 0.6, max: 0.6 }); break;
    }

    // daño al jugador
    const pr = C.PLAYER.r;
    for (const e of S.enemies) {
      if (p.inv > 0) break;
      const body = e.boss && e.dash?.state === 'tele' ? 0 : e.r; // durante el aviso de la embestida el jefe no hace daño de contacto
      if (body && dist2(e, p) < (e.r * 0.85 + pr) ** 2) damage(S, e.dmg);
    }
    for (const s of S.eshots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (p.inv <= 0 && dist2(s, p) < (s.r + pr) ** 2) { damage(S, s.dmg); s.life = 0; }
    }
    S.eshots = S.eshots.filter((s) => s.life > 0);

    // muertes, gemas y XP
    if (S.enemies.some((e) => e.hp <= 0) || S.props.some((pr) => pr.hp <= 0)) {
      reap(S);
      while (S.gems.length > 320) { const old = S.gems.shift(); S.gems[S.gems.length - 1].v += old.v; } // nunca se pierde XP: se fusiona
    }
    const mag = p.magnet * S.mods.magnet, mag2 = mag * mag;
    for (const g of S.gems) {
      const d2 = dist2(g, p);
      if (d2 < mag2 || g.pull) { g.pull = true; const d = Math.sqrt(d2) || 1; const pv = 420 * C.PACE.pull; g.x += ((p.x - g.x) / d) * pv * dt; g.y += ((p.y - g.y) / d) * pv * dt; }
    }
    let gained = 0;
    S.gems = S.gems.filter((g) => { if (dist2(g, p) < 26 * 26) { gained += g.v; return false; } return true; });
    S.xp += gained * S.mods.xp;
    S.fx = S.fx.filter((f) => (f.t -= dt) > 0);

    // oleadas
    if (S.status === 'play' && S.wave <= C.WAVES.length && S.waveT >= w.dur) {
      S.cleared = S.wave; S.waveT = 0; p.hp = Math.min(p.maxHp, p.hp + C.WAVE_HEAL);
      if (S.wave < C.WAVES.length) { S.wave++; S.banner = { id: `wave:${S.wave}`, t: 3 }; }
      else { S.wave = C.WAVES.length + 1; spawnBoss(S, C.BOSS_STAGE); S.banner = { id: 'boss', t: 3.5 }; S.eshots = []; }
    }
    if (S.status === 'play' && p.hp <= 0) S.status = 'dead';
    if (S.status === 'play' && S.xp >= S.need) levelUp(S);
  }

  function damage(S, d) { const p = S.p; if (p.shield > 0) { const a = Math.min(p.shield, d); p.shield -= a; d -= a; } p.hp -= d; p.inv = C.PLAYER.iframes; p.hurtT = d > 0 ? 0.25 : 0.1; shake(S, d > 0 ? Math.min(8, 2 + d * 0.35) : 1); }

  // ---------- subida de nivel ----------
  function levelUp(S) {
    S.xp -= S.need; S.level++; S.need = C.xpNeed(S.level);
    S.choices = rollChoices(S); S.status = 'levelup'; S.chestPick = false;
    flash(S, '255,210,74', 0.3); S.fx.push({ k: 'lvl', x: S.p.x, y: S.p.y, t: 0.6, max: 0.6 });
  }
  function rollChoices(S) {
    const pool = [];
    for (const id of Object.keys(C.WEAPONS)) { const l = S.weapons[id] || 0; if (l < C.MAX_LEVEL) pool.push({ t: 'weapon', id, lvl: l + 1, w: 1 }); }
    for (const id of Object.keys(C.PASSIVES)) { const l = S.passives[id] || 0; if (l < C.MAX_LEVEL) pool.push({ t: 'passive', id, lvl: l + 1, w: 0.85 }); }
    const out = [];
    while (out.length < 3 && pool.length) {
      let tot = 0; for (const c of pool) tot += c.w;
      let r = S.rng() * tot, i = 0;
      for (; i < pool.length; i++) { r -= pool[i].w; if (r < 0) break; }
      out.push(pool.splice(Math.min(i, pool.length - 1), 1)[0]);
    }
    while (out.length < 3) out.push({ t: 'heal', id: 'heal', lvl: 0 });
    return out;
  }
  function recompute(S) {
    const P = S.passives, p = S.p, cfg = C.PASSIVES;
    p.speedMul = 1 + (P.speed || 0) * cfg.speed.per;
    p.dmgMul = 1 + (P.might || 0) * cfg.might.per;
    p.cdMul = Math.max(0.5, 1 - (P.haste || 0) * cfg.haste.per);
    p.magnet = C.PLAYER.magnet * (1 + (P.magnet || 0) * cfg.magnet.per);
    p.regen = (P.regen || 0) * cfg.regen.per; p.boom = P.boom || 0;
    const old = p.maxHp; p.maxHp = C.PLAYER.hp + (P.vigor || 0) * cfg.vigor.per; p.hp += p.maxHp - old;
  }
  function choose(S, i) {
    if (S.status !== 'levelup' || !S.choices?.[i]) return false;
    const c = S.choices[i];
    if (c.t === 'weapon') { S.weapons[c.id] = c.lvl; if (c.lvl === 1) S.wcd[c.id] = 0.2; }
    else if (c.t === 'passive') { S.passives[c.id] = c.lvl; recompute(S); }
    else S.p.hp = Math.min(S.p.maxHp, S.p.hp + S.p.maxHp * 0.5);
    S.choices = null; S.status = 'play';
    if (S.xp >= S.need) levelUp(S); // varios niveles de golpe
    return true;
  }
  const result = (S) => ({ cleared: S.cleared, wave: Math.min(S.wave, C.WAVES.length + 1), kills: S.kills, boss: !!S.bossDefeated, timeMs: Math.round(S.t * 1000), level: S.level });

  return { create, step, choose, result, orbitPositions, mulberry32 };
});
