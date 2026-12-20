// Mini app unificada: pestañas Arcade · Piggy Survivor · Piggy Whales. Aquí NO se decide nada del juego:
// Arcade y Survivor se cargan tal cual (iframes de /arcade/ y /survivor/, con su propia validación) y Whales solo muestra datos del servidor.
(function () {
  'use strict';
  var es = /^es/i.test(navigator.language || '');
  var TX = es ? {
    arcade: 'Arcade', survivor: 'Survivor', whales: 'Whales', play: '▶ Jugar',
    arcadeT: '🎰 Piggy Arcade', arcadeD: 'Juegos de azar con tus Coinks: apuesta, arriesga y cobra a tiempo. El servidor valida cada jugada.',
    arcadeL: ['🚀 Piggy Crash: cobra antes de que el cerdito explote', '💣 Buscaminas: cada casilla segura sube el multiplicador', '🏆 Ranking del Arcade (mejor multiplicador y mayor ganancia)'],
    survivorT: '🐷 Piggy Survivor', survivorD: 'Sobrevive a las oleadas, sube de nivel, esquiva la zona que se cierra y derrota al Gran Verraco. Hasta 3 partidas con recompensa al día; entrada en Coinks.',
    survivorL: ['⚔️ Armas automáticas y mejoras al subir de nivel', '🌀 Zona segura que se cierra y eventos aleatorios', '🪙 Coinks por oleada, bajas y jefe (tope diario)'],
    whalesT: '🐋 Piggy Whales', whalesD: 'Liga de Ballenas del Chiquero: los jugadores con más Coinks ganados este mes. Es el mismo ranking que ves en Discord (solo lectura).',
    month: 'Temporada', you: 'Tu puesto', approx: '≈', coinks: 'Coinks', exp: 'exp.', empty: 'Aún no hay jugadores este mes.', loading: 'Cargando…',
    err: 'No se pudo cargar el ranking. Inténtalo de nuevo.', unavail: 'El ranking no está disponible ahora mismo.', page: 'Página',
    need: 'Abre la app con /arcade o /survivor en Discord (tu enlace personal caduca a la hora).', off: 'Este modo está desactivado.'
  } : {
    arcade: 'Arcade', survivor: 'Survivor', whales: 'Whales', play: '▶ Play',
    arcadeT: '🎰 Piggy Arcade', arcadeD: 'Casino-style games with your Coinks: bet, take risks and cash out in time. The server validates every move.',
    arcadeL: ['🚀 Piggy Crash: cash out before the piggy explodes', '💣 Mines: every safe tile raises the multiplier', '🏆 Arcade leaderboard (best multiplier and biggest win)'],
    survivorT: '🐷 Piggy Survivor', survivorD: 'Survive the waves, level up, outrun the closing zone and beat the Great Boar. Up to 3 rewarded runs per day; entry fee in Coinks.',
    survivorL: ['⚔️ Auto weapons and level-up upgrades', '🌀 Shrinking safe zone and random events', '🪙 Coinks per wave, kills and boss (daily cap)'],
    whalesT: '🐋 Piggy Whales', whalesD: 'The Pigsty Whales league: the players with the most Coinks earned this month. Same ranking as on Discord (read-only).',
    month: 'Season', you: 'Your rank', approx: '≈', coinks: 'Coinks', exp: 'exp.', empty: 'No players yet this month.', loading: 'Loading…',
    err: 'Could not load the leaderboard. Try again.', unavail: 'The leaderboard is not available right now.', page: 'Page',
    need: 'Open the app with /arcade or /survivor on Discord (your personal link expires after 1 hour).', off: 'This mode is disabled.'
  };
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Number(n).toLocaleString('en-US'); };
  var qs = new URLSearchParams(location.search);
  var pid = /^\d{1,6}$/.test(qs.get('p') || '') ? qs.get('p') : '';
  var TABS = ['arcade', 'survivor', 'whales'], ICON = { arcade: '🎰', survivor: '🐷', whales: '🐋' };
  var enabled = { arcade: true, survivor: true, whales: true }, cur = null, loaded = {}, wPage = 1;

  function api(path) {
    return fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; });
    });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var bar = $('tabs');
  TABS.forEach(function (t) {
    var b = el('button', '', ICON[t] + ' ' + TX[t]); b.type = 'button'; b.setAttribute('data-tab', t); b.setAttribute('role', 'tab');
    b.onclick = function () { show(t); }; bar.appendChild(b);
  });

  function show(t) {
    if (TABS.indexOf(t) < 0) t = 'arcade';
    cur = t;
    try { history.replaceState(null, '', '?tab=' + t + (pid ? '&p=' + pid : '')); } catch (e) { /* ignore */ }
    Array.prototype.forEach.call(bar.children, function (b) { b.className = b.getAttribute('data-tab') === t ? 'on' : ''; b.setAttribute('aria-selected', b.className === 'on'); });
    var isGame = t !== 'whales';
    $('whales').hidden = isGame;
    $('intro').hidden = true; $('game').hidden = true;
    if (!enabled[t]) { $('intro').hidden = false; $('iTitle').textContent = TX[t]; $('iDesc').textContent = TX.off; $('iList').textContent = ''; $('iPlay').hidden = true; $('game').hidden = true; return; }
    if (t === 'whales') { $('wTitle').textContent = TX.whalesT; $('wDesc').textContent = TX.whalesD; loadWhales(wPage); return; }
    // Juegos: descripción antes de jugar; después el iframe se queda cargado al cambiar de pestaña.
    var frame = $('frame');
    if (frame.getAttribute('data-for') === t) { $('game').hidden = false; return; }
    $('intro').hidden = false;
    $('iTitle').textContent = TX[t + 'T']; $('iDesc').textContent = TX[t + 'D'];
    var ul = $('iList'); ul.textContent = ''; TX[t + 'L'].forEach(function (x) { ul.appendChild(el('li', '', x)); });
    $('iPlay').hidden = false; $('iPlay').textContent = TX.play;
    $('iPlay').onclick = function () {
      frame.setAttribute('data-for', t);
      frame.src = t === 'arcade' ? '/arcade/' : '/survivor/' + (pid ? '?p=' + pid : '');
      $('intro').hidden = true; $('game').hidden = false;
    };
  }

  function loadWhales(page) {
    var msg = $('wMsg'); msg.textContent = TX.loading;
    api('/api/whales?page=' + page + '&size=10').then(function (j) {
      if (j.status === 401) return needLogin();
      if (!j.ok) { msg.textContent = j.status === 503 ? TX.unavail : TX.err; return; }
      msg.textContent = ''; wPage = j.page;
      var list = $('wList'); list.textContent = '';
      if (!j.rows.length) msg.textContent = TX.empty;
      j.rows.forEach(function (r) {
        var li = el('li', r.me ? 'mine' : '');
        li.appendChild(el('span', 'r', '#' + r.rank));
        if (r.avatar) { var im = el('img'); im.alt = ''; im.src = r.avatar; li.appendChild(im); } else li.appendChild(el('span', 'ph'));
        li.appendChild(el('span', 'n', r.name));
        var v = el('span', 'v', fmt(r.coinks)); v.appendChild(el('small', '', r.exp + ' ' + TX.exp)); li.appendChild(v);
        list.appendChild(li);
      });
      var me = $('wMe');
      if (j.me) { me.hidden = false; me.textContent = '🐋 ' + TX.month + ' ' + j.season + ' · ' + TX.you + ': ' + (j.me.approx ? TX.approx : '#') + j.me.rank + ' · ' + fmt(j.me.coinks) + ' ' + TX.coinks; } else me.hidden = true;
      $('wPage').textContent = TX.page + ' ' + j.page + '/' + j.pages;
      $('wPrev').disabled = j.page <= 1; $('wNext').disabled = j.page >= j.pages;
    }).catch(function () { msg.textContent = TX.err; });
  }
  $('wPrev').onclick = function () { loadWhales(Math.max(1, wPage - 1)); };
  $('wNext').onclick = function () { loadWhales(wPage + 1); };

  function needLogin() {
    ['intro', 'game', 'whales'].forEach(function (id) { $(id).hidden = true; });
    $('wallTx').textContent = TX.need; $('wall').hidden = false;
  }

  api('/api/app/me').then(function (j) {
    if (j.status === 401 || !j.ok) return needLogin();
    $('uname').textContent = j.name || '';
    if (j.avatar) { $('avatar').src = j.avatar; $('avatar').hidden = false; }
    if (j.tabs) enabled = j.tabs;
    var t = qs.get('tab');
    show(TABS.indexOf(t) >= 0 ? t : 'arcade');
  }).catch(needLogin);
})();
