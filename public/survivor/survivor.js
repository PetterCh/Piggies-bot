// Piggy Survivor — cliente (render, controles, interfaz). La lógica del juego está en engine.js y el balance en config.js.
// El servidor registra el inicio de la partida y valida el resultado antes de pagar: este cliente solo juega y reporta.
(function () {
  'use strict';
  const C = window.SurvivorConfig, E = window.SurvivorEngine;
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  let W = C.VIEW.w, H = C.VIEW.h, bgPattern = null;
  // Pantalla horizontal: lienzo 960x540. Móvil en vertical: 540x960 (el mundo se ve en vertical y los sprites conservan su tamaño en pantalla).
  const portraitMQ = window.matchMedia('(max-aspect-ratio: 21/20)'); // misma condición que el CSS de #stage
  function fit() {
    const pw = portraitMQ.matches ? C.VIEW.h : C.VIEW.w, ph = portraitMQ.matches ? C.VIEW.w : C.VIEW.h;
    if (W === pw && H === ph && cv.width === pw) return;
    W = pw; H = ph; cv.width = W; cv.height = H; ctx.imageSmoothingEnabled = false; bgPattern = null;
  }
  fit(); addEventListener('resize', fit);
  const SPRITE_BASE = '/piggies/survivor/'; // ← aquí van tus PNG (ver public/piggies/survivor/README.md)

  // ---------------- Idioma ----------------
  const ES = (navigator.language || 'en').toLowerCase().startsWith('es');
  const TX = ES ? {
    title: 'Piggy Survivor', sub: 'Sobrevive 5 oleadas y derrota al Gran Verraco.', start: '🐷 ¡Jugar!', practice: 'Modo práctica (sin coste ni recompensa)',
    fee: 'Entrada', runs: 'Partidas hoy', cap: 'Ganado hoy', bal: 'Saldo', reward: 'Recompensas', perWave: 'Por oleada superada', perKill: 'Por baja', boss: 'Gran Verraco', rewardedRun: '💰 Partida CON recompensa', noRuns: 'Ya usaste tus partidas con recompensa de hoy', noCap: 'Alcanzaste el tope diario de Coinks', noFunds: 'Saldo insuficiente para la entrada',
    howto: 'Muévete con WASD / flechas o el joystick táctil. Las armas disparan solas. Recoge gemas, sube de nivel y elige bien tus mejoras. Los enemigos nunca paran.',
    back: '← Arcade', needLogin: 'Sesión caducada. Usa /survivor otra vez en Discord.', loading: 'Cargando…', err: 'Error del servidor. Inténtalo de nuevo.', busy: 'Ya tienes una partida abierta. Espera unos segundos.',
    pick: 'Sube de nivel — elige una mejora', lvl: 'Nv', pause: 'Pausa', resume: 'Continuar', quit: 'Abandonar', win: '¡VICTORIA!', lose: 'Has caído', retry: '🐷 Jugar otra vez', menu: 'Menú',
    result: 'Resultado', kills: 'Bajas', time: 'Tiempo', wave: 'Oleada', cleared: 'Oleadas superadas', won: 'Coinks ganados', gross: 'Calculado', capped: 'Recortado por el tope diario', fee2: 'Entrada pagada', sending: 'Validando partida…', invalid: 'La partida no pasó la validación y no se pagó.', retryFin: 'Reintentar envío', noreward: 'Partida de práctica: sin recompensa.',
    heal: 'Jamón asado', healD: 'Recupera el 50 % de tu vida.', waveN: 'OLEADA', ring: '¡Anillo de enemigos!', elite: '¡Verraco Élite!', bossB: '¡JEFE FINAL!', ph2: '¡Fase 2: embestidas!', ph3: '¡Fase 3: furia!', bossHp: 'GRAN VERRACO',
    refunded: 'Fue un fallo de validación nuestro: tu entrada se ha devuelto y la partida no cuenta en tu límite diario.', zoneCloses: 'La zona se cierra', surge: '¡OLA DE PRESIÓN!', pincer: '¡PINZA!', stampede: '¡ESTAMPIDA!', chestGot: 'COFRE: mejora gratis', p_boom: ['Explosivo', '10 % por nivel de que un enemigo muerto explote (en cadena).'],
    zoneOut: '⚠ ¡FUERA DE LA ZONA! Vuelve al centro', zoneNote: 'La zona segura se cierra: si sales, pierdes vida.', evHow: 'Cada cierto tiempo ocurre un evento (bueno o malo). Vigila el aviso.',
    ev: { frenzy: ['¡FRENESÍ!', 'Más velocidad y cadencia'], magnet: ['¡IMÁN GIGANTE!', 'Las gemas vuelan hacia ti'], heal: ['LLUVIA DE CURACIÓN', 'Recuperas vida poco a poco'], shield: ['¡ESCUDO!', 'Absorbe el próximo daño'], xp2: ['¡DOBLE XP!', 'Las gemas valen el doble'],
      ambush: ['¡EMBOSCADA!', 'Enemigos desde todos lados: busca el hueco'], heavy: ['GRAVEDAD PESADA', 'Te mueves más lento'], fog: ['NIEBLA', 'Visión reducida'], rage: ['¡ENEMIGOS ENFURECIDOS!', 'Se mueven más rápido'] },
    w_acorn: ['Bellotas', 'Dispara bellotas al enemigo más cercano.'], w_horseshoe: ['Herraduras', 'Giran a tu alrededor y golpean.'], w_ham: ['Jamones', 'Órbita exterior en sentido contrario.'], w_snort: ['Resoplido', 'Onda que daña y empuja.'],
    p_speed: ['Zapatillas', '+8 % de velocidad.'], p_might: ['Fuerza', '+13 % de daño.'], p_haste: ['Furia', '-8 % de recarga.'], p_magnet: ['Imán', '+35 % de radio de recogida.'], p_vigor: ['Corazón', '+25 de vida máxima (y cura).'], p_regen: ['Regeneración', '+0.55 de vida por segundo.'],
    up: { acorn: ['+1 bellota, perfora', 'Rebota a otro enemigo', '+1 bellota y más daño', '+1 bellota, rebota 2 veces'], horseshoe: ['+1 herradura', '+velocidad', '+1 herradura', '+daño y velocidad'], ham: ['+1 jamón', '+daño', '+1 jamón', '+1 jamón'], snort: ['+daño y radio', '+daño, radio y anillo de bellotas (con bellota nv2)', '+daño y radio', '+daño y radio'] },
  } : {
    title: 'Piggy Survivor', sub: 'Survive 5 waves and defeat the Great Boar.', start: '🐷 Play!', practice: 'Practice mode (no cost, no reward)',
    fee: 'Entry', runs: 'Runs today', cap: 'Earned today', bal: 'Balance', reward: 'Rewards', perWave: 'Per wave cleared', perKill: 'Per kill', boss: 'Great Boar', rewardedRun: '💰 Run WITH rewards', noRuns: "You've used today's rewarded runs", noCap: 'You hit the daily Coinks cap', noFunds: 'Not enough balance for the entry fee',
    howto: 'Move with WASD / arrows or the touch joystick. Weapons fire on their own. Collect gems, level up and pick your upgrades wisely. The enemies never stop.',
    back: '← Arcade', needLogin: 'Session expired. Use /survivor again on Discord.', loading: 'Loading…', err: 'Server error. Try again.', busy: 'You already have an open run. Wait a few seconds.',
    pick: 'Level up — choose an upgrade', lvl: 'Lv', pause: 'Paused', resume: 'Resume', quit: 'Give up', win: 'VICTORY!', lose: 'You fell', retry: '🐷 Play again', menu: 'Menu',
    result: 'Result', kills: 'Kills', time: 'Time', wave: 'Wave', cleared: 'Waves cleared', won: 'Coinks won', gross: 'Calculated', capped: 'Reduced by the daily cap', fee2: 'Entry paid', sending: 'Validating run…', invalid: "The run didn't pass validation and wasn't paid.", retryFin: 'Retry sending', noreward: 'Practice run: no reward.',
    heal: 'Roast ham', healD: 'Restores 50% of your health.', waveN: 'WAVE', ring: 'Enemy ring!', elite: 'Elite Boar!', bossB: 'FINAL BOSS!', ph2: 'Phase 2: charges!', ph3: 'Phase 3: fury!', bossHp: 'GREAT BOAR',
    refunded: 'That was a validation fault on our side: your entry fee was refunded and the run does not count towards your daily limit.', zoneCloses: 'The zone is closing', surge: 'PRESSURE SURGE!', pincer: 'PINCER!', stampede: 'STAMPEDE!', chestGot: 'CHEST: free upgrade', p_boom: ['Explosive', '10% per level that a dead enemy explodes (chains).'],
    zoneOut: '⚠ OUT OF THE ZONE! Head to the center', zoneNote: 'The safe zone keeps shrinking: stay out and you lose health.', evHow: 'Every so often a random event (good or bad) hits. Watch the warning.',
    ev: { frenzy: ['FRENZY!', 'More speed and fire rate'], magnet: ['GIANT MAGNET!', 'Gems fly towards you'], heal: ['HEALING RAIN', 'You recover health over time'], shield: ['SHIELD!', 'Absorbs the next damage'], xp2: ['DOUBLE XP!', 'Gems are worth double'],
      ambush: ['AMBUSH!', 'Enemies from all sides: find the gap'], heavy: ['HEAVY GRAVITY', 'You move slower'], fog: ['FOG', 'Reduced vision'], rage: ['ENRAGED ENEMIES!', 'They move faster'] },
    w_acorn: ['Acorns', 'Shoots acorns at the nearest enemy.'], w_horseshoe: ['Horseshoes', 'Spin around you and hit.'], w_ham: ['Hams', 'Outer orbit, opposite direction.'], w_snort: ['Snort', 'A shockwave that hurts and pushes.'],
    p_speed: ['Sneakers', '+8% speed.'], p_might: ['Might', '+13% damage.'], p_haste: ['Haste', '-8% cooldown.'], p_magnet: ['Magnet', '+35% pickup radius.'], p_vigor: ['Heart', '+25 max health (and heals).'], p_regen: ['Regen', '+0.55 health per second.'],
    up: { acorn: ['+1 acorn, pierces', 'Bounces to another enemy', '+1 acorn and more damage', '+1 acorn, bounces twice'], horseshoe: ['+1 horseshoe', '+speed', '+1 horseshoe', '+damage and speed'], ham: ['+1 ham', '+damage', '+1 ham', '+1 ham'], snort: ['+damage and radius', '+damage, radius and an acorn ring (needs acorn Lv2)', '+damage and radius', '+damage and radius'] },
  };
  const waveName = (n) => ES ? ['Claro del Bosque', 'Cueva de Murciélagos', 'Pantano del Jabalí', 'Torre del Brujo', 'Noche Roja'][n - 1] : ['Forest Clearing', 'Bat Cave', 'Boar Swamp', 'Wizard Tower', 'Red Night'][n - 1];
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------- API ----------------
  async function api(path, body) {
    const r = await fetch('/api/survivor' + path, body === undefined ? { credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Arcade': '1' }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch (e) { /* vacío */ }
    if (!r.ok) { const err = new Error(j.error || 'server'); err.code = j.error || 'server'; err.status = r.status; err.refunded = !!j.refunded; throw err; }
    return j;
  }

  // ---------------- Sprites (PNG propios con respaldo dibujado) ----------------
  // Cada PNG debe medir 100x100 (o 100·N de ancho si es una tira de N frames horizontales; se declara en sprites.json).
  const NAMES = ['player', 'enemy-rat', 'enemy-bat', 'enemy-boar', 'enemy-wizard', 'enemy-brute', 'enemy-charger', 'barrel', 'chest', 'boss', 'orbit-horseshoe', 'orbit-ham', 'proj-acorn', 'proj-enemy', 'proj-boss', 'gem', 'bg'];
  const IMG = {}, SHEET = {};
  function loadSprites() {
    return fetch(SPRITE_BASE + 'sprites.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((cfg) => {
      Object.assign(SHEET, cfg || {});
      return Promise.all(NAMES.map((n) => new Promise((res) => { const im = new Image(); im.onload = () => { IMG[n] = im; res(); }; im.onerror = () => res(); im.src = `${SPRITE_BASE}${n}.png`; })));
    }).then(loadPiggie);
  }
  // Si entras con /survivor piggie:150 (URL ?p=150) y existe /piggies/sprites/150.png, ese Piggie es el jugable. Usa la hoja de la web de Piggies
  // (4 columnas, frames 91x100: idle 1-4, caminar 5-12) leyendo /piggies/sprite-config.json. Si falta algo, queda player.png o el cerdito dibujado.
  function loadPiggie() {
    const id = (new URLSearchParams(location.search).get('p') || '').match(/^\d{1,6}$/);
    if (!id) return null;
    return fetch('/piggies/sprite-config.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((cfg) => new Promise((res) => {
      const im = new Image();
      im.onload = () => {
        const cols = Math.max(1, cfg.columns | 0 || 4), fw = cfg.frameWidth || 91, fh = cfg.frameHeight || 100;
        IMG.player = im; SHEET.player = { grid: { cols, fw, fh, idle: [0, 3], walk: [4, 11] }, fps: 8, facing: cfg.facing === 'left' ? -1 : 1 };
        res();
      };
      im.onerror = () => res();
      im.src = `/piggies/sprites/${id[0]}.png`;
    }));
  }
  let PIG_MOVING = false; // lo fija render() antes de dibujar al Piggy (elige idle o caminar)
  function sprite(name, x, y, size, flip, t) {
    const im = IMG[name]; if (!im) return false;
    const sh = SHEET[name] || {}, fps = sh.fps || 8;
    if (sh.grid) { // hoja en cuadrícula (Piggies de la web): idle o caminar según se mueva
      const g = sh.grid, rg = PIG_MOVING ? g.walk : g.idle, n = rg[1] - rg[0] + 1, k = rg[0] + (Math.floor((t || 0) * fps) % n);
      ctx.save(); ctx.translate(x, y); if (flip !== (sh.facing < 0)) ctx.scale(-1, 1);
      ctx.drawImage(im, (k % g.cols) * g.fw, Math.floor(k / g.cols) * g.fh, g.fw, g.fh, -(size * g.fw / g.fh) / 2, -size / 2, size * g.fw / g.fh, size);
      ctx.restore(); return true;
    }
    const fr = Math.max(1, sh.frames | 0 || 1);
    if (name === 'player' && !PIG_MOVING) t = 0; // tira horizontal: quieto = primer frame
    const fw = im.width / fr, i = fr > 1 ? Math.floor((t || 0) * fps) % fr : 0;
    ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
    ctx.drawImage(im, i * fw, 0, fw, im.height, -size / 2, -size / 2, size, size * (im.height / fw));
    ctx.restore(); return true;
  }

  // Respaldos limpios dibujados con canvas (se usan solo si falta el PNG correspondiente)
  function blob(x, y, s, col, eyes) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, s * 0.46, s * 0.42, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; const ex = s * 0.16; ctx.beginPath(); ctx.arc(x - ex, y - s * 0.08, s * 0.1, 0, 7); ctx.arc(x + ex, y - s * 0.08, s * 0.1, 0, 7); ctx.fill();
    ctx.fillStyle = '#200'; ctx.beginPath(); ctx.arc(x - ex + (eyes || 0), y - s * 0.07, s * 0.05, 0, 7); ctx.arc(x + ex + (eyes || 0), y - s * 0.07, s * 0.05, 0, 7); ctx.fill();
  }
  const FALL = {
    player(x, y, s, flip) {
      const f = flip ? -1 : 1;
      ctx.fillStyle = '#ff8fb8'; ctx.beginPath(); ctx.ellipse(x - s * 0.22 * f, y - s * 0.36, s * 0.12, s * 0.17, -0.5 * f, 0, 7); ctx.ellipse(x + s * 0.22 * f, y - s * 0.36, s * 0.12, s * 0.17, 0.5 * f, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y, s * 0.46, s * 0.42, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffb3cd'; ctx.beginPath(); ctx.ellipse(x + s * 0.12 * f, y + s * 0.08, s * 0.2, s * 0.15, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#b34a73'; ctx.beginPath(); ctx.arc(x + s * 0.07 * f, y + s * 0.08, s * 0.025, 0, 7); ctx.arc(x + s * 0.17 * f, y + s * 0.08, s * 0.025, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a0d1a'; ctx.beginPath(); ctx.arc(x - s * 0.04 * f, y - s * 0.1, s * 0.05, 0, 7); ctx.arc(x + s * 0.22 * f, y - s * 0.1, s * 0.05, 0, 7); ctx.fill();
    },
    'enemy-rat'(x, y, s) { blob(x, y, s, '#8a8a9a'); ctx.fillStyle = '#d9a0a0'; ctx.beginPath(); ctx.arc(x - s * 0.3, y - s * 0.34, s * 0.12, 0, 7); ctx.arc(x + s * 0.3, y - s * 0.34, s * 0.12, 0, 7); ctx.fill(); },
    'enemy-bat'(x, y, s, f, t) { const w = Math.sin(t * 14) * 0.25; ctx.fillStyle = '#6a3fa0'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - s * 0.55, y - s * (0.25 + w)); ctx.lineTo(x - s * 0.3, y + s * 0.15); ctx.moveTo(x, y); ctx.lineTo(x + s * 0.55, y - s * (0.25 + w)); ctx.lineTo(x + s * 0.3, y + s * 0.15); ctx.fill(); blob(x, y, s * 0.7, '#8e5cc8'); },
    'enemy-boar'(x, y, s) { blob(x, y, s, '#7a5230'); ctx.fillStyle = '#f4efe0'; ctx.beginPath(); ctx.moveTo(x - s * 0.2, y + s * 0.15); ctx.lineTo(x - s * 0.3, y + s * 0.34); ctx.lineTo(x - s * 0.1, y + s * 0.2); ctx.moveTo(x + s * 0.2, y + s * 0.15); ctx.lineTo(x + s * 0.3, y + s * 0.34); ctx.lineTo(x + s * 0.1, y + s * 0.2); ctx.fill(); },
    'enemy-wizard'(x, y, s) { blob(x, y + s * 0.05, s * 0.9, '#4a62b8'); ctx.fillStyle = '#2e3d80'; ctx.beginPath(); ctx.moveTo(x - s * 0.3, y - s * 0.28); ctx.lineTo(x, y - s * 0.62); ctx.lineTo(x + s * 0.3, y - s * 0.28); ctx.fill(); },
    'enemy-brute'(x, y, s) { blob(x, y, s, '#8a1f2c'); ctx.fillStyle = '#f4efe0'; ctx.beginPath(); ctx.moveTo(x - s * 0.3, y - s * 0.3); ctx.lineTo(x - s * 0.45, y - s * 0.56); ctx.lineTo(x - s * 0.12, y - s * 0.38); ctx.moveTo(x + s * 0.3, y - s * 0.3); ctx.lineTo(x + s * 0.45, y - s * 0.56); ctx.lineTo(x + s * 0.12, y - s * 0.38); ctx.fill(); },
    'enemy-charger'(x, y, s) { blob(x, y, s, '#c2552b'); ctx.fillStyle = '#f4efe0'; ctx.beginPath(); ctx.moveTo(x - s * 0.22, y + s * 0.12); ctx.lineTo(x - s * 0.36, y + s * 0.3); ctx.lineTo(x - s * 0.08, y + s * 0.18); ctx.moveTo(x + s * 0.22, y + s * 0.12); ctx.lineTo(x + s * 0.36, y + s * 0.3); ctx.lineTo(x + s * 0.08, y + s * 0.18); ctx.fill(); ctx.fillStyle = '#ffb347'; ctx.fillRect(x - s * 0.4, y - s * 0.34, s * 0.8, s * 0.09); },
    barrel(x, y, s) { ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.36, s * 0.44, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#4a2f14'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, y - s * 0.16, s * 0.34, s * 0.1, 0, 0, 7); ctx.ellipse(x, y + s * 0.16, s * 0.34, s * 0.1, 0, 0, 7); ctx.stroke(); ctx.fillStyle = '#ffd24a'; ctx.font = `bold ${Math.round(s * 0.34)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', x, y); },
    chest(x, y, s) { ctx.fillStyle = '#b8791f'; ctx.fillRect(x - s * 0.4, y - s * 0.12, s * 0.8, s * 0.42); ctx.fillStyle = '#e0a02e'; ctx.beginPath(); ctx.ellipse(x, y - s * 0.12, s * 0.4, s * 0.24, 0, Math.PI, 0); ctx.fill(); ctx.fillStyle = '#5a3a0c'; ctx.fillRect(x - s * 0.05, y - s * 0.12, s * 0.1, s * 0.2); ctx.fillStyle = '#fff3a0'; ctx.fillRect(x - s * 0.03, y - s * 0.04, s * 0.06, s * 0.08); },
    boss(x, y, s) { blob(x, y, s, '#5a1630'); ctx.fillStyle = '#f2c94c'; ctx.beginPath(); const c = y - s * 0.4; ctx.moveTo(x - s * 0.25, c); ctx.lineTo(x - s * 0.28, c - s * 0.2); ctx.lineTo(x - s * 0.1, c - s * 0.08); ctx.lineTo(x, c - s * 0.24); ctx.lineTo(x + s * 0.1, c - s * 0.08); ctx.lineTo(x + s * 0.28, c - s * 0.2); ctx.lineTo(x + s * 0.25, c); ctx.fill(); ctx.fillStyle = '#ffd0d0'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.12, s * 0.2, s * 0.12, 0, 0, 7); ctx.fill(); },
    'orbit-horseshoe'(x, y, s, f, t, a) { ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.strokeStyle = '#d7dbe6'; ctx.lineWidth = s * 0.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, s * 0.32, Math.PI * 0.15, Math.PI * 0.85, true); ctx.stroke(); ctx.restore(); },
    'orbit-ham'(x, y, s, f, t, a) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = '#e8f0e0'; ctx.fillRect(-s * 0.42, -s * 0.06, s * 0.3, s * 0.12); ctx.fillStyle = '#c4574d'; ctx.beginPath(); ctx.ellipse(s * 0.06, 0, s * 0.32, s * 0.24, 0, 0, 7); ctx.fill(); ctx.restore(); },
    'proj-acorn'(x, y, s) { ctx.fillStyle = '#b67a3b'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.08, s * 0.28, s * 0.36, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#6e4420'; ctx.fillRect(x - s * 0.34, y - s * 0.3, s * 0.68, s * 0.22); },
    'proj-enemy'(x, y, s) { ctx.fillStyle = '#ff5a6e'; ctx.beginPath(); ctx.arc(x, y, s * 0.4, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, s * 0.16, 0, 7); ctx.fill(); },
    'proj-boss'(x, y, s) { ctx.fillStyle = '#ff9a2e'; ctx.beginPath(); ctx.arc(x, y, s * 0.44, 0, 7); ctx.fill(); ctx.fillStyle = '#fff3c0'; ctx.beginPath(); ctx.arc(x, y, s * 0.18, 0, 7); ctx.fill(); },
    gem(x, y, s) { ctx.fillStyle = '#4bd2ff'; ctx.beginPath(); ctx.moveTo(x, y - s * 0.5); ctx.lineTo(x + s * 0.38, y); ctx.lineTo(x, y + s * 0.5); ctx.lineTo(x - s * 0.38, y); ctx.fill(); ctx.fillStyle = '#d6f6ff'; ctx.beginPath(); ctx.moveTo(x, y - s * 0.5); ctx.lineTo(x + s * 0.12, y - s * 0.08); ctx.lineTo(x - s * 0.18, y); ctx.fill(); },
  };
  function draw(name, x, y, size, flip, t, a) {
    if (sprite(name, x, y, size, flip, t)) return;
    (FALL[name] || FALL['enemy-rat'])(x, y, size, flip, t || 0, a || 0);
  }

  // ---------------- Estado ----------------
  let S = null, run = null, me = null, last = 0, acc = 0, mode = 'loading', cam = { x: 0, y: 0 }, shake = 0, tAnim = 0, finishing = false;
  const keys = {}, joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };

  // ---------------- Pantallas ----------------
  const ovl = $('ovl'), screen = $('screen'), hud = $('hud');
  function show(html, wide) { screen.className = 'card' + (wide ? ' wide' : ''); screen.innerHTML = html; ovl.hidden = false; }
  const hide = () => { ovl.hidden = true; };
  const chip = (k, v) => `<span class="chip">${k}: <b>${v}</b></span>`;

  function menuScreen() {
    mode = 'menu'; hud.hidden = true;
    if (!me) return show(`<h1>🐷 ${TX.title}</h1><p class="err">${esc(TX.needLogin)}</p>`);
    const r = me.reward;
    const why = me.rewardedNext ? `<span class="tag">${TX.rewardedRun}</span>` : `<span class="tag no">${TX.practice}</span><p>${me.runsLeft <= 0 ? TX.noRuns : me.capLeft <= 0 ? TX.noCap : TX.noFunds}</p>`;
    show(`<h1>🐷 ${TX.title}</h1><p>${TX.sub}</p>
      <div class="row">${chip(TX.bal, '🪙 ' + fmt(me.balance))}${chip(TX.fee, '🪙 ' + fmt(me.fee))}${chip(TX.runs, `${me.runsToday}/${me.dailyRuns}`)}${chip(TX.cap, `${fmt(me.earnedToday)}/${fmt(me.dailyCap)}`)}</div>
      <div>${why}</div>
      <div class="row">${chip(TX.perWave, r.perWave.join(' · '))}${chip(TX.perKill, `${r.perKill} (max ${r.killCap})`)}${chip(TX.boss, '+' + fmt(r.boss))}</div>
      <p>${TX.howto}</p><p>${TX.zoneNote} ${TX.evHow}</p>
      <button class="main" id="goBtn">${TX.start}</button> ${window.top !== window ? '' : `<a class="main alt" href="/app/?tab=arcade">${TX.back}</a>`}`);
    $('goBtn').onclick = beginRun;
  }

  async function beginRun() {
    const b = $('goBtn'); if (b) b.disabled = true;
    try {
      run = await api('/start', {});
      startGame(run.seed);
    } catch (e) {
      if (e.status === 401) { me = null; return menuScreen(); }
      const msg = e.code === 'busy' ? TX.busy : e.code === 'funds' ? TX.noFunds : TX.err;
      show(`<h2 class="err">${esc(msg)}</h2><button class="main" id="bk">${TX.menu}</button>`);
      $('bk').onclick = refreshMenu;
    }
  }
  async function refreshMenu() { try { me = await api('/me'); } catch (e) { me = null; } menuScreen(); }

  function startGame(seed) {
    S = E.create(seed); cam = { x: 0, y: 0 }; acc = 0; finishing = false; lastBanner = ''; lastEvBanner = ''; lastWaveSeen = 1; zonePulse = 0;
    mode = 'playing'; hide(); hud.hidden = false; last = performance.now();
    renderInv();
  }

  // ---------------- Mejoras ----------------
  function upgradeScreen() {
    mode = 'levelup';
    const cards = S.choices.map((c, i) => {
      let ic, nm, ds, lv;
      if (c.t === 'heal') { ic = '🍖'; nm = TX.heal; ds = TX.healD; lv = ''; }
      else if (c.t === 'weapon') { ic = C.WEAPONS[c.id].icon; nm = TX['w_' + c.id][0]; lv = `${TX.lvl} ${c.lvl}`; ds = c.lvl === 1 ? TX['w_' + c.id][1] : TX.up[c.id][c.lvl - 2]; }
      else { ic = C.PASSIVES[c.id].icon; nm = TX['p_' + c.id][0]; lv = `${TX.lvl} ${c.lvl}`; ds = TX['p_' + c.id][1]; }
      return `<button class="up" data-i="${i}"><div class="ic">${ic}</div><div class="nm">${esc(nm)}</div><div class="lv">${lv}</div><div class="ds">${esc(ds)}</div><div class="key">[${i + 1}]</div></button>`;
    }).join('');
    show(`<h2>${S.chestPick ? '🎁 ' + TX.chestGot : '⭐ ' + TX.pick}</h2><div class="cards">${cards}</div>`, true);
    screen.querySelectorAll('.up').forEach((b) => { b.onclick = () => pickUpgrade(Number(b.dataset.i)); });
    screen.querySelector('.up').focus();
  }
  function pickUpgrade(i) {
    if (mode !== 'levelup') return;
    if (!E.choose(S, i)) return;
    renderInv();
    if (S.status === 'levelup') upgradeScreen(); else { mode = 'playing'; hide(); last = performance.now(); acc = 0; }
  }
  function renderInv() {
    const out = [];
    for (const id of Object.keys(S.weapons)) out.push(`<span>${C.WEAPONS[id].icon}<small>${S.weapons[id]}</small></span>`);
    for (const id of Object.keys(S.passives)) out.push(`<span>${C.PASSIVES[id].icon}<small>${S.passives[id]}</small></span>`);
    $('inv').innerHTML = out.join('');
  }

  // ---------------- Pausa ----------------
  function pause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    show(`<h2>⏸ ${TX.pause}</h2><button class="main" id="rs">${TX.resume}</button><button class="main alt" id="qt">${TX.quit}</button>`);
    $('rs').onclick = resume; $('qt').onclick = () => { S.status = 'dead'; resume(); };
  }
  function resume() { if (mode !== 'paused') return; mode = 'playing'; hide(); last = performance.now(); acc = 0; }
  $('pauseBtn').onclick = pause;
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ---------------- Fin de partida ----------------
  async function endGame() {
    if (finishing) return; finishing = true; mode = 'ending';
    const result = E.result(S), won = S.status === 'won';
    show(`<h1>${won ? '🏆 ' + TX.win : '💀 ' + TX.lose}</h1><p>${TX.sending}</p>`);
    await submit(result, won);
  }
  async function submit(result, won) {
    try {
      const r = await api('/finish', { result });
      const x = r.run, res = x.result;
      const money = x.rewarded
        ? `<div class="big">+${fmt(x.payout)} 🪙</div><p>${TX.gross}: ${fmt(x.gross)}${x.capped ? ` · ${TX.capped}` : ''} · ${TX.fee2}: ${fmt(x.fee)}</p>`
        : `<p>${TX.noreward}</p>`;
      show(`<h1>${won ? '🏆 ' + TX.win : '💀 ' + TX.lose}</h1>${money}
        <div class="row">${chip(TX.cleared, `${res.cleared}/5`)}${chip(TX.kills, fmt(res.kills))}${chip(TX.time, mmss(res.timeMs / 1000))}${chip(TX.lvl, res.level)}</div>
        <button class="main" id="again">${TX.retry}</button><button class="main alt" id="mn">${TX.menu}</button>`);
      $('again').onclick = async () => { await refreshMenuQuiet(); beginRun(); };
      $('mn').onclick = refreshMenu;
    } catch (e) {
      if (e.code === 'invalid') { show(`<h2 class="err">${TX.invalid}</h2>${e.refunded ? `<p>${TX.refunded}</p>` : ''}<button class="main" id="mn">${TX.menu}</button>`); $('mn').onclick = refreshMenu; return; }
      show(`<h2 class="err">${e.status === 401 ? TX.needLogin : TX.err}</h2><button class="main" id="rt">${TX.retryFin}</button><button class="main alt" id="mn">${TX.menu}</button>`);
      $('rt').onclick = () => submit(result, won); $('mn').onclick = refreshMenu;
    }
  }
  async function refreshMenuQuiet() { try { me = await api('/me'); } catch (e) { /* se reintenta al empezar */ } }

  // ---------------- Entrada: teclado y joystick táctil ----------------
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) && mode !== 'menu') e.preventDefault();
    if (mode === 'levelup' && ['1', '2', '3'].includes(k)) return pickUpgrade(Number(k) - 1);
    if (k === 'escape' || k === 'p') return mode === 'paused' ? resume() : pause();
    keys[k] = true;
  });
  addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  const stage = $('stage'), joyEl = $('joy'), knob = $('knob');
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || mode !== 'playing' || joy.id !== null || e.target.closest('button')) return;
    const r = stage.getBoundingClientRect();
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    joyEl.style.left = e.clientX - r.left + 'px'; joyEl.style.top = e.clientY - r.top + 'px'; joyEl.hidden = false; knob.style.transform = 'translate(0,0)';
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const m = 55, d = Math.hypot(dx, dy);
    if (d > m) { dx = (dx / d) * m; dy = (dy / d) * m; }
    joy.x = dx / m; joy.y = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`;
  });
  const endJoy = (e) => { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; joyEl.hidden = true; };
  stage.addEventListener('pointerup', endJoy); stage.addEventListener('pointercancel', endJoy);

  function readInput() {
    let x = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    let y = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
    if (joy.id !== null) { x += joy.x; y += joy.y; }
    return { x, y };
  }

  // ---------------- Dibujo ----------------
  const ENEMY_SPRITE = { rat: 'enemy-rat', bat: 'enemy-bat', boar: 'enemy-boar', wizard: 'enemy-wizard', brute: 'enemy-brute', charger: 'enemy-charger' };
  let zonePulse = 0, lastWaveSeen = 1;
  let lastBanner = '', lastEvBanner = '';
  function drawWorld() {
    const w = S.wave <= C.WAVES.length ? C.WAVES[S.wave - 1] : C.BOSS_STAGE;
    ctx.fillStyle = w.bg; ctx.fillRect(-30, -30, W + 60, H + 60);
    if (IMG.bg) { if (!bgPattern) bgPattern = ctx.createPattern(IMG.bg, 'repeat'); ctx.save(); ctx.translate(-((cam.x % IMG.bg.width) + IMG.bg.width) % IMG.bg.width, -((cam.y % IMG.bg.height) + IMG.bg.height) % IMG.bg.height); ctx.fillStyle = bgPattern; ctx.fillRect(0, 0, W + IMG.bg.width, H + IMG.bg.height); ctx.restore(); }
    else {
      const g = 96, ox = -(((cam.x % g) + g) % g), oy = -(((cam.y % g) + g) % g);
      ctx.strokeStyle = '#ffffff10'; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = ox; x < W; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = oy; y < H; y += g) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
  }
  const sx = (x) => x - cam.x + W / 2, sy = (y) => y - cam.y + H / 2;
  // Zona segura: el exterior se oscurece en rojo, el borde pulsa y una flecha junto al Piggy apunta al centro cuando estás cerca del borde o fuera.
  function drawZone() {
    const cx = sx(0), cy = sy(0), r = S.zoneR, near = Math.hypot(S.p.x, S.p.y) > r - C.ZONE.warn;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, r, 0, Math.PI * 2, true); ctx.clip('evenodd');
    ctx.fillStyle = S.outside ? `rgba(150,0,25,${0.38 + 0.08 * Math.sin(tAnim * 9)})` : 'rgba(110,0,30,0.32)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,40,70,.10)'; const g = 64; ctx.beginPath(); for (let i = -H; i < W + H; i += g) { ctx.moveTo(i, 0); ctx.lineTo(i - H, H); } ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,40,70,.10)'; ctx.stroke();
    ctx.restore();
    const kz = S.wave <= C.WAVES.length ? Math.min(1, S.waveT / C.WAVES[S.wave - 1].dur) : 1; // cuanto más avanza la oleada, más "caliente" el borde
    for (let i = 0; i < 3 && zonePulse > 0; i++) { const q = zonePulse / 1.4; ctx.strokeStyle = `rgba(255,90,90,${0.5 * q})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cy, r + 40 + (140 + i * 45) * q, 0, Math.PI * 2); ctx.stroke(); }
    ctx.lineWidth = near ? 7 : 3 + 3 * kz; ctx.strokeStyle = near ? `rgba(255,80,100,${0.75 + 0.25 * Math.sin(tAnim * 8)})` : `rgba(255,${Math.round(255 - 150 * kz)},${Math.round(255 - 185 * kz)},${0.55 + 0.25 * kz * Math.abs(Math.sin(tAnim * (3 + 6 * kz)))})`; ctx.setLineDash([22, 14]); ctx.lineDashOffset = -tAnim * 40;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  function drawZoneArrow() {
    const p = S.p, d = Math.hypot(p.x, p.y); if (d < S.zoneR - C.ZONE.warn) return;
    const a = Math.atan2(-p.y, -p.x), px = sx(p.x), py = sy(p.y), bx = px + Math.cos(a) * 78, by = py + Math.sin(a) * 78, pulse = 1 + 0.12 * Math.sin(tAnim * 10);
    ctx.save(); ctx.translate(bx, by); ctx.rotate(a); ctx.scale(pulse, pulse);
    ctx.fillStyle = S.outside ? '#ff3b55' : '#ffd24a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-10, -20); ctx.lineTo(-2, 0); ctx.lineTo(-10, 20); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
  }
  function drawFog() {
    const vis = S.mods.fog; if (!vis) return;
    const x = sx(S.p.x), y = sy(S.p.y), g = ctx.createRadialGradient(x, y, vis * 0.55, x, y, vis * 1.15);
    g.addColorStop(0, 'rgba(18,14,30,0)'); g.addColorStop(1, 'rgba(18,14,30,.97)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  function render() {
    const sk = Math.min(16, S.shake || 0);
    ctx.save(); if (sk > 0.2) ctx.translate((Math.random() - 0.5) * 2 * sk, (Math.random() - 0.5) * 2 * sk);
    drawWorld();
    const p = S.p;
    for (const g of S.gems) { const x = sx(g.x), y = sy(g.y); if (x > -20 && x < W + 20 && y > -20 && y < H + 20) draw('gem', x, y, C.GEM.draw + (g.v >= 4 ? 8 : 0), false, tAnim); }
    // telegrafía de la embestida del jefe
    const b = S.boss;
    if (b && b.dash && b.dash.state === 'tele') { ctx.strokeStyle = `rgba(255,60,60,${0.35 + 0.35 * Math.sin(tAnim * 30)})`; ctx.lineWidth = 36; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sx(b.x), sy(b.y)); ctx.lineTo(sx(b.x) + Math.cos(b.dash.a) * 520, sy(b.y) + Math.sin(b.dash.a) * 520); ctx.stroke(); }
    drawZone();
    for (const f of S.fx) {
      if (f.k === 'ring') { const k = 1 - f.t / f.max; ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), f.r * (0.3 + 0.7 * k), 0, 7); ctx.stroke(); }
      else if (f.k === 'pop') { const k = 1 - f.t / f.max; ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), 8 + 26 * k, 0, 7); ctx.stroke(); }
      else if (f.k === 'blast') { const k = 1 - f.t / f.max, r = f.r * (0.35 + 0.65 * k); ctx.fillStyle = f.kind === 'bomb' ? `rgba(255,150,40,${0.55 * (1 - k)})` : `rgba(255,90,200,${0.45 * (1 - k)})`; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), r, 0, 7); ctx.fill(); ctx.strokeStyle = `rgba(255,240,200,${1 - k})`; ctx.lineWidth = 5; ctx.stroke(); }
      else if (f.k === 'lvl') { const k = 1 - f.t / f.max; ctx.strokeStyle = `rgba(255,215,80,${1 - k})`; ctx.lineWidth = 8 * (1 - k) + 2; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), 30 + 170 * k, 0, 7); ctx.stroke(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 + k * 2, d = 40 + 140 * k; ctx.fillStyle = `rgba(255,240,150,${1 - k})`; ctx.fillRect(sx(f.x) + Math.cos(a) * d - 3, sy(f.y) + Math.sin(a) * d - 3, 6, 6); } }
      else if (f.k === 'heal') { const k = 1 - f.t / f.max; ctx.fillStyle = `rgba(120,255,170,${1 - k})`; ctx.font = 'bold 28px system-ui'; ctx.textAlign = 'center'; ctx.fillText('+', sx(f.x), sy(f.y) - 40 - 40 * k); }
      else if (f.k === 'boom') { const k = 1 - f.t / f.max; ctx.fillStyle = `rgba(255,220,120,${1 - k})`; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), 40 + 260 * k, 0, 7); ctx.fill(); }
    }
    for (const pr of S.props) { const x = sx(pr.x), y = sy(pr.y); if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue; if (pr.flash > 0) ctx.globalAlpha = 0.6; if (pr.t < 6 && Math.floor(tAnim * 8) % 2) ctx.globalAlpha = 0.35; draw('barrel', x, y, C.BARREL.draw, false, tAnim); ctx.globalAlpha = 1; }
    for (const c of S.chests) {
      const x = sx(c.x), y = sy(c.y) + Math.sin(tAnim * 4) * 4, vis = x > 20 && x < W - 20 && y > 20 && y < H - 20;
      if (vis) { if (c.t < 6 && Math.floor(tAnim * 8) % 2) ctx.globalAlpha = 0.4; const g = ctx.createRadialGradient(x, y, 4, x, y, 60); g.addColorStop(0, 'rgba(255,225,110,.55)'); g.addColorStop(1, 'rgba(255,225,110,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 60, 0, 7); ctx.fill(); draw('chest', x, y, C.CHEST.draw, false, tAnim); ctx.globalAlpha = 1; }
      else { const a = Math.atan2(y - H / 2, x - W / 2), ex = W / 2 + Math.cos(a) * (W / 2 - 34), ey = H / 2 + Math.sin(a) * (H / 2 - 34); ctx.save(); ctx.translate(Math.max(34, Math.min(W - 34, ex)), Math.max(34, Math.min(H - 34, ey))); ctx.rotate(a); ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -13); ctx.lineTo(-10, 13); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore(); }
    }
    const list = S.enemies.slice().sort((a, c) => a.y - c.y);
    for (const e of list) {
      const x = sx(e.x), y = sy(e.y); if (x < -150 || x > W + 150 || y < -150 || y > H + 150) continue;
      if (e.flash > 0) ctx.globalAlpha = 0.55;
      if (e.chg && e.chg.state === 'tele') { ctx.strokeStyle = `rgba(255,70,70,${0.45 + 0.4 * Math.sin(tAnim * 40)})`; ctx.lineWidth = 12; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(e.chg.a) * 300, y + Math.sin(e.chg.a) * 300); ctx.stroke(); ctx.fillStyle = '#ff4a4a'; ctx.font = 'bold 26px system-ui'; ctx.textAlign = 'center'; ctx.fillText('!', x, y - e.draw * 0.6); }
      draw(e.boss ? 'boss' : ENEMY_SPRITE[e.type], x, y, e.draw, e.face < 0, tAnim + e.wob);
      ctx.globalAlpha = 1;
      if (!e.boss && e.type === 'brute') { ctx.fillStyle = '#000a'; ctx.fillRect(x - 24, y - e.draw * 0.6, 48, 5); ctx.fillStyle = '#ff5a6e'; ctx.fillRect(x - 24, y - e.draw * 0.6, 48 * Math.max(0, e.hp / e.maxHp), 5); }
    }
    // Piggy: parpadea mientras es invulnerable
    if (!(p.inv > 0 && Math.floor(tAnim * 20) % 2)) { PIG_MOVING = !!p.moving; draw('player', sx(p.x), sy(p.y), C.PLAYER.draw, p.face < 0, tAnim); }
    for (const o of S.orbs || []) draw('orbit-' + o.id, sx(o.x), sy(o.y), o.id === 'horseshoe' ? C.ORBIT.drawInner : C.ORBIT.drawOuter, false, tAnim, o.a);
    for (const s of S.shots) draw('proj-acorn', sx(s.x), sy(s.y), C.PROJ.draw, false, tAnim);
    for (const s of S.eshots) draw(s.r >= 10 && s.dmg >= 9 && S.boss ? 'proj-boss' : 'proj-enemy', sx(s.x), sy(s.y), C.PROJ.draw + 2, false, tAnim);
    if (p.shield > 0) { ctx.strokeStyle = `rgba(110,193,255,${0.6 + 0.3 * Math.sin(tAnim * 8)})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 46, 0, 7); ctx.stroke(); }
    ctx.restore();
    const cur = S.ev.cur;
    if (cur) { // tinte de pantalla según el evento
      if (cur.id === 'heal') { ctx.fillStyle = 'rgba(66,215,125,.10)'; ctx.fillRect(0, 0, W, H); for (let i = 0; i < 14; i++) { const x = (i * 97 + (tAnim * 60 * (1 + (i % 3) * 0.4))) % W, y = (tAnim * 140 + i * 83) % H; ctx.fillStyle = 'rgba(120,255,170,.8)'; ctx.fillRect(x - 1, y, 3, 11); ctx.fillRect(x - 5, y + 4, 11, 3); } }
      else if (cur.id === 'frenzy') { ctx.strokeStyle = `rgba(255,220,80,${0.35 + 0.15 * Math.sin(tAnim * 12)})`; ctx.lineWidth = 14; ctx.strokeRect(7, 7, W - 14, H - 14); }
      else if (cur.id === 'xp2') { ctx.fillStyle = 'rgba(110,193,255,.07)'; ctx.fillRect(0, 0, W, H); }
      else if (cur.id === 'rage') { const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.9); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(255,30,30,${0.28 + 0.1 * Math.sin(tAnim * 9)})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      else if (cur.id === 'heavy') { ctx.fillStyle = 'rgba(90,70,40,.12)'; ctx.fillRect(0, 0, W, H); }
      else if (cur.id === 'ambush' && S.ev.amb && S.ev.amb.delay > 0) { ctx.fillStyle = `rgba(255,40,60,${0.10 + 0.08 * Math.sin(tAnim * 14)})`; ctx.fillRect(0, 0, W, H); }
    }
    drawFog(); drawZoneArrow();
    if (S.flash && S.flash.t > 0) { ctx.fillStyle = `rgba(${S.flash.c},${Math.min(0.3, (S.flash.t / S.flash.max) * 0.3)})`; ctx.fillRect(0, 0, W, H); }
    if (S.zoneFlash > 0) { ctx.fillStyle = `rgba(255,0,40,${S.zoneFlash * 0.8})`; ctx.fillRect(0, 0, W, H); }
    if (p.hurtT > 0) { ctx.fillStyle = `rgba(255,0,40,${p.hurtT * 0.9})`; ctx.fillRect(0, 0, W, H); }
    if (p.hp < p.maxHp * 0.3) { const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.85); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(180,0,30,${0.35 + 0.15 * Math.sin(tAnim * 6)})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  }

  const BANNERS = (id) => {
    if (id.startsWith('wave:')) { const n = Number(id.slice(5)); return `${TX.waveN} ${n}<br><small style="font-size:.5em">${waveName(n)}</small>${n > 1 ? `<br><small style="font-size:.4em;color:#ff9aa8">⭕ ${TX.zoneCloses}</small>` : ''}`; }
    if (id.startsWith('burst:')) return id === 'burst:line' ? TX.stampede : TX.pincer;
    if (id.startsWith('ring:')) return TX.ring; if (id === 'elite') return TX.elite; if (id === 'boss') return TX.bossB; if (id === 'phase:2') return TX.ph2; if (id === 'phase:3') return TX.ph3; return '';
  };
  function updateHud() {
    const p = S.p, w = S.wave <= C.WAVES.length ? S.wave : 0;
    $('hpBar').style.width = Math.max(0, (p.hp / p.maxHp) * 100) + '%'; $('hpTxt').textContent = `${Math.max(0, Math.ceil(p.hp))}/${p.maxHp}`;
    $('xpBar').style.width = Math.min(100, (S.xp / S.need) * 100) + '%';
    $('lvl').textContent = `${TX.lvl} ${S.level}`; $('timer').textContent = mmss(S.t);
    $('wave').textContent = w ? `${TX.waveN} ${w}/5` : '☠ ' + TX.bossHp; $('kills').textContent = `💀 ${S.kills}`;
    const b = S.boss; $('bossWrap').hidden = !b;
    if (b) { $('bossName').textContent = `${TX.bossHp} · ${b.phase}/3`; $('bossBar').style.width = Math.max(0, (b.hp / b.maxHp) * 100) + '%'; }
    const cur = S.ev.cur, ec = $('evChip'); ec.hidden = !cur;
    if (cur) { const T = TX.ev[cur.id]; ec.className = cur.good ? 'good' : 'bad'; $('evIc').textContent = C.EVENTS.types[cur.id].icon + ' '; $('evNm').textContent = `${T[0].replace(/[¡!]/g, '')} · ${Math.ceil(cur.t)}s`; $('evBar').style.width = Math.max(0, (cur.t / cur.max) * 100) + '%'; }
    const eb = $('evBanner'), wantEv = S.evBanner.t > 0 ? S.evBanner.id : '';
    if (wantEv !== lastEvBanner) { lastEvBanner = wantEv; eb.hidden = !wantEv; if (wantEv === 'surge') { eb.className = 'bad'; eb.innerHTML = `🔥 ${TX.surge}`; eb.style.animation = 'none'; void eb.offsetWidth; eb.style.animation = ''; } else if (wantEv) { const id = wantEv.slice(3), T = TX.ev[id]; eb.className = C.EVENTS.types[id].good ? 'good' : 'bad'; eb.innerHTML = `${C.EVENTS.types[id].icon} ${T[0]}<small>${T[1]}</small>`; eb.style.animation = 'none'; void eb.offsetWidth; eb.style.animation = ''; } }
    const zw = $('zoneWarn'); zw.hidden = !S.outside; if (S.outside) zw.textContent = TX.zoneOut;
    const bn = $('banner'), want = S.banner.t > 0 ? S.banner.id : '';
    if (want !== lastBanner) { lastBanner = want; bn.hidden = !want; if (want) { bn.innerHTML = BANNERS(want); bn.style.animation = 'none'; void bn.offsetWidth; bn.style.animation = ''; } }
  }

  // ---------------- Bucle ----------------
  function frame(now) {
    requestAnimationFrame(frame);
    if (!S || mode === 'loading') return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; tAnim += dt; zonePulse = Math.max(0, zonePulse - dt);
    if (S.wave !== lastWaveSeen) { lastWaveSeen = S.wave; if (S.wave > 1) zonePulse = 1.4; }
    if (mode === 'menu') { render(); return; } // portada: escena quieta de fondo
    if (mode === 'playing') {
      acc += dt; let n = 0; const inp = readInput();
      while (acc >= 1 / 60 && n++ < 6) { E.step(S, 1 / 60, inp); acc -= 1 / 60; if (S.status !== 'play') break; }
      cam.x += (S.p.x - cam.x) * Math.min(1, dt * 10); cam.y += (S.p.y - cam.y) * Math.min(1, dt * 10);
      if (S.status === 'levelup') upgradeScreen(); else if (S.status === 'won' || S.status === 'dead') endGame();
    }
    render(); if (!hud.hidden) updateHud();
  }

  // ---------------- Arranque ----------------
  show(`<h1>🐷 ${TX.title}</h1><p>${TX.loading}</p>`);
  Promise.all([loadSprites(), api('/me').then((r) => { me = r; }).catch(() => { me = null; })]).then(() => {
    S = E.create(1); // fondo de portada
    menuScreen(); last = performance.now(); requestAnimationFrame(frame);
  });
  window.__sv = { get S() { return S; }, E, C, get mode() { return mode; } }; // útil para depurar en la consola
})();
