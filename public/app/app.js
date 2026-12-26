// Mini app unificada: pestañas Arcade · Piggy Survivor · Piggy Whales. Aquí NO se decide nada del juego:
// Arcade y Survivor se cargan tal cual (iframes de /arcade/ y /survivor/, con su propia validación) y Whales solo muestra datos del servidor.
(function () {
  'use strict';
  var es = /^es/i.test(navigator.language || '');
  var TX = es ? {
    arcade: 'Arcade', survivor: 'Survivor', whales: 'Whales', lootbox: 'Lootbox', play: '▶ Jugar',
    lootboxT: '🎁 Lootbox Especial', lootboxD: 'Sorteo especial con bolsa de Coinks: compra tu ticket, mira el pozo crecer en vivo y descubre el Top 5. Los NFT y premios cripto se entregan manualmente.',
    lNone: 'No hay ninguna Lootbox Especial abierta ahora mismo. ¡Atento a los avisos en Discord!', lBase: 'Base', lEntries: 'Entradas', lTotal: 'Total', lLeft: 'Cierra en', lClosed: 'Cerrada', lFee: 'Entrada', lFree: 'Gratis', lPerTicket: '{p} 🪙 por ticket', lMax: 'Máx. {n} por persona', lOne: '1 por persona', lPlayers: '{p} jugadores · {t} tickets', lMine: 'Tus tickets', lPrizes: 'Premios (Top 5)', lBuy: '🎟️ Entrar', lBuyN: '🎟️ Comprar', lQty: 'Tickets', lDone: '✅ ¡Listo! Tienes {m} ticket(s).', lWon: '🏆 Resultado del sorteo', lReveal: '🎲 Revelando…', lSkip: 'Saltar', lReplay: '↻ Ver de nuevo', lAudit: 'Registro del sorteo (auditable)', lMethod: 'Método', lRoll: 'tirada {r} de {w} (tickets {a}–{b})', lYou: 'TÚ', lNoWin: 'Nadie participó.', lNft: 'NFT', lCrypto: 'Cripto', lStatus_open: 'Abierta', lStatus_drawn: 'Sorteada',
    e_closed: 'Esta lootbox ya no admite entradas.', e_funds: 'No tienes suficientes Coinks.', e_limit: 'Ya alcanzaste tu máximo de tickets.', e_qty: 'Cantidad no válida.', e_notFound: 'Lootbox no encontrada.', e_rate: 'Vas muy rápido, espera un momento.',
    arcadeT: '🎰 Piggy Arcade', arcadeD: 'Juegos de azar con tus Coinks: apuesta, arriesga y cobra a tiempo. El servidor valida cada jugada.',
    arcadeL: ['🚀 Piggy Crash: cobra antes de que el cerdito explote', '💣 Buscaminas: cada casilla segura sube el multiplicador', '🏆 Ranking del Arcade (mejor multiplicador y mayor ganancia)'],
    survivorT: '🐷 Piggy Survivor', survivorD: 'Sobrevive a las oleadas, sube de nivel, esquiva la zona que se cierra y derrota al Gran Verraco. Hasta 3 partidas con recompensa al día; entrada en Coinks.',
    survivorL: ['⚔️ Armas automáticas y mejoras al subir de nivel', '🌀 Zona segura que se cierra y eventos aleatorios', '🪙 Coinks por oleada, bajas y jefe (tope diario)'],
    whalesT: '🐋 Piggy Whales', whalesD: 'Liga de Ballenas del Chiquero: los jugadores con más Coinks ganados este mes. Es el mismo ranking que ves en Discord (solo lectura).',
    month: 'Temporada', you: 'Tu puesto', approx: '≈', coinks: 'Coinks', exp: 'exp.', empty: 'Aún no hay jugadores este mes.', loading: 'Cargando…',
    err: 'No se pudo cargar el ranking. Inténtalo de nuevo.', unavail: 'El ranking no está disponible ahora mismo.', page: 'Página',
    need: 'Abre la app con /arcade o /survivor en Discord (tu enlace personal caduca a la hora).', off: 'Este modo está desactivado.'
  } : {
    arcade: 'Arcade', survivor: 'Survivor', whales: 'Whales', lootbox: 'Lootbox', play: '▶ Play',
    lootboxT: '🎁 Special Lootbox', lootboxD: 'Special draw with a Coinks pool: buy your ticket, watch the pool grow live and discover the Top 5. NFT and crypto prizes are delivered manually.',
    lNone: 'There is no open Special Lootbox right now. Watch the notices on Discord!', lBase: 'Base', lEntries: 'Entries', lTotal: 'Total', lLeft: 'Closes in', lClosed: 'Closed', lFee: 'Entry', lFree: 'Free', lPerTicket: '{p} 🪙 per ticket', lMax: 'Max {n} per person', lOne: '1 per person', lPlayers: '{p} players · {t} tickets', lMine: 'Your tickets', lPrizes: 'Prizes (Top 5)', lBuy: '🎟️ Enter', lBuyN: '🎟️ Buy', lQty: 'Tickets', lDone: '✅ Done! You have {m} ticket(s).', lWon: '🏆 Draw result', lReveal: '🎲 Revealing…', lSkip: 'Skip', lReplay: '↻ Watch again', lAudit: 'Draw record (auditable)', lMethod: 'Method', lRoll: 'roll {r} of {w} (tickets {a}–{b})', lYou: 'YOU', lNoWin: 'Nobody joined.', lNft: 'NFT', lCrypto: 'Crypto', lStatus_open: 'Open', lStatus_drawn: 'Drawn',
    e_closed: 'This lootbox no longer accepts entries.', e_funds: 'Not enough Coinks.', e_limit: 'You already reached your ticket maximum.', e_qty: 'Invalid amount.', e_notFound: 'Lootbox not found.', e_rate: 'Too fast, wait a moment.',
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
  var TABS = ['arcade', 'survivor', 'lootbox', 'whales'], ICON = { arcade: '🎰', survivor: '🐷', lootbox: '🎁', whales: '🐋' };
  var enabled = { arcade: true, survivor: true, whales: true, lootbox: true }, cur = null, loaded = {}, wPage = 1;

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
    $('whales').hidden = t !== 'whales';
    $('lootbox').hidden = t !== 'lootbox';
    stopLoot();
    $('intro').hidden = true; $('game').hidden = true;
    if (!enabled[t]) { $('intro').hidden = false; $('iTitle').textContent = TX[t]; $('iDesc').textContent = TX.off; $('iList').textContent = ''; $('iPlay').hidden = true; $('game').hidden = true; return; }
    if (t === 'lootbox') { $('lTitle').textContent = TX.lootboxT; $('lDesc').textContent = TX.lootboxD; startLoot(); return; }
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

  // ===================== LOOTBOX ESPECIAL =====================
  var lootPoll = null, lootTick = null, lootJson = '', skew = 0, revealed = {}, qtyVal = {}, tweens = {};
  var DEFAULT_IMG = '/app/lootbox-default.png';
  var tpl = function (s, v) { return s.replace(/\{(\w+)\}/g, function (_, k) { return v && v[k] != null ? v[k] : ''; }); };
  function stopLoot() { clearInterval(lootPoll); clearInterval(lootTick); lootPoll = lootTick = null; }
  function startLoot() {
    stopLoot(); lootJson = '';
    loadLoot();
    lootPoll = setInterval(function () { if (!document.hidden) loadLoot(); }, 5000); // pozo en vivo
    lootTick = setInterval(updateClocks, 1000);
  }
  function loadLoot() {
    return api('/api/lootbox').then(function (j) {
      if (j.status === 401) return needLogin();
      if (!j.ok) { $('lMsg').textContent = TX.err; return; }
      skew = j.now - Date.now();
      var sig = JSON.stringify(j.boxes);
      if (sig === lootJson) return; lootJson = sig;
      renderLoot(j.boxes);
    }).catch(function () { $('lMsg').textContent = TX.err; });
  }
  var clock = function (ms) { if (ms <= 0) return '0:00'; var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; };
  function updateClocks() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ends]'), function (n) {
      var left = Number(n.getAttribute('data-ends')) - (Date.now() + skew);
      n.textContent = left > 0 ? TX.lLeft + ' ' + clock(left) : TX.lClosed;
    });
  }
  /** Cuenta suave hacia el nuevo valor (el pozo "sube" en vivo). */
  function tween(node, key, to) {
    var from = tweens[key] != null ? tweens[key] : to, t0 = performance.now();
    tweens[key] = to;
    if (from === to) { node.textContent = fmt(to); return; }
    (function step(now) { var k = Math.min(1, (now - t0) / 700); node.textContent = fmt(Math.round(from + (to - from) * k)); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  function cell(label, value, cls, key, num) {
    var c = el('div', 'pc ' + (cls || '')); c.appendChild(el('small', '', label));
    var b = el('b', ''); if (num != null) tween(b, key, num); else b.textContent = value; c.appendChild(b); return c;
  }
  function prizeRow(p, w) {
    var li = el('li', 'pr r-' + p.rarity + (w && w.me ? ' me' : ''));
    li.appendChild(el('span', 'pl', '#' + p.place));
    var mid = el('span', 'pm');
    if (w) { if (w.avatar) { var im = el('img'); im.alt = ''; im.src = w.avatar; mid.appendChild(im); } mid.appendChild(el('b', '', w.name + (w.me ? ' · ' + TX.lYou : ''))); }
    else mid.appendChild(el('b', '', p.pct + '%'));
    var tags = el('small', '');
    if (p.nft) tags.appendChild(el('em', 'tag', '🖼️ ' + p.nft));
    if (p.crypto) tags.appendChild(el('em', 'tag', '💎 ' + p.crypto));
    if (tags.childNodes.length) mid.appendChild(tags);
    li.appendChild(mid);
    li.appendChild(el('span', 'pv', fmt(w ? w.coinks : p.coinks) + ' 🪙'));
    return li;
  }
  function renderLoot(boxes) {
    var root = $('lBoxes'); root.textContent = ''; $('lMsg').textContent = boxes.length ? '' : TX.lNone;
    boxes.forEach(function (b) { root.appendChild(boxCard(b)); });
    updateClocks();
  }
  function boxCard(b) {
    var open = b.status === 'open', card = el('article', 'card box ' + (open ? 'open' : 'done'));
    var cover = el('div', 'cover'), img = el('img'); img.alt = ''; img.src = b.image || DEFAULT_IMG;
    img.addEventListener('error', function () { if (img.getAttribute('src') !== DEFAULT_IMG) img.src = DEFAULT_IMG; else cover.className += ' noimg'; });
    cover.appendChild(img); cover.appendChild(el('span', 'chip', TX['lStatus_' + b.status] || b.status)); card.appendChild(cover);
    card.appendChild(el('h2', '', b.name)); if (b.description) card.appendChild(el('p', 'desc', b.description));
    var pool = el('div', 'pool');
    pool.appendChild(cell(TX.lBase, '', '', b.id + 'b', b.basePool)); pool.appendChild(el('span', 'op', '+'));
    pool.appendChild(cell(TX.lEntries, '', '', b.id + 'e', b.entriesPool)); pool.appendChild(el('span', 'op', '='));
    pool.appendChild(cell(TX.lTotal, '', 'tot', b.id + 't', b.totalPool)); card.appendChild(pool);
    var info = el('div', 'info');
    if (open) { var cd = el('span', 'cd'); cd.setAttribute('data-ends', b.endsAt); info.appendChild(cd); }
    info.appendChild(el('span', '', TX.lFee + ': ' + (b.entryFee > 0 ? tpl(TX.lPerTicket, { p: fmt(b.entryFee) }) : TX.lFree) + ' · ' + (b.maxTickets > 1 ? tpl(TX.lMax, { n: b.maxTickets }) : TX.lOne)));
    info.appendChild(el('span', '', tpl(TX.lPlayers, { p: fmt(b.participants), t: fmt(b.totalTickets) })));
    info.appendChild(el('span', 'mine', TX.lMine + ': ' + b.mine)); card.appendChild(info);
    if (open) {
      card.appendChild(el('h3', '', TX.lPrizes));
      var ul = el('ul', 'prizes'); b.prizes.forEach(function (p) { ul.appendChild(prizeRow(p)); }); card.appendChild(ul);
      card.appendChild(buyBox(b));
    } else card.appendChild(resultBox(b));
    return card;
  }
  function buyBox(b) {
    var box = el('div', 'buy'), left = Math.max(0, b.maxTickets - b.mine), msg = el('p', 'hint');
    var input = null;
    if (b.maxTickets > 1) {
      var lab = el('label', '', TX.lQty); input = el('input'); input.type = 'number'; input.min = 1; input.max = left || 1; input.inputMode = 'numeric';
      input.value = Math.min(left || 1, qtyVal[b.id] || 1); input.addEventListener('input', function () { qtyVal[b.id] = Number(input.value) || 1; }); lab.appendChild(input); box.appendChild(lab);
    }
    var btn = el('button', 'main', b.maxTickets > 1 ? TX.lBuyN : TX.lBuy); btn.type = 'button'; btn.disabled = left <= 0;
    btn.onclick = function () {
      btn.disabled = true; msg.className = 'hint'; msg.textContent = TX.loading;
      var qty = input ? Math.max(1, Math.floor(Number(input.value) || 1)) : 1;
      fetch('/api/lootbox/' + b.id + '/enter', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Arcade': '1' }, body: JSON.stringify({ qty: qty }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; }); })
        .then(function (j) {
          if (j.status === 401) return needLogin();
          if (j.ok) { lootJson = ''; return loadLoot().then(function () { $('lMsg').className = 'hint ok'; $('lMsg').textContent = tpl(TX.lDone, { m: j.mine }); }); }
          msg.className = 'hint err'; msg.textContent = TX['e_' + j.error] || (j.status === 429 ? TX.e_rate : TX.err); btn.disabled = false;
        }).catch(function () { msg.className = 'hint err'; msg.textContent = TX.err; btn.disabled = false; });
    };
    box.appendChild(btn); box.appendChild(msg); return box;
  }
  /** Resultado con revelado escalonado por puesto (5.º → 1.º): suspense creciente y brillo según la rareza. */
  function resultBox(b) {
    var wrap = el('div', 'result'); wrap.appendChild(el('h3', '', TX.lWon));
    if (!b.winners.length) { wrap.appendChild(el('p', 'hint', TX.lNoWin)); return wrap; }
    var byPlace = {}; b.winners.forEach(function (w) { byPlace[w.place] = w; });
    var ul = el('ul', 'prizes'), rows = [];
    b.prizes.forEach(function (p) { if (!byPlace[p.place]) return; var li = prizeRow(p, byPlace[p.place]); li.className += ' rv'; rows.push({ place: p.place, li: li }); ul.appendChild(li); });
    wrap.appendChild(ul);
    var ctl = el('button', 'alt', ''); ctl.type = 'button'; wrap.appendChild(ctl);
    var timer = null;
    function showAll() { clearTimeout(timer); rows.forEach(function (r) { r.li.className = r.li.className.replace(' hid', '') + ' show'; }); revealed[b.id] = true; ctl.textContent = TX.lReplay; ctl.onclick = play; }
    function play() {
      revealed[b.id] = true; // si la lista se redibuja a mitad, se muestra completa (no reinicia el suspense)
      rows.forEach(function (r) { r.li.className = r.li.className.replace(/ (show|hid)/g, '') + ' hid'; });
      ctl.textContent = TX.lSkip; ctl.onclick = showAll;
      var order = rows.slice().sort(function (a, c) { return c.place - a.place; }), i = 0;
      (function next() {
        if (i >= order.length) { revealed[b.id] = true; ctl.textContent = TX.lReplay; ctl.onclick = play; return; }
        var r = order[i++]; r.li.className = r.li.className.replace(' hid', '') + ' show' + (r.place === 1 ? ' big' : '');
        timer = setTimeout(next, r.place === 2 ? 1800 : 1100);
      })();
    }
    if (revealed[b.id]) showAll(); else play();
    if (b.draw) {
      var d = el('details', 'audit'); d.appendChild(el('summary', '', TX.lAudit));
      d.appendChild(el('p', '', TX.lMethod + ': ' + b.draw.method));
      b.draw.picks.forEach(function (p) { d.appendChild(el('p', 'mono', '#' + p.place + ' · ' + tpl(TX.lRoll, { r: p.roll, w: p.weight, a: p.range[0], b: p.range[1] - 1 }))); });
      wrap.appendChild(d);
    }
    return wrap;
  }
  function needLogin() {
    ['intro', 'game', 'whales', 'lootbox'].forEach(function (id) { $(id).hidden = true; });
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
