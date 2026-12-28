/* Sudoku : application (interface, partie, coach, académie, progression). */
(function () {
  'use strict';
  const E = window.SudokuEngine;
  const DIFFS = E.DIFFS;
  const $ = (id) => document.getElementById(id);
  const VERSION = '1.1.0';

  /* ================= Utilitaires ================= */
  function h(tag, attrs, html) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'class') el.className = attrs[k];
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), attrs[k]);
      else el.setAttribute(k, attrs[k]);
    }
    if (html != null) el.innerHTML = html;
    return el;
  }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(s));
    const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (hh ? hh + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function yesterdayKey() { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); }
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function shortDate(ts) { const d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ================= Stockage ================= */
  const KEY = 'sudoku.v1';
  function defaults() {
    return {
      v: 1,
      settings: { theme: 'auto', errors: 'instant', highlight: true, autoClean: true, timer: true, haptics: true, sound: false },
      profile: { xp: 0, streak: 0, bestStreak: 0, lastWinDay: null, created: Date.now() },
      counters: { played: 0, wins: 0, timeTotal: 0, hints: 0, perfect: 0, dailyWins: 0 },
      best: {}, history: [], badges: {}, techs: {}, daily: {}, current: null, last: { n: 9, diff: 2 },
    };
  }
  function merge(base, obj) {
    for (const k in obj) {
      if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], obj[k]);
      else base[k] = obj[k];
    }
    return base;
  }
  let S;
  try { S = merge(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = defaults(); }
  let saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    const doSave = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* stockage plein */ } };
    if (now) doSave(); else saveTimer = setTimeout(doSave, 250);
  }
  function tech(t) { return S.techs[t] || (S.techs[t] = { seen: 0, ex: 0 }); }

  /* ================= Calculs en arrière-plan ================= */
  let worker = null, wid = 0;
  const pending = {};
  function direct(type, args) {
    return type === 'generate' ? E.generate(args.n, args.diff, args.code) : E.exercise(args.tech, args.seed);
  }
  try {
    worker = new Worker('js/worker.js');
    worker.onmessage = (e) => {
      const p = pending[e.data.id];
      if (!p) return;
      delete pending[e.data.id];
      if (e.data.error) p.rej(new Error(e.data.error)); else p.res(e.data.result);
    };
    worker.onerror = () => {
      worker = null;
      for (const id in pending) { const p = pending[id]; delete pending[id]; try { p.res(direct(p.type, p.args)); } catch (err) { p.rej(err); } }
    };
  } catch (e) { worker = null; }
  function run(type, args) {
    if (!worker) return new Promise((res) => setTimeout(() => res(direct(type, args)), 30));
    return new Promise((res, rej) => {
      const id = ++wid;
      pending[id] = { res, rej, type, args };
      worker.postMessage({ id, type, args });
    });
  }

  /* ================= Retours sensoriels ================= */
  let actx = null;
  function tone(freq, dur, vol, type) {
    if (!S.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.05, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + dur);
    } catch (e) { /* pas d'audio */ }
  }
  const fx = {
    tap() { buzz(8); tone(660, 0.06, 0.03); },
    err() { buzz([30, 40, 30]); tone(180, 0.18, 0.06, 'triangle'); },
    unit() { buzz(15); tone(880, 0.12, 0.04); setTimeout(() => tone(1175, 0.15, 0.04), 80); },
    win() { buzz([20, 60, 20, 60, 40]); [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 0.05), i * 110)); },
  };
  function buzz(p) { if (S.settings.haptics && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* */ } }

  /* ================= Thème ================= */
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const t = S.settings.theme === 'auto' ? (mq.matches ? 'dark' : 'light') : S.settings.theme;
    document.documentElement.dataset.theme = t;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', t === 'dark' ? '#0f1012' : '#f6f6f3'));
  }
  mq.addEventListener && mq.addEventListener('change', applyTheme);

  /* ================= Navigation ================= */
  let current = null;
  const onShow = {};
  function show(name, push) {
    if (name === 'game' && !game) name = 'home';
    if (name === 'lesson' && !lessonState) name = 'academy';
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.dataset.screen === name));
    if (current === 'game' && name !== 'game') leaveGame();
    current = name;
    if (push !== false) history.pushState({ s: name }, '', '#' + name);
    window.scrollTo(0, 0);
    if (onShow[name]) onShow[name]();
  }
  window.addEventListener('popstate', (e) => {
    closeModal(); closeMenu();
    show((e.state && e.state.s) || 'home', false);
  });
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) { show(go.dataset.go); return; }
    if (e.target.closest('[data-back]')) {
      if (history.state && history.state.s && history.length > 1) history.back(); else show('home');
    }
  });

  /* ================= Fenêtres ================= */
  function openModal(html, onBind) {
    $('modalCard').innerHTML = html;
    $('modal').classList.remove('hidden');
    if (onBind) onBind($('modalCard'));
  }
  function closeModal() { $('modal').classList.add('hidden'); }
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !$('modal').dataset.locked) closeModal(); });
  function confirmBox(title, text, okLabel, danger) {
    return new Promise((res) => {
      openModal('<h2>' + title + '</h2><p>' + text + '</p><div class="btns"><button class="btn" data-r="0">Annuler</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-r="1">' + okLabel + '</button></div>', (card) => {
        card.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { closeModal(); res(b.dataset.r === '1'); }));
      });
    });
  }
  let toastT = null;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms || 2200);
  }
  function openMenu(items) {
    const m = $('menu');
    m.innerHTML = '';
    const card = h('div', { class: 'menu-card' });
    items.forEach(([label, fn]) => card.appendChild(h('button', { onclick: () => { closeMenu(); fn(); } }, label)));
    m.appendChild(card);
    m.classList.remove('hidden');
  }
  function closeMenu() { $('menu').classList.add('hidden'); }
  $('menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });

  /* ================= Progression ================= */
  const RANKS = [[1, 'Novice'], [4, 'Apprenti'], [8, 'Logicien'], [13, 'Tacticien'], [19, 'Stratège'], [26, 'Virtuose'], [35, 'Maître'], [45, 'Grand Maître'], [60, 'Légende']];
  function xpFor(level) { return Math.round(60 * Math.pow(level - 1, 1.55)); }
  function levelOf(xp) { let L = 1; while (xpFor(L + 1) <= xp) L++; return L; }
  function rankOf(L) { let r = RANKS[0][1]; for (const [l, n] of RANKS) if (L >= l) r = n; return r; }
  function levelProgress(xp) {
    const L = levelOf(xp), a = xpFor(L), b = xpFor(L + 1);
    return { L, pct: Math.round(((xp - a) / (b - a)) * 100), toNext: b - xp };
  }
  function liveStreak() {
    const p = S.profile;
    return p.lastWinDay === dayKey() || p.lastWinDay === yesterdayKey() ? p.streak : 0;
  }

  const BASE_XP = [10, 20, 35, 60, 100, 160];
  const SIZE_F = { 4: 0.3, 6: 0.6, 9: 1 };
  const TARGET_MIN = [5, 8, 12, 20, 32, 50];
  function computeXp(g, elapsed) {
    const base = BASE_XP[g.diff] * SIZE_F[g.n];
    const lines = [['Grille ' + DIFFS[g.diff] + ' ' + g.n + '×' + g.n, Math.round(base) + ' XP']];
    let mult = 1;
    if (!g.errors) { mult += 0.25; lines.push(['Sans erreur', '+25 %']); }
    if (!g.hints) { mult += 0.25; lines.push(['Sans indice', '+25 %']); }
    else { const p = Math.min(0.6, g.hints * 0.1); mult -= p; lines.push(['Coach (' + g.hints + ')', '−' + Math.round(p * 100) + ' %']); }
    const target = TARGET_MIN[g.diff] * 60 * (g.n === 9 ? 1 : g.n === 6 ? 0.45 : 0.2);
    if (elapsed < target) { const b = 0.5 * (1 - elapsed / target); mult += b; lines.push(['Rapidité', '+' + Math.round(b * 100) + ' %']); }
    const st = Math.min(0.5, 0.05 * liveStreak());
    if (st > 0) { mult += st; lines.push(['Série de jours', '+' + Math.round(st * 100) + ' %']); }
    let xp = base * Math.max(0.4, mult);
    if (g.daily) { xp *= 1.5; lines.push(['Défi du jour', '×1,5']); }
    return { xp: Math.max(1, Math.round(xp)), lines };
  }

  const BADGES = [
    { id: 'first', em: '🌱', name: 'Premiers pas', desc: 'Terminer une grille', t: () => S.counters.wins >= 1 },
    { id: 'w10', em: '🔟', name: 'Habitué', desc: '10 grilles terminées', t: () => S.counters.wins >= 10 },
    { id: 'w50', em: '🏅', name: 'Assidu', desc: '50 grilles terminées', t: () => S.counters.wins >= 50 },
    { id: 'w100', em: '🏆', name: 'Centurion', desc: '100 grilles terminées', t: () => S.counters.wins >= 100 },
    { id: 'perfect', em: '💎', name: 'Sans faute', desc: '9×9 Moyen ou plus, sans erreur ni indice', t: (g) => g && g.n === 9 && g.diff >= 2 && !g.errors && !g.hints },
    { id: 'hard', em: '🧠', name: 'Tête froide', desc: 'Terminer un 9×9 Difficile', t: (g) => g && g.n === 9 && g.diff >= 3 },
    { id: 'expert', em: '⚡', name: 'Expert', desc: 'Terminer un 9×9 Expert', t: (g) => g && g.n === 9 && g.diff >= 4 },
    { id: 'diabolic', em: '😈', name: 'Diabolique', desc: 'Terminer un 9×9 Diabolique', t: (g) => g && g.n === 9 && g.diff === 5 },
    { id: 'crown', em: '👑', name: 'Couronne', desc: 'Diabolique sans indice', t: (g) => g && g.n === 9 && g.diff === 5 && !g.hints },
    { id: 'fastEasy', em: '⏱️', name: 'Éclair', desc: '9×9 Facile en moins de 4 min', t: (g, s) => g && g.n === 9 && g.diff === 1 && s < 240 },
    { id: 'fastMed', em: '🚀', name: 'Fusée', desc: '9×9 Moyen en moins de 8 min', t: (g, s) => g && g.n === 9 && g.diff === 2 && s < 480 },
    { id: 's3', em: '🔥', name: 'Lancé', desc: 'Série de 3 jours', t: () => S.profile.streak >= 3 },
    { id: 's7', em: '📅', name: 'Semaine parfaite', desc: 'Série de 7 jours', t: () => S.profile.streak >= 7 },
    { id: 's30', em: '🌕', name: 'Mois de feu', desc: 'Série de 30 jours', t: () => S.profile.streak >= 30 },
    { id: 'daily1', em: '☀️', name: 'Rendez-vous', desc: 'Réussir un défi du jour', t: () => S.counters.dailyWins >= 1 },
    { id: 'daily10', em: '🗓️', name: 'Fidèle', desc: '10 défis du jour', t: () => S.counters.dailyWins >= 10 },
    { id: 'sizes', em: '🧩', name: 'Touche-à-tout', desc: 'Terminer un 4×4, un 6×6 et un 9×9', t: () => [4, 6, 9].every((n) => S.history.some((x) => x.n === n)) },
    { id: 'night', em: '🌙', name: 'Oiseau de nuit', desc: 'Finir une grille entre minuit et 5 h', t: (g) => g && new Date().getHours() < 5 },
    { id: 'pilot', em: '✈️', name: 'Pilote', desc: 'Découvrir un X-Wing', t: () => tech('xWing').seen + tech('xWing').ex > 0 },
    { id: 'student', em: '📘', name: 'Élève', desc: 'Réussir un exercice de l\'académie', t: () => E.TECH_ORDER.some((x) => tech(x).ex > 0) },
    { id: 'grad', em: '🎓', name: 'Diplômé', desc: 'Maîtriser 5 techniques', t: () => masteredCount() >= 5 },
    { id: 'sage', em: '🌟', name: 'Grand sage', desc: 'Maîtriser toutes les techniques', t: () => masteredCount() >= E.TECH_ORDER.length },
  ];
  function masteredCount() { return E.TECH_ORDER.filter((t) => tech(t).ex >= 3).length; }
  function checkBadges(g, secs) {
    const got = [];
    for (const b of BADGES) {
      if (S.badges[b.id]) continue;
      if (b.t(g, secs)) { S.badges[b.id] = Date.now(); got.push(b); }
    }
    return got;
  }

  /* ================= Accueil ================= */
  let pick = { n: S.last.n, diff: S.last.diff };
  function dailyInfo() {
    const d = new Date();
    const diff = [4, 1, 2, 2, 3, 3, 4][d.getDay()];
    const key = dayKey(d);
    return { key, diff, n: 9, code: '9' + 'DFMHEX'[diff] + '-J' + key.replace(/-/g, '') };
  }
  function ringSet(el, xp) { el.style.setProperty('--p', levelProgress(xp).pct); }
  function miniBoard(el, g) {
    el.style.gridTemplateColumns = 'repeat(' + g.n + ',1fr)';
    el.innerHTML = g.vals.map((v) => '<i' + (v ? ' class="f"' : '') + '></i>').join('');
  }
  onShow.home = function () {
    const hr = new Date().getHours();
    $('homeGreeting').textContent = hr < 5 ? 'Bonne nuit' : hr < 18 ? 'Bonjour' : 'Bonsoir';
    const lp = levelProgress(S.profile.xp);
    $('homeLevel').textContent = lp.L;
    ringSet($('homeRing'), S.profile.xp);
    $('homeStreak').textContent = liveStreak();
    $('homeWins').textContent = S.counters.wins;
    $('homeXp').textContent = S.profile.xp;
    const g = S.current;
    $('resumeCard').classList.toggle('hidden', !g);
    if (g) {
      $('resumeTitle').textContent = (g.daily ? 'Défi du jour · ' : '') + DIFFS[g.diff] + ' ' + g.n + '×' + g.n;
      const filled = g.vals.filter((v) => v).length;
      $('resumeMeta').textContent = fmtTime(g.elapsed) + ' · ' + Math.round((filled / g.vals.length) * 100) + ' % rempli';
      miniBoard($('resumeBoard'), g);
    }
    renderPicker();
    const di = dailyInfo();
    const d = new Date();
    $('dailyDay').textContent = d.getDate();
    $('dailyMonth').textContent = MONTHS[d.getMonth()];
    $('dailyTitle').textContent = '9×9 · ' + DIFFS[di.diff];
    const done = S.daily[di.key];
    $('dailyMeta').textContent = done ? 'Réussi en ' + fmtTime(done.time) : 'XP ×1,5 · une grille par jour';
    $('dailyState').className = 'daily-state' + (done ? ' done' : '');
    $('dailyState').innerHTML = done ? '<svg class="ic"><use href="#i-check"/></svg>' : '';
  };
  function savePick() { S.last = { n: pick.n, diff: pick.diff }; save(true); }
  function renderPicker() {
    document.querySelectorAll('#sizeSeg button').forEach((b) => b.classList.toggle('on', +b.dataset.size === pick.n));
    const max = E.MAX_DIFF[pick.n];
    if (pick.diff > max) pick.diff = max;
    const list = $('diffList');
    list.innerHTML = '';
    DIFFS.forEach((name, i) => {
      const b = h('button', { class: 'diff' + (i === pick.diff ? ' on' : '') },
        '<span class="bars">' + [0, 1, 2, 3, 4, 5].map((k) => '<i' + (k <= i ? ' class="f"' : '') + '></i>').join('') + '</span>' + name);
      if (i > max) b.disabled = true;
      b.addEventListener('click', () => { pick.diff = i; savePick(); fx.tap(); renderPicker(); });
      list.appendChild(b);
    });
  }
  $('sizeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    pick.n = +b.dataset.size; if (pick.diff > E.MAX_DIFF[pick.n]) pick.diff = E.MAX_DIFF[pick.n]; savePick(); fx.tap(); renderPicker();
  });
  $('playBtn').addEventListener('click', () => newGame({ n: pick.n, diff: pick.diff }));
  $('resumeCard').addEventListener('click', () => { if (S.current) { loadGame(S.current); show('game'); } });
  $('dailyCard').addEventListener('click', () => {
    const di = dailyInfo();
    if (S.current && S.current.daily === di.key) { loadGame(S.current); show('game'); return; }
    if (S.daily[di.key]) { toast('Défi du jour déjà réussi. Reviens demain !'); return; }
    newGame({ n: 9, diff: di.diff, code: di.code, daily: di.key });
  });
  $('codeBtn').addEventListener('click', () => {
    openModal('<h2>Code de grille</h2><p>Chaque grille a un code (par exemple 9M-K3F9QZ). Saisis-le pour la rejouer.</p><input id="codeIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="9M-XXXXXX"><div class="btns"><button class="btn" id="codeCancel">Annuler</button><button class="btn primary" id="codeGo">Jouer</button></div>', (card) => {
      const inp = card.querySelector('#codeIn');
      setTimeout(() => inp.focus(), 50);
      card.querySelector('#codeCancel').onclick = closeModal;
      const go = () => {
        const p = E.parseCode(inp.value);
        if (!p) { inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 300); toast('Code invalide'); return; }
        closeModal(); newGame(p);
      };
      card.querySelector('#codeGo').onclick = go;
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  });

  /* ================= Partie ================= */
  let game = null;           // partie en cours (référence dans S.current)
  const ui = { sel: -1, notes: false, coach: null, paused: false, pop: -1, wave: null };
  let tickT = null;

  async function newGame(opts) {
    if (S.current && !S.current.finished) {
      const filled = S.current.vals.some((v, i) => v && !S.current.puzzle[i]);
      if (filled) {
        const ok = await confirmBox('Nouvelle grille ?', 'La partie en cours sera abandonnée.', 'Abandonner', true);
        if (!ok) return;
      }
    }
    const btn = $('playBtn');
    btn.disabled = true; btn.textContent = 'Génération…';
    let p;
    try { p = await run('generate', { n: opts.n, diff: opts.diff, code: opts.code || E.makeCode(opts.n, opts.diff) }); }
    catch (e) { toast('Erreur de génération'); btn.disabled = false; btn.textContent = 'Jouer'; return; }
    btn.disabled = false; btn.textContent = 'Jouer';
    S.last = { n: opts.n, diff: opts.diff };
    S.counters.played++;
    S.current = {
      code: p.code, n: p.n, diff: opts.diff, daily: opts.daily || null,
      puzzle: p.puzzle, solution: p.solution, vals: p.puzzle.slice(), notes: new Array(p.n * p.n).fill(0),
      elapsed: 0, errors: 0, hints: 0, coachElims: [], undo: [], redo: [], finished: false, started: Date.now(),
    };
    save();
    loadGame(S.current);
    if (current === 'game') onShow.game(); else show('game');
  }
  function loadGame(g) {
    game = g;
    ui.sel = -1; ui.notes = false; ui.coach = null; ui.paused = false;
  }
  function leaveGame() {
    stopTick();
    closeCoach(true);
    save(true);
  }
  onShow.game = function () {
    if (!game) return;
    $('gameTitle').textContent = (game.daily ? 'Défi · ' : '') + DIFFS[game.diff];
    $('gameSub').textContent = game.n + '×' + game.n + ' · ' + game.code;
    $('timerBtn').classList.toggle('notime', !S.settings.timer);
    buildPad();
    gameZoom.reset();
    setPaused(false);
    renderGame();
  };

  /* --- Chronomètre --- */
  function startTick() {
    stopTick();
    tickT = setInterval(() => {
      if (!game || game.finished || ui.paused || document.hidden) return;
      game.elapsed++;
      $('timer').textContent = fmtTime(game.elapsed);
      if (game.elapsed % 5 === 0) { updateMeta(); save(); }
    }, 1000);
  }
  function stopTick() { clearInterval(tickT); tickT = null; }
  function setPaused(p) {
    ui.paused = p;
    $('pauseVeil').classList.toggle('hidden', !p);
    $('timerBtn').querySelector('use').setAttribute('href', p ? '#i-play' : '#i-pause');
    if (p) { stopTick(); save(true); } else if (game && !game.finished) startTick();
  }
  $('timerBtn').addEventListener('click', () => { if (game && !game.finished) setPaused(!ui.paused); });
  $('resumeBtn').addEventListener('click', () => setPaused(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(true); if (current === 'game' && game && !game.finished) setPaused(true); }
  });

  /* --- Rendu du plateau (partagé avec l'académie) --- */
  function noteDims(n) { return n === 9 ? [3, 3] : n === 6 ? [3, 2] : [2, 2]; }
  function renderBoard(el, m) {
    const n = m.n, g = E.geometry(n);
    el.style.setProperty('--n', n);
    const [nc, nr] = noteDims(n);
    const hl = m.hl || {};
    const selV = m.sel >= 0 ? m.vals[m.sel] : 0;
    let html = '';
    for (let c = 0; c < n * n; c++) {
      const r = g.rowOf[c], k = g.colOf[c];
      const cls = ['cell'];
      if ((k + 1) % g.bc === 0 && k !== n - 1) cls.push('bR');
      if ((r + 1) % g.br === 0 && r !== n - 1) cls.push('bB');
      if (k === n - 1) cls.push('eR');
      if (r === n - 1) cls.push('eB');
      const v = m.vals[c];
      if (v) cls.push(m.given[c] ? 'given' : 'user');
      if (m.errs && m.errs.has(c)) cls.push('err');
      if (hl.active) {
        if (hl.tgt && hl.tgt.has(c)) cls.push('tgt');
        else if (hl.rm && hl.rm.has(c)) cls.push('tgt-rm');
        else if (hl.pat && hl.pat.has(c)) cls.push('pat');
        else if (hl.zone && hl.zone.has(c)) cls.push('zone');
      } else if (m.sel >= 0) {
        if (c === m.sel) cls.push('sel');
        else if (m.highlight && selV && v === selV) cls.push('same');
        else if (m.highlight && g.sees[m.sel * g.N2 + c]) cls.push('peer');
      }
      if (c === m.pop) cls.push('pop');
      if (m.wave && m.wave.has(c)) cls.push('wave');
      let inner = '';
      if (v) inner = '<span class="v">' + v + '</span>';
      else if (hl.ghost && hl.ghost[0] === c) inner = '<span class="v ghost">' + hl.ghost[1] + '</span>';
      else {
        const ov = hl.cands && hl.cands[c] != null;
        const mask = ov ? hl.cands[c] : m.notes[c];
        if (mask) {
          inner = '<div class="notes" style="--nc:' + nc + ';--nr:' + nr + '">';
          for (let d = 1; d <= n; d++) {
            const on = mask & (1 << (d - 1));
            let ncl = '';
            if (on && ov) {
              if (hl.rmDigits && hl.rmDigits[c] && hl.rmDigits[c].indexOf(d) >= 0) ncl = 'rm';
              else if (hl.keep && hl.keep.has(c) && hl.keepDigits.indexOf(d) >= 0) ncl = 'kp';
            } else if (on && !hl.active && selV === d && m.highlight) ncl = 'hl';
            inner += '<i' + (ncl ? ' class="' + ncl + '"' : '') + '>' + (on ? d : '') + '</i>';
          }
          inner += '</div>';
        }
      }
      html += '<div class="' + cls.join(' ') + '" data-c="' + c + '">' + inner + '</div>';
    }
    el.innerHTML = html;
    el.classList.toggle('coaching', !!hl.active);
  }

  function wrongSet() {
    const s = new Set();
    if (!game) return s;
    for (let c = 0; c < game.vals.length; c++) if (game.vals[c] && !game.puzzle[c] && game.vals[c] !== game.solution[c]) s.add(c);
    return s;
  }
  function renderGame() {
    if (!game) return;
    const given = game.puzzle.map((v) => !!v);
    renderBoard($('board'), {
      n: game.n, vals: game.vals, given, notes: game.notes, sel: ui.sel,
      highlight: S.settings.highlight,
      errs: S.settings.errors === 'instant' || ui.showErrs ? wrongSet() : null,
      hl: ui.coach ? ui.coach.hl : null, pop: ui.pop, wave: ui.wave,
    });
    ui.pop = -1; ui.wave = null;
    $('timer').textContent = fmtTime(game.elapsed);
    updatePad(); updateMeta();
    $('notesBtn').classList.toggle('on', ui.notes);
    $('notesPill').textContent = ui.notes ? 'ON' : 'OFF';
    $('undoBtn').disabled = !game.undo.length;
  }
  function updateMeta() {
    if (!game) return;
    $('errCount').textContent = game.errors;
    $('hintCount').textContent = game.hints;
    $('liveScore').textContent = computeXp(game, game.elapsed).xp;
  }
  function buildPad() {
    const pad = $('pad');
    pad.innerHTML = '';
    pad.style.setProperty('--cols', game.n);
    pad.classList.toggle('wide', game.n < 9);
    for (let d = 1; d <= game.n; d++) {
      pad.appendChild(h('button', { class: 'key', 'data-d': d }, '<b>' + d + '</b><small></small>'));
    }
  }
  function updatePad() {
    const pad = $('pad');
    pad.classList.toggle('notes-mode', ui.notes);
    const counts = new Array(game.n + 1).fill(0);
    game.vals.forEach((v, c) => { if (v && v === game.solution[c]) counts[v]++; });
    pad.querySelectorAll('.key').forEach((k) => {
      const d = +k.dataset.d, left = game.n - counts[d];
      k.classList.toggle('done', left <= 0);
      k.querySelector('small').textContent = left > 0 ? left : '';
    });
  }

  /* --- Saisie --- */
  function snapshot(c) { return { c, v: game.vals[c], nt: game.notes[c] }; }
  function commit(before) {
    const ch = before.map((b) => ({ c: b.c, pv: b.v, pn: b.nt, nv: game.vals[b.c], nn: game.notes[b.c] }))
      .filter((x) => x.pv !== x.nv || x.pn !== x.nn);
    if (ch.length) { game.undo.push(ch); if (game.undo.length > 500) game.undo.shift(); game.redo = []; }
  }
  function input(d) {
    if (!game || game.finished || ui.paused) return;
    closeCoach();
    const c = ui.sel;
    if (c < 0) { toast('Sélectionne une case'); return; }
    if (game.puzzle[c]) { shakeCell(c); return; }
    if (ui.notes) {
      if (game.vals[c]) { shakeCell(c); return; }
      const b = [snapshot(c)];
      game.notes[c] ^= 1 << (d - 1);
      commit(b); fx.tap(); renderGame(); save();
      return;
    }
    if (game.vals[c] === d) { erase(); return; }
    placeValue(c, d, true);
  }
  function placeValue(c, d, byUser) {
    const g = E.geometry(game.n);
    const before = [snapshot(c)];
    if (S.settings.autoClean) for (const p of g.peers[c]) if (game.notes[p] & (1 << (d - 1))) before.push(snapshot(p));
    game.vals[c] = d; game.notes[c] = 0;
    if (S.settings.autoClean) for (const p of g.peers[c]) game.notes[p] &= ~(1 << (d - 1));
    commit(before);
    ui.pop = c;
    const wrong = d !== game.solution[c];
    if (wrong && byUser) {
      game.errors++;
      fx.err();
      if (S.settings.errors !== 'instant') fx.tap();
    } else {
      // zones complétées
      const wave = new Set();
      for (const u of g.units) {
        if (u.cells.indexOf(c) < 0) continue;
        if (u.cells.every((x) => game.vals[x] === game.solution[x])) u.cells.forEach((x) => wave.add(x));
      }
      if (wave.size) { ui.wave = wave; fx.unit(); } else fx.tap();
    }
    renderGame(); save();
    checkWin();
  }
  function erase() {
    if (!game || game.finished || ui.paused) return;
    closeCoach();
    const c = ui.sel;
    if (c < 0 || game.puzzle[c]) return;
    if (!game.vals[c] && !game.notes[c]) return;
    const b = [snapshot(c)];
    game.vals[c] = 0; game.notes[c] = 0;
    commit(b); fx.tap(); renderGame(); save();
  }
  function undo() {
    if (!game || !game.undo.length || game.finished) return;
    closeCoach();
    const ch = game.undo.pop();
    ch.forEach((x) => { game.vals[x.c] = x.pv; game.notes[x.c] = x.pn; });
    game.redo.push(ch);
    ui.sel = ch[0].c;
    fx.tap(); renderGame(); save();
  }
  function redo() {
    if (!game || !game.redo.length || game.finished) return;
    const ch = game.redo.pop();
    ch.forEach((x) => { game.vals[x.c] = x.nv; game.notes[x.c] = x.nn; });
    game.undo.push(ch);
    fx.tap(); renderGame(); save();
  }
  function shakeCell(c) {
    const el = $('board').querySelector('[data-c="' + c + '"]');
    if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
    buzz(20);
  }
  function fillNotes() {
    if (!game || game.finished) return;
    const cands = E.candidates(game.n, game.vals.map((v, c) => (v === game.solution[c] || game.puzzle[c] ? v : 0)), game.coachElims);
    const before = [];
    for (let c = 0; c < cands.length; c++) if (!game.vals[c]) { before.push(snapshot(c)); game.notes[c] = cands[c]; }
    commit(before); renderGame(); save();
    toast('Notes remplies');
  }

  $('board').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (gameZoom.consumeClick()) return;
    if (!cell || !game || ui.paused) return;
    if (ui.coach) closeCoach();
    ui.sel = +cell.dataset.c;
    renderGame();
  });
  $('pad').addEventListener('click', (e) => {
    const k = e.target.closest('.key');
    if (k) input(+k.dataset.d);
  });
  $('notesBtn').addEventListener('click', () => { ui.notes = !ui.notes; fx.tap(); renderGame(); });
  $('eraseBtn').addEventListener('click', erase);
  $('undoBtn').addEventListener('click', undo);
  $('moreBtn').addEventListener('click', () => {
    if (!game) return;
    openMenu([
      ['Zoomer la grille (+)', () => gameZoom.step(1.5)],
      ['Dézoomer la grille (−)', () => gameZoom.step(1 / 1.5)],
      ['Remplir toutes les notes', fillNotes],
      ['Rétablir', redo],
      ['Vérifier la grille', () => {
        const w = wrongSet();
        if (!w.size) { toast('Aucune erreur pour l\'instant'); return; }
        ui.showErrs = true; renderGame();
        toast(w.size + ' erreur' + (w.size > 1 ? 's' : '') + ' signalée' + (w.size > 1 ? 's' : ''));
        setTimeout(() => { ui.showErrs = false; renderGame(); }, 2500);
      }],
      ['Copier le code de la grille', () => {
        const done = () => toast('Code copié : ' + game.code);
        if (navigator.clipboard) navigator.clipboard.writeText(game.code).then(done, () => toast(game.code, 4000)); else toast(game.code, 4000);
      }],
      ['Recommencer la grille', async () => {
        if (!(await confirmBox('Recommencer ?', 'Toutes tes saisies seront effacées. Le chrono continue.', 'Recommencer', true))) return;
        game.vals = game.puzzle.slice(); game.notes = game.notes.map(() => 0); game.undo = []; game.redo = []; game.coachElims = [];
        renderGame(); save();
      }],
      ['Abandonner', async () => {
        if (!(await confirmBox('Abandonner ?', 'La partie ne sera pas comptée comme réussie.', 'Abandonner', true))) return;
        S.current = null; game = null; save(true); show('home');
      }],
    ]);
  });
  document.addEventListener('keydown', (e) => {
    if (current !== 'game' || !game || !$('modal').classList.contains('hidden')) return;
    const n = game.n;
    if (/^[1-9]$/.test(e.key) && +e.key <= n) { input(+e.key); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { erase(); return; }
    if (e.key === 'n' || e.key === 'N') { ui.notes = !ui.notes; renderGame(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { undo(); return; }
    const mv = { ArrowUp: -n, ArrowDown: n, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (mv) {
      e.preventDefault();
      if (ui.sel < 0) ui.sel = 0; else ui.sel = (ui.sel + mv + n * n) % (n * n);
      renderGame();
    }
  });

  /* --- Victoire --- */
  function checkWin() {
    if (!game.vals.every((v) => v)) return;
    if (!game.vals.every((v, c) => v === game.solution[c])) {
      if (S.settings.errors !== 'instant') toast('La grille est pleine mais contient des erreurs');
      return;
    }
    win();
  }
  function win() {
    const g = game;
    g.finished = true;
    stopTick();
    closeCoach(true);
    const secs = g.elapsed;
    const { xp, lines } = computeXp(g, secs);
    const before = levelOf(S.profile.xp);
    // série
    const today = dayKey();
    const p = S.profile;
    if (p.lastWinDay !== today) { p.streak = p.lastWinDay === yesterdayKey() ? p.streak + 1 : 1; p.lastWinDay = today; }
    p.bestStreak = Math.max(p.bestStreak, p.streak);
    p.xp += xp;
    const c = S.counters;
    c.wins++; c.timeTotal += secs; c.hints += g.hints;
    if (!g.errors && !g.hints) c.perfect++;
    if (g.daily) { c.dailyWins++; S.daily[g.daily] = { time: secs, xp }; }
    const bk = g.n + '-' + g.diff;
    const record = !S.best[bk] || secs < S.best[bk];
    if (record) S.best[bk] = secs;
    S.history.unshift({ date: Date.now(), n: g.n, diff: g.diff, code: g.code, time: secs, errors: g.errors, hints: g.hints, xp, daily: !!g.daily });
    if (S.history.length > 300) S.history.length = 300;
    const badges = checkBadges(g, secs);
    const after = levelOf(p.xp);
    S.current = null;
    save(true);
    fx.win();
    // vague sur toute la grille
    ui.wave = new Set(g.vals.map((_, i) => i));
    ui.sel = -1;
    renderGame();
    setTimeout(() => {
      confetti();
      $('modal').dataset.locked = '1';
      openModal(
        '<div class="win-hero"><span class="eyebrow">Grille résolue' + (record ? ' · nouveau record' : '') + '</span>' +
        '<div class="big">+' + xp + ' XP</div><span class="muted">' + DIFFS[g.diff] + ' ' + g.n + '×' + g.n + ' en ' + fmtTime(secs) + '</span></div>' +
        (after > before ? '<div class="levelup">Niveau ' + after + ' atteint · ' + rankOf(after) + '</div>' : '') +
        '<ul class="win-lines">' + lines.map((l) => '<li><span>' + l[0] + '</span><b>' + l[1] + '</b></li>').join('') +
        '<li><span>Erreurs</span><b>' + g.errors + '</b></li><li><span>Série</span><b>' + p.streak + ' j</b></li></ul>' +
        (badges.length ? '<div class="win-badges">' + badges.map((b) => '<span>' + b.em + ' ' + b.name + '</span>').join('') + '</div>' : '') +
        '<div class="btns"><button class="btn" id="winHome">Accueil</button><button class="btn primary" id="winNext">Nouvelle grille</button></div>',
        (card) => {
          card.querySelector('#winHome').onclick = () => { delete $('modal').dataset.locked; closeModal(); game = null; show('home'); };
          card.querySelector('#winNext').onclick = () => { delete $('modal').dataset.locked; closeModal(); newGame({ n: g.n, diff: g.diff }); };
        });
    }, 650);
  }
  function confetti() {
    const box = h('div', { class: 'confetti' });
    const cols = ['var(--accent)', 'var(--ok)', 'var(--warn)', 'var(--err)', 'var(--ink-2)'];
    for (let i = 0; i < 70; i++) {
      const p = h('i');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = cols[i % cols.length];
      p.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
      p.style.animationDelay = Math.random() * 0.4 + 's';
      p.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 3800);
  }

  /* ================= Zoom du plateau (pincer, glisser, Ctrl+molette) ================= */
  function makeZoomable(wrap, board) {
    const z = { s: 1, x: 0, y: 0, moved: false };
    const pts = new Map();
    let pan = null, pinch = null;
    const chip = h('button', { class: 'zoom-chip hidden', 'aria-label': 'Réinitialiser le zoom' });
    wrap.appendChild(chip);
    const MAX = 3;
    function clamp() {
      const w = board.offsetWidth, lim = w * (z.s - 1);
      z.x = Math.min(0, Math.max(-lim, z.x));
      z.y = Math.min(0, Math.max(-lim, z.y));
    }
    function apply() {
      if (z.s <= 1.01) { z.s = 1; z.x = 0; z.y = 0; }
      clamp();
      wrap.style.touchAction = z.s > 1 ? 'none' : 'pan-y';
      board.style.transform = z.s > 1 ? 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')' : '';
      chip.classList.toggle('hidden', z.s === 1);
      chip.textContent = z.s.toFixed(1).replace('.', ',') + '× · ↺';
    }
    function zoomAt(ns, mx, my) {           // mx,my : point fixe, relatif au cadre
      ns = Math.min(MAX, Math.max(1, ns));
      const px = (mx - z.x) / z.s, py = (my - z.y) / z.s;
      z.x = mx - px * ns; z.y = my - py * ns; z.s = ns;
      apply();
    }
    function local(p) { const r = wrap.getBoundingClientRect(); return { x: p.x - r.left, y: p.y - r.top }; }
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target === chip) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) { z.moved = false; pan = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y }; }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const m = local({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: z.s, px: (m.x - z.x) / z.s, py: (m.y - z.y) / z.s };
        z.moved = true;
      }
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const m = local({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const ns = Math.min(MAX, Math.max(1, pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
        z.s = ns; z.x = m.x - pinch.px * ns; z.y = m.y - pinch.py * ns;
        apply();
      } else if (pan && z.s > 1) {
        const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
        if (Math.abs(dx) + Math.abs(dy) > 8) z.moved = true;
        if (z.moved) { z.x = pan.zx + dx; z.y = pan.zy + dy; apply(); }
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1) { const p = [...pts.values()][0]; pan = { x: p.x, y: p.y, zx: z.x, zy: z.y }; }
      if (!pts.size) pan = null;
    };
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const m = local({ x: e.clientX, y: e.clientY });
      zoomAt(z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), m.x, m.y);
    }, { passive: false });
    chip.addEventListener('click', (e) => { e.stopPropagation(); z.s = 1; apply(); });
    return {
      reset() { z.s = 1; apply(); },
      step(f) { const w = board.offsetWidth; zoomAt(z.s * f, w / 2, w / 2); },
      consumeClick() { const m = z.moved; z.moved = false; return m; },  // vrai si le geste était un zoom/déplacement
    };
  }
  const gameZoom = makeZoomable($('board').parentElement, $('board'));
  const exZoom = makeZoomable($('exBoard').parentElement, $('exBoard'));

  /* ================= Coach en partie ================= */
  function unitCells(units) { const s = new Set(); (units || []).forEach((u) => u.cells.forEach((c) => s.add(c))); return s; }
  function stepHighlight(step, level, n, vals, elims) {
    const g = E.geometry(n);
    let zone = unitCells(step.units);
    if (!zone.size) step.pattern.forEach((c) => g.units[g.boxOf[c]].cells.forEach((x) => zone.add(x)));
    if (level < 3) return { active: true, zone };
    const cands = E.candidates(n, vals, elims);
    const hl = { active: true, zone, pat: new Set(step.pattern), tgt: new Set(), rm: new Set(), cands: {}, rmDigits: {}, keep: new Set(step.pattern), keepDigits: step.digits };
    if (step.place) { hl.tgt.add(step.place[0]); hl.ghost = step.place; hl.pat.delete(step.place[0]); }
    step.pattern.forEach((c) => { if (!vals[c] && !(step.place && step.place[0] === c)) hl.cands[c] = cands[c]; });
    step.elim.forEach(([c, d]) => { hl.rm.add(c); hl.cands[c] = cands[c]; (hl.rmDigits[c] = hl.rmDigits[c] || []).push(d); });
    return hl;
  }
  function correctVals() { return game.vals.map((v, c) => (v === game.solution[c] ? v : 0)); }
  function openCoach() {
    if (!game || game.finished || ui.paused) return;
    if (ui.coach) { coachMore(); return; }
    const wrong = [...wrongSet()];
    if (wrong.length) {
      const g = E.geometry(game.n);
      const zone = new Set(g.units[g.boxOf[wrong[0]]].cells);
      ui.coach = { kind: 'error', level: 1, wrong, zone };
    } else {
      const vals = correctVals();
      const step = E.nextStep(game.n, vals, game.coachElims);
      if (step) ui.coach = { kind: 'step', level: 1, step, vals };
      else {
        const cands = E.candidates(game.n, vals, game.coachElims);
        let best = -1;
        for (let c = 0; c < cands.length; c++) if (!vals[c] && (best < 0 || E.pop(cands[c]) < E.pop(cands[best]))) best = c;
        ui.coach = { kind: 'reveal', level: 3, cell: best };
      }
    }
    game.hints++;
    renderCoach();
  }
  function coachMore() {
    const co = ui.coach;
    if (!co || co.level >= 3 || co.kind === 'reveal') return;
    co.level += co.kind === 'error' ? 2 : 1;
    game.hints++;
    renderCoach();
  }
  function renderCoach() {
    const co = ui.coach;
    const sheet = $('coachSheet');
    sheet.classList.remove('hidden');
    const n = game.n;
    let title = '', text = '', hl = null, canApply = false;
    if (co.kind === 'error') {
      const g = E.geometry(n);
      if (co.level === 1) {
        title = 'Une erreur s\'est glissée';
        text = 'Avant d\'aller plus loin, vérifie le bloc ' + (g.boxOf[co.wrong[0]] + 1) + '. ' + (co.wrong.length > 1 ? 'Il y a ' + co.wrong.length + ' erreurs au total.' : '');
        hl = { active: true, zone: co.zone };
      } else {
        title = co.wrong.length > 1 ? co.wrong.length + ' cases à corriger' : 'Case à corriger';
        text = 'Ces chiffres ne correspondent pas à la solution : ' + co.wrong.map((c) => E.cellName(g, c)).join(', ') + '. Je peux les effacer.';
        hl = { active: true, zone: co.zone, rm: new Set(co.wrong) };
        canApply = true;
      }
    } else if (co.kind === 'reveal') {
      const g = E.geometry(n);
      title = 'Position très avancée';
      text = 'Aucune technique de ma bibliothèque ne débloque cette position (elle demande des chaînes ou de l\'essai-erreur). Je peux te révéler la case ' + E.cellName(g, co.cell) + ', la plus contrainte.';
      hl = { active: true, zone: new Set([co.cell]), tgt: new Set([co.cell]), ghost: [co.cell, game.solution[co.cell]] };
      canApply = true;
    } else {
      const s = co.step;
      if (co.level === 1) { title = 'Regarde ici'; text = s.hint1; }
      else if (co.level === 2) { title = s.name; text = s.hint2; }
      else { title = s.name; text = s.text; canApply = true; tech(s.tech).seen++; }
      hl = stepHighlight(s, co.level, n, co.vals, game.coachElims);
    }
    co.hl = hl;
    $('coachEyebrow').textContent = co.kind === 'step' ? 'Coach · indice ' + co.level + '/3' : 'Coach';
    $('coachTitle').textContent = title;
    $('coachText').textContent = text;
    $('coachMore').classList.toggle('hidden', co.level >= 3);
    $('coachApply').classList.toggle('hidden', !canApply);
    renderGame();
  }
  function closeCoach(silent) {
    if (!ui.coach) return;
    ui.coach = null;
    $('coachSheet').classList.add('hidden');
    if (!silent) renderGame();
  }
  function coachApply() {
    const co = ui.coach;
    if (!co) return;
    closeCoach(true);
    if (co.kind === 'error') {
      const before = co.wrong.map(snapshot);
      co.wrong.forEach((c) => { game.vals[c] = 0; });
      commit(before);
      renderGame(); save();
    } else if (co.kind === 'reveal') {
      ui.sel = co.cell; placeValue(co.cell, game.solution[co.cell], false);
    } else {
      const s = co.step;
      if (s.place) { ui.sel = s.place[0]; placeValue(s.place[0], s.place[1], false); }
      else {
        const before = [];
        s.elim.forEach(([c, d]) => {
          game.coachElims.push([c, d]);
          if (game.notes[c] & (1 << (d - 1))) { before.push(snapshot(c)); game.notes[c] &= ~(1 << (d - 1)); }
        });
        commit(before);
        renderGame(); save();
        toast(s.elim.length + ' candidat' + (s.elim.length > 1 ? 's éliminés' : ' éliminé'));
      }
    }
  }
  $('hintBtn').addEventListener('click', openCoach);
  $('coachMore').addEventListener('click', coachMore);
  $('coachClose').addEventListener('click', () => closeCoach());
  $('coachApply').addEventListener('click', coachApply);

  /* ================= Académie ================= */
  let lessonState = null;
  function techState(t) { const x = tech(t); return x.ex >= 3 ? 'mastered' : x.ex >= 1 ? 'learned' : 'new'; }
  onShow.academy = function () {
    const list = $('lessonList');
    list.innerHTML = '';
    let tier = '';
    window.LESSONS.forEach((L, i) => {
      if (L.tier !== tier) { tier = L.tier; list.appendChild(h('div', { class: 'eyebrow tier' }, esc(tier))); }
      const st = techState(L.tech);
      const x = tech(L.tech);
      const label = st === 'mastered' ? 'Maîtrisée' : st === 'learned' ? 'Apprise · ' + Math.min(x.ex, 3) + '/3' : 'À découvrir';
      const b = h('button', { class: 'card lesson-item ' + st },
        '<span class="lvl">' + (st === 'mastered' ? '<svg class="ic"><use href="#i-check"/></svg>' : i + 1) + '</span>' +
        '<span class="card-text"><strong>' + esc(E.TECHS[L.tech].name) + '</strong><span class="muted">' + esc(L.summary) + '</span><span class="muted">' + label + '</span></span>');
      b.addEventListener('click', () => openLesson(L));
      list.appendChild(b);
    });
    $('academySub').textContent = masteredCount() + ' / ' + E.TECH_ORDER.length + ' maîtrisées';
  };
  function openLesson(L) {
    lessonState = { L, ex: null, hints: 0, fails: 0, solved: false, token: 0 };
    $('lessonTitle').textContent = E.TECHS[L.tech].name;
    $('lessonTier').textContent = L.tier;
    $('lessonBody').innerHTML = '<p class="lead">' + esc(L.summary) + '</p>' + L.body.map((p) => '<p>' + esc(p) + '</p>').join('') + '<p class="tip">💡 ' + esc(L.tip) + '</p>';
    show('lesson');
    loadExercise();
  }
  onShow.lesson = function () { if (lessonState) renderDots(); };
  function renderDots() {
    const x = tech(lessonState.L.tech).ex;
    $('exDots').innerHTML = [0, 1, 2].map((i) => '<i' + (i < x ? ' class="f"' : '') + '></i>').join('');
  }
  async function loadExercise() {
    const ls = lessonState;
    const token = ++ls.token;
    exZoom.reset();
    ls.ex = null; ls.hints = 0; ls.fails = 0; ls.solved = false;
    $('exPrompt').className = 'ex-prompt';
    $('exPrompt').textContent = 'Préparation de l\'exercice…';
    $('exBoard').innerHTML = '';
    $('exBoard').style.opacity = '.3';
    $('exNext').disabled = true; $('exHint').disabled = true;
    renderDots();
    let ex = null;
    try { ex = await run('exercise', { tech: ls.L.tech, seed: Math.random().toString(36).slice(2) }); } catch (e) { ex = null; }
    if (token !== ls.token || lessonState !== ls) return;
    $('exBoard').style.opacity = '';
    $('exNext').disabled = false; $('exHint').disabled = false;
    if (!ex) { $('exPrompt').textContent = 'Pas de position trouvée cette fois. Touche « Exercice suivant ».'; return; }
    ls.ex = ex;
    $('exPrompt').textContent = ex.step.place
      ? 'Touche la case où cette technique permet de placer un chiffre.'
      : 'Touche une case d\'où cette technique élimine un candidat.';
    renderExercise();
  }
  function renderExercise(level) {
    const ls = lessonState, ex = ls.ex;
    if (!ex) return;
    const cands = {};
    ex.vals.forEach((v, c) => { if (!v) cands[c] = ex.cands[c]; });
    let hl = { active: false, cands };
    if (level) {
      hl = stepHighlight(ex.step, level, 9, ex.vals, ex.elims);
      if (level < 3) hl.cands = cands;
      else for (const c in cands) if (hl.cands[c] == null) hl.cands[c] = cands[c];
    }
    renderBoard($('exBoard'), {
      n: 9, vals: ex.vals, given: ex.vals.map((v, c) => !!ex.puzzle[c]), notes: ex.cands, sel: -1, highlight: false, hl,
    });
    if (!level) $('exBoard').classList.remove('coaching');
  }
  $('exBoard').addEventListener('click', (e) => {
    const ls = lessonState;
    const cell = e.target.closest('.cell');
    if (exZoom.consumeClick()) return;
    if (!cell || !ls || !ls.ex || ls.solved) return;
    const c = +cell.dataset.c, s = ls.ex.step;
    if (ls.ex.vals[c]) return;
    const ok = s.place ? s.place[0] === c : s.elim.some((x) => x[0] === c);
    if (ok) {
      ls.solved = true;
      fx.unit();
      if (ls.hints < 3) {
        tech(ls.L.tech).ex++;
        const b = checkBadges(null, 0);
        if (b.length) setTimeout(() => toast('Badge débloqué : ' + b.map((x) => x.em + ' ' + x.name).join(', '), 3200), 600);
        save();
      }
      $('exPrompt').className = 'ex-prompt ok';
      $('exPrompt').textContent = 'Bravo ! ' + s.text;
      renderExercise(3);
      renderDots();
      if (tech(ls.L.tech).ex === 3 && ls.hints < 3) toast(E.TECHS[ls.L.tech].name + ' maîtrisée !', 3000);
    } else {
      ls.fails++;
      fx.err();
      cell.classList.remove('shake'); void cell.offsetWidth; cell.classList.add('shake');
      $('exPrompt').className = 'ex-prompt ko';
      $('exPrompt').textContent = ls.fails >= 2 ? 'Pas ici. ' + s.hint1 : 'Pas ici, réessaie.';
      if (ls.fails >= 2 && ls.hints < 1) { ls.hints = 1; renderExercise(1); }
    }
  });
  $('exHint').addEventListener('click', () => {
    const ls = lessonState;
    if (!ls || !ls.ex || ls.solved) return;
    ls.hints = Math.min(3, ls.hints + 1);
    const s = ls.ex.step;
    $('exPrompt').className = 'ex-prompt';
    if (ls.hints === 1) $('exPrompt').textContent = s.hint1;
    else if (ls.hints === 2) $('exPrompt').textContent = s.hint2;
    else { ls.solved = true; $('exPrompt').textContent = s.text; }
    renderExercise(ls.hints);
  });
  $('exNext').addEventListener('click', loadExercise);

  /* ================= Progrès ================= */
  onShow.stats = function () {
    const xp = S.profile.xp, lp = levelProgress(xp);
    $('statLevel').textContent = lp.L;
    ringSet($('statRing'), xp);
    $('statRank').textContent = rankOf(lp.L);
    $('statXp').textContent = xp + ' XP au total';
    $('statXpBar').style.width = lp.pct + '%';
    $('statNext').textContent = lp.toNext + ' XP avant le niveau ' + (lp.L + 1);
    const c = S.counters;
    const kp = [
      [c.wins, 'grilles résolues'], [liveStreak() + ' j', 'série · record ' + S.profile.bestStreak], [fmtHours(c.timeTotal), 'temps de jeu'],
      [c.perfect, 'sans faute'], [c.dailyWins, 'défis du jour'], [masteredCount() + '/' + E.TECH_ORDER.length, 'techniques'],
    ];
    $('kpis').innerHTML = kp.map((k) => '<div class="kpi"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>').join('');
    renderChart();
    let rec = '<tr><th></th><th>4×4</th><th>6×6</th><th>9×9</th></tr>';
    DIFFS.forEach((d, i) => {
      rec += '<tr><td>' + d + '</td>' + [4, 6, 9].map((n) => '<td>' + (i > E.MAX_DIFF[n] ? '<span class="muted">·</span>' : S.best[n + '-' + i] ? fmtTime(S.best[n + '-' + i]) : '<span class="muted">—</span>') + '</td>').join('') + '</tr>';
    });
    $('records').innerHTML = rec;
    const got = BADGES.filter((b) => S.badges[b.id]).length;
    $('badgeCount').textContent = got + ' / ' + BADGES.length;
    $('badges').innerHTML = BADGES.map((b) => '<div class="badge' + (S.badges[b.id] ? ' got' : '') + '"><span class="em">' + b.em + '</span><strong>' + b.name + '</strong><span>' + b.desc + '</span></div>').join('');
    $('history').innerHTML = S.history.length
      ? S.history.slice(0, 40).map((x) => '<li><span>' + shortDate(x.date) + ' · ' + x.n + '×' + x.n + ' ' + DIFFS[x.diff] + (x.daily ? ' ☀️' : '') + '</span><span>' + fmtTime(x.time) + ' · <span class="xp">+' + x.xp + '</span></span></li>').join('')
      : '<li class="muted">Aucune partie terminée pour l\'instant.</li>';
  };
  function fmtHours(s) { const hh = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return hh ? hh + ' h ' + m : m + ' min'; }
  function renderChart() {
    const pts = S.history.slice(0, 24).reverse();
    if (pts.length < 2) { $('chart').innerHTML = '<div class="empty">Termine quelques grilles pour voir ta courbe.</div>'; return; }
    const W = 320, H = 120, pad = 4, max = Math.max(...pts.map((p) => p.time));
    const bw = (W - pad * 2) / pts.length;
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">';
    pts.forEach((p, i) => {
      const bh = Math.max(3, ((H - 18) * p.time) / max);
      const op = 0.35 + (p.diff / 5) * 0.65;
      svg += '<rect x="' + (pad + i * bw + 2) + '" y="' + (H - 14 - bh) + '" width="' + Math.max(2, bw - 4) + '" height="' + bh + '" rx="3" fill="var(--accent)" opacity="' + op.toFixed(2) + '"><title>' + DIFFS[p.diff] + ' ' + p.n + '×' + p.n + ' · ' + fmtTime(p.time) + '</title></rect>';
    });
    svg += '<text x="' + pad + '" y="' + (H - 2) + '" font-size="10" fill="var(--muted)">plus ancien</text><text x="' + (W - pad) + '" y="' + (H - 2) + '" font-size="10" fill="var(--muted)" text-anchor="end">récent · max ' + fmtTime(max) + '</text></svg>';
    $('chart').innerHTML = svg;
  }

  /* ================= Réglages ================= */
  const SETTINGS = [
    { k: 'theme', label: 'Thème', opts: [['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']] },
    { k: 'errors', label: 'Erreurs', sub: 'Afficher les erreurs dès la saisie', opts: [['instant', 'Visibles'], ['hidden', 'Masquées']] },
    { k: 'highlight', label: 'Surlignage', sub: 'Ligne, colonne, bloc et chiffres identiques' },
    { k: 'autoClean', label: 'Nettoyage des notes', sub: 'Retire le chiffre des notes voisines' },
    { k: 'timer', label: 'Chronomètre visible' },
    { k: 'haptics', label: 'Vibrations' },
    { k: 'sound', label: 'Sons' },
  ];
  onShow.settings = function () {
    const box = $('settingsList');
    box.innerHTML = '';
    SETTINGS.forEach((s) => {
      const row = h('div', { class: 'set-row' }, '<label>' + s.label + (s.sub ? '<small>' + s.sub + '</small>' : '') + '</label>');
      if (s.opts) {
        const seg = h('div', { class: 'seg' });
        s.opts.forEach(([v, l]) => {
          const b = h('button', { class: S.settings[s.k] === v ? 'on' : '' }, l);
          b.addEventListener('click', () => { S.settings[s.k] = v; save(true); applyTheme(); onShow.settings(); });
          seg.appendChild(b);
        });
        row.appendChild(seg);
      } else {
        const sw = h('button', { class: 'switch' + (S.settings[s.k] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!S.settings[s.k]), 'aria-label': s.label });
        sw.addEventListener('click', () => { S.settings[s.k] = !S.settings[s.k]; save(true); onShow.settings(); if (s.k === 'haptics') buzz(15); });
        row.appendChild(sw);
      }
      box.appendChild(row);
    });
    $('version').textContent = 'Version ' + VERSION + ' · données stockées sur cet appareil';
  };
  $('exportBtn').addEventListener('click', () => {
    save(true);
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'sudoku-sauvegarde-' + dayKey() + '.json' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Sauvegarde exportée');
  });
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.v !== 1 || !data.profile) throw new Error('format');
      if (!(await confirmBox('Importer ?', 'Tes données actuelles seront remplacées par celles du fichier.', 'Importer', true))) return;
      S = merge(defaults(), data);
      save(true); applyTheme(); toast('Sauvegarde importée'); onShow.settings();
    } catch (err) { toast('Fichier invalide'); }
  });
  $('resetBtn').addEventListener('click', async () => {
    if (!(await confirmBox('Tout effacer ?', 'Progression, historique, badges et partie en cours seront supprimés définitivement.', 'Effacer', true))) return;
    S = defaults(); game = null; save(true); applyTheme(); toast('Données effacées'); show('home');
  });

  /* ================= Démarrage ================= */
  applyTheme();
  if (S.current) loadGame(S.current);
  const start = (location.hash || '').slice(1);
  history.replaceState({ s: 'home' }, '', '#home');
  show('home', false);
  if (start === 'game' && game) show('game');
  else if (['academy', 'stats', 'settings'].indexOf(start) >= 0) show(start);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  window.addEventListener('pagehide', () => save(true));
})();
