/* Sudoku : application (interface, partie, coach, académie, progression). */
(function () {
  'use strict';
  const E = window.SudokuEngine;
  const I = window.I18N, t = I.t, tp = I.tp;
  I.translateDOM();
  const DIFFS = E.DIFFS;
  const $ = (id) => document.getElementById(id);
  const VERSION = '1.7.0';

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
  function shortDate(ts) { const d = new Date(ts); return d.getDate() + ' ' + I.month(d.getMonth()); }
  function pct(v) { return t('{n} %', { n: (v < 0 ? '−' : '+') + Math.abs(v) }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ================= Stockage ================= */
  const KEY = 'sudoku.v1';
  function defaults() {
    return {
      v: 1,
      settings: { lang: 'auto', theme: 'auto', errors: 'instant', highlight: true, autoClean: true, timer: true, haptics: true, sound: false, chatty: true },
      profile: { xp: 0, streak: 0, bestStreak: 0, lastWinDay: null, created: Date.now() },
      counters: { played: 0, wins: 0, timeTotal: 0, hints: 0, perfect: 0, dailyWins: 0 },
      best: {}, history: [], badges: {}, techs: {}, daily: {}, current: null, shelf: [], last: { n: 9, diff: 2 },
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
      worker.postMessage({ id, type, args, lang: I.lang });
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
    HOOK('screen', name);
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
  /* Points d'extension pour la version publique (Senseidoku) : sans effet ici. */
  function HOOK(name, ...args) { const f = window.AppHooks && window.AppHooks[name]; return f ? f(...args) : undefined; }
  function gate(kind, go) { Promise.resolve(HOOK('gate', kind)).then((ok) => { if (ok !== false) go(); }, go); }
  function openModal(html, onBind) {
    $('modalCard').innerHTML = html;
    $('modal').classList.remove('hidden');
    if (onBind) onBind($('modalCard'));
  }
  function closeModal() { $('modal').classList.add('hidden'); }
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !$('modal').dataset.locked) closeModal(); });
  function confirmBox(title, text, okLabel, danger) {
    return new Promise((res) => {
      openModal('<h2>' + title + '</h2><p>' + text + '</p><div class="btns"><button class="btn" data-r="0">' + t('Annuler') + '</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-r="1">' + okLabel + '</button></div>', (card) => {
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
  const RANKS = [[1, t('Novice')], [4, t('Apprenti')], [8, t('Logicien')], [13, t('Tacticien')], [19, t('Stratège')], [26, t('Virtuose')], [35, t('Maître')], [45, t('Grand Maître')], [60, t('Légende')]];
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
  const SIZE_F = { 4: 0.3, 6: 0.6, 8: 0.85, 9: 1, 10: 1.3, 12: 1.8, 15: 2.6, 16: 3 };
  const TARGET_MIN = [5, 8, 12, 20, 32, 50];
  function computeXp(g, elapsed) {
    const base = BASE_XP[g.diff] * (SIZE_F[g.n] || 1) * (g.reg ? 1.15 : 1);
    const lines = [[t('Grille {diff} {name}', { diff: DIFFS[g.diff], name: fmtName(g) }), Math.round(base) + ' XP']];
    let mult = 1;
    if (!g.errors) { mult += 0.25; lines.push([t('Sans erreur'), '+25 %']); }
    if (!g.hints) { mult += 0.25; lines.push([t('Sans indice'), '+25 %']); }
    else { const p = Math.min(0.6, g.hints * 0.1); mult -= p; lines.push([t('Coach ({n})', { n: g.hints }), pct(-Math.round(p * 100))]); }
    if (g.hypoCount) { const p = Math.min(0.2, g.hypoCount * 0.05); mult -= p; lines.push([t('Hypothèses ({n})', { n: g.hypoCount }), pct(-Math.round(p * 100))]); }
    const target = TARGET_MIN[g.diff] * 60 * Math.pow(g.n / 9, 2.2);
    if (elapsed < target) { const b = 0.5 * (1 - elapsed / target); mult += b; lines.push([t('Rapidité'), pct(Math.round(b * 100))]); }
    const st = Math.min(0.5, 0.05 * liveStreak());
    if (st > 0) { mult += st; lines.push([t('Série de jours'), pct(Math.round(st * 100))]); }
    let xp = base * Math.max(0.4, mult);
    if (g.daily) { xp *= 1.5; lines.push([t('Défi du jour'), '×' + I.num(1.5)]); }
    return { xp: Math.max(1, Math.round(xp)), lines };
  }

  const BADGES = [
    { id: 'first', em: '🌱', name: t('Premiers pas'), desc: t('Terminer une grille'), t: () => S.counters.wins >= 1 },
    { id: 'w10', em: '🔟', name: t('Habitué'), desc: t('10 grilles terminées'), t: () => S.counters.wins >= 10 },
    { id: 'w50', em: '🏅', name: t('Assidu'), desc: t('50 grilles terminées'), t: () => S.counters.wins >= 50 },
    { id: 'w100', em: '🏆', name: t('Centurion'), desc: t('100 grilles terminées'), t: () => S.counters.wins >= 100 },
    { id: 'perfect', em: '💎', name: t('Sans faute'), desc: t('9×9 Moyen ou plus, sans erreur ni indice'), t: (g) => g && g.n === 9 && g.diff >= 2 && !g.errors && !g.hints },
    { id: 'hard', em: '🧠', name: t('Tête froide'), desc: t('Terminer un 9×9 Difficile'), t: (g) => g && g.n === 9 && g.diff >= 3 },
    { id: 'expert', em: '⚡', name: t('Expert'), desc: t('Terminer un 9×9 Expert'), t: (g) => g && g.n === 9 && g.diff >= 4 },
    { id: 'diabolic', em: '😈', name: t('Diabolique'), desc: t('Terminer un 9×9 Diabolique'), t: (g) => g && g.n === 9 && g.diff === 5 },
    { id: 'crown', em: '👑', name: t('Couronne'), desc: t('Diabolique sans indice'), t: (g) => g && g.n === 9 && g.diff === 5 && !g.hints },
    { id: 'fastEasy', em: '⏱️', name: t('Éclair'), desc: t('9×9 Facile en moins de 4 min'), t: (g, s) => g && g.n === 9 && g.diff === 1 && s < 240 },
    { id: 'fastMed', em: '🚀', name: t('Fusée'), desc: t('9×9 Moyen en moins de 8 min'), t: (g, s) => g && g.n === 9 && g.diff === 2 && s < 480 },
    { id: 's3', em: '🔥', name: t('Lancé'), desc: t('Série de 3 jours'), t: () => S.profile.streak >= 3 },
    { id: 's7', em: '📅', name: t('Semaine parfaite'), desc: t('Série de 7 jours'), t: () => S.profile.streak >= 7 },
    { id: 's30', em: '🌕', name: t('Mois de feu'), desc: t('Série de 30 jours'), t: () => S.profile.streak >= 30 },
    { id: 'daily1', em: '☀️', name: t('Rendez-vous'), desc: t('Réussir un défi du jour'), t: () => S.counters.dailyWins >= 1 },
    { id: 'daily10', em: '🗓️', name: t('Fidèle'), desc: t('10 défis du jour'), t: () => S.counters.dailyWins >= 10 },
    { id: 'giant', em: '🐘', name: t('Géant'), desc: t('Terminer une grille 12×12 ou plus'), t: (g) => g && g.n >= 12 },
    { id: 'jigsaw', em: '🧷', name: t('Casse-tête'), desc: t('Terminer une grille Puzzle'), t: (g) => g && !!g.reg },
    { id: 'sizes', em: '🧩', name: t('Touche-à-tout'), desc: t('Terminer un 4×4, un 6×6 et un 9×9'), t: () => [4, 6, 9].every((n) => S.history.some((x) => x.n === n)) },
    { id: 'night', em: '🌙', name: t('Oiseau de nuit'), desc: t('Finir une grille entre minuit et 5 h'), t: (g) => g && new Date().getHours() < 5 },
    { id: 'pure', em: '🧊', name: t('Logique pure'), desc: t('9×9 Difficile+ sans indice ni hypothèse'), t: (g) => g && g.n === 9 && g.diff >= 3 && !g.hints && !g.hypoCount },
    { id: 'absurd', em: '🕵️', name: t('Sherlock'), desc: t('Suivre une preuve par l\'absurde avec Sensei'), t: () => (S.counters.absurd || 0) >= 1 },
    { id: 'paper', em: '📷', name: t('Du papier au pixel'), desc: t('Résoudre une grille importée'), t: (g) => g && g.imported },
    { id: 'pilot', em: '✈️', name: t('Pilote'), desc: t('Découvrir un X-Wing'), t: () => tech('xWing').seen + tech('xWing').ex > 0 },
    { id: 'student', em: '📘', name: t('Élève'), desc: t('Réussir un exercice de l\'académie'), t: () => E.TECH_ORDER.some((x) => tech(x).ex > 0) },
    { id: 'grad', em: '🎓', name: t('Diplômé'), desc: t('Maîtriser 5 techniques'), t: () => masteredCount() >= 5 },
    { id: 'sage', em: '🌟', name: t('Grand sage'), desc: t('Maîtriser toutes les techniques'), t: () => masteredCount() >= E.TECH_ORDER.length },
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

  /* Disposition passée au moteur : n, ou { n, reg } pour les blocs irréguliers (Puzzle). */
  function layOf(g) { return g.reg ? { n: g.n, reg: g.reg } : g.n; }
  function lay() { return layOf(game); }
  function fmtName(g) { return g.n + '×' + g.n + (g.reg ? ' ' + t('Puzzle') : ''); }

  /* ================= Accueil ================= */
  let pick = { n: S.last.n, diff: S.last.diff, jig: !!S.last.jig };
  const canJig = (n) => n !== 4 && n <= 9;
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
    $('homeGreeting').textContent = hr < 5 ? t('Bonne nuit') : hr < 18 ? t('Bonjour') : t('Bonsoir');
    const lp = levelProgress(S.profile.xp);
    $('homeLevel').textContent = lp.L;
    ringSet($('homeRing'), S.profile.xp);
    $('homeStreak').textContent = liveStreak();
    $('homeWins').textContent = S.counters.wins;
    $('homeXp').textContent = S.profile.xp;
    renderOngoing();
    renderPicker();
    const di = dailyInfo();
    const d = new Date();
    $('dailyDay').textContent = d.getDate();
    $('dailyMonth').textContent = I.month(d.getMonth());
    $('dailyTitle').textContent = '9×9 · ' + DIFFS[di.diff];
    const done = S.daily[di.key];
    $('dailyMeta').textContent = done ? t('Réussi en {time}', { time: fmtTime(done.time) }) : t('XP ×{x} · une grille par jour', { x: I.num(1.5) });
    $('dailyState').className = 'daily-state' + (done ? ' done' : '');
    $('dailyState').innerHTML = done ? '<svg class="ic"><use href="#i-check"/></svg>' : '';
  };
  function savePick() { S.last = { n: pick.n, diff: pick.diff, jig: pick.jig }; save(true); }
  function renderPicker() {
    if (!E.MAX_DIFF[pick.n]) pick.n = 9;
    if (!canJig(pick.n)) pick.jig = false;
    document.querySelectorAll('#sizeSeg button').forEach((b) => b.classList.toggle('on', +b.dataset.size === pick.n));
    document.querySelectorAll('#shapeSeg button').forEach((b) => { b.classList.toggle('on', (b.dataset.shape === 'jig') === pick.jig); b.disabled = b.dataset.shape === 'jig' && !canJig(pick.n); });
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
  $('shapeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    pick.jig = b.dataset.shape === 'jig'; savePick(); fx.tap(); renderPicker();
  });
  $('playBtn').addEventListener('click', () => newGame({ n: pick.n, diff: pick.diff, jig: pick.jig }));
  /* --- Parties en cours : la partie active + les parties mises de côté --- */
  function gameTitle(g) { return (g.daily ? t('Défi du jour') + ' · ' : g.imported ? t('Papier') + ' · ' : '') + DIFFS[g.diff] + ' ' + fmtName(g); }
  function renderOngoing() {
    const list = (S.current && !S.current.finished ? [S.current] : []).concat(S.shelf);
    const box = $('ongoing');
    box.innerHTML = '';
    $('ongoingHead').classList.toggle('hidden', list.length < 2);
    $('ongoingHead').querySelector('b').textContent = list.length;
    list.forEach((g, i) => {
      const filled = g.vals.filter((v, c) => v && !g.puzzle[c]).length, empty = g.puzzle.filter((v) => !v).length;
      const fresh = !g.elapsed && !filled;
      const card = h('div', { class: 'card card-resume', role: 'button', tabindex: 0, ...(i === 0 ? { id: 'resumeCard' } : {}) },
        '<div class="mini-board"></div><div class="card-text"><span class="eyebrow">' + (fresh ? (g.imported ? t('Importée · à jouer') : t('À jouer')) : t('Reprendre')) + '</span>' +
        '<strong></strong><span class="muted"></span></div>' +
        '<button class="ongoing-x" aria-label="' + t('Supprimer') + '"><svg class="ic"><use href="#i-x"/></svg></button>');
      card.querySelector('strong').textContent = gameTitle(g);
      card.querySelector('.muted').textContent = (fresh ? (g.imported ? t('Importée le {date}', { date: shortDate(g.started) }) : t('Nouvelle grille')) : fmtTime(g.elapsed) + ' · ' + t('{p} % rempli', { p: Math.round((filled / Math.max(1, empty)) * 100) }));
      miniBoard(card.querySelector('.mini-board'), g);
      card.addEventListener('click', (e) => {
        if (e.target.closest('.ongoing-x')) { removeOngoing(g); return; }
        resumeGame(g);
      });
      box.appendChild(card);
    });
  }
  async function removeOngoing(g) {
    if (!(await confirmBox(t('Supprimer cette partie ?'), t('{title} sera retirée de tes parties en cours.', { title: gameTitle(g) }), t('Supprimer'), true))) return;
    if (g === S.current) { S.current = null; game = null; }
    else S.shelf = S.shelf.filter((x) => x !== g);
    save(true); renderOngoing();
  }
  /* Met la partie active de côté (rien n'est perdu). */
  function shelve() {
    const g = S.current;
    // une grille générée jamais touchée ne vaut pas d'être gardée (sauf import ou défi du jour)
    const worth = g && (g.imported || g.daily || g.elapsed > 20 || g.vals.some((v, i) => v && !g.puzzle[i]));
    if (g && !g.finished && worth) { S.shelf.unshift(g); if (S.shelf.length > 20) S.shelf.length = 20; }
    S.current = null;
  }
  function resumeGame(g) {
    if (g !== S.current) {
      S.shelf = S.shelf.filter((x) => x !== g);
      shelve();
      S.current = g;
      save(true);
    }
    loadGame(g); show('game');
  }
  $('dailyCard').addEventListener('click', () => {
    const di = dailyInfo();
    const on = [S.current].concat(S.shelf).find((x) => x && x.daily === di.key && !x.finished);
    if (on) { resumeGame(on); return; }
    if (S.daily[di.key]) { toast(t('Défi du jour déjà réussi. Reviens demain !')); return; }
    newGame({ n: 9, diff: di.diff, code: di.code, daily: di.key });
  });
  $('codeBtn').addEventListener('click', () => {
    openModal('<h2>' + t('Code de grille') + '</h2><p>' + t('Chaque grille a un code (par exemple 9M-K3F9QZ). Saisis-le pour la rejouer.') + '</p><input id="codeIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="9M-XXXXXX"><div class="btns"><button class="btn" id="codeCancel">' + t('Annuler') + '</button><button class="btn primary" id="codeGo">' + t('Jouer') + '</button></div>', (card) => {
      const inp = card.querySelector('#codeIn');
      setTimeout(() => inp.focus(), 50);
      card.querySelector('#codeCancel').onclick = closeModal;
      const go = () => {
        const p = E.parseCode(inp.value);
        if (!p) { inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 300); toast(t('Code invalide')); return; }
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

  async function confirmAbandon() {
    // plus d'abandon : la partie en cours est simplement mise de côté
    if (S.current && !S.current.finished && S.current.vals.some((v, i) => v && !S.current.puzzle[i])) toast(t('Partie en cours mise de côté'));
    return true;
  }
  function makeGame(p, opts) {
    return {
      code: p.code, n: p.n, reg: p.reg || null, diff: opts.diff, daily: opts.daily || null, imported: !!opts.imported,
      puzzle: p.puzzle, solution: p.solution, vals: p.puzzle.slice(), notes: new Array(p.n * p.n).fill(0),
      elapsed: 0, errors: 0, hints: 0, coachElims: [], undo: [], redo: [], finished: false, started: Date.now(),
    };
  }
  function startGame(p, opts) {
    // point d'extension « newGrid » : Senseidoku peut placer une pub avant la grille (jamais pendant)
    gate('newGrid', () => {
      S.counters.played++;
      shelve();
      S.current = makeGame(p, opts);
      save();
      loadGame(S.current);
      if (current === 'game') onShow.game(); else show('game');
    });
  }
  async function newGame(opts) {
    if (!(await confirmAbandon())) return;
    const btn = $('playBtn');
    btn.disabled = true; btn.textContent = t('Génération…');
    let p;
    try { p = await run('generate', { n: opts.n, diff: opts.diff, code: opts.code || E.makeCode(opts.n, opts.diff, null, opts.jig) }); }
    catch (e) { toast(t('Erreur de génération')); btn.disabled = false; btn.textContent = t('Jouer'); return; }
    btn.disabled = false; btn.textContent = t('Jouer');
    if (!opts.daily) S.last = { n: opts.n, diff: opts.diff, jig: !!opts.jig };
    startGame(p, opts);
  }
  function loadGame(g) {
    game = g;
    ui.sel = -1; ui.notes = false; ui.paused = false; ui.lastMove = Date.now(); ui.errStreak = 0;
    if (typeof closeCoach === 'function') closeCoach(true);
  }
  function leaveGame() {
    stopTick();
    closeCoach(true);
    save(true);
  }
  onShow.game = function () {
    if (!game) return;
    $('gameTitle').textContent = (game.daily ? t('Défi') + ' · ' : game.imported ? t('Papier') + ' · ' : '') + DIFFS[game.diff];
    $('gameSub').textContent = fmtName(game) + ' · ' + game.code;
    $('timerBtn').classList.toggle('notime', !S.settings.timer);
    buildPad();
    gameZoom.reset();
    setPaused(false);
    renderGame();
    if (!game.elapsed && Math.random() < 0.5) setTimeout(() => quip('neutral', pickOne([t('Bonne chance ! Je suis dans le coin.'), t('Que la logique soit avec toi.'), t('Appelle-moi si besoin. Sensei.')])), 600);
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
  function renderBoard(el, m) {
    const n = m.n, g = E.geometry(m.reg ? { n, reg: m.reg } : n);
    el.style.setProperty('--n', n);
    el.classList.toggle('big', n > 9);
    const nc = g.bc, nr = g.br;
    const hl = m.hl || {};
    const selV = m.sel >= 0 ? m.vals[m.sel] : 0;
    let html = '';
    for (let c = 0; c < n * n; c++) {
      const r = g.rowOf[c], k = g.colOf[c];
      const cls = ['cell'];
      if (k !== n - 1 && g.boxOf[c] !== g.boxOf[c + 1]) cls.push('bR');
      if (r !== n - 1 && g.boxOf[c] !== g.boxOf[c + n]) cls.push('bB');
      if (k === n - 1) cls.push('eR');
      if (r === n - 1) cls.push('eB');
      const v = m.vals[c];
      if (v) cls.push(m.given[c] ? 'given' : 'user');
      if (v && m.hyp && m.hyp.has(c)) cls.push('hyp');
      if (hl.chain && hl.chain.has(c)) cls.push('chain');
      if (m.errs && m.errs.has(c)) cls.push('err');
      if (m.flag && m.flag.has(c)) cls.push('flag');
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
      else if (hl.ghosts && hl.ghosts[c]) inner = '<span class="v ghost-h">' + hl.ghosts[c] + '</span>';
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
    const hy = game.hypo;
    for (let c = 0; c < game.vals.length; c++) {
      if (hy && game.vals[c] !== hy.vals[c]) continue;   // les paris ne sont pas jugés
      if (game.vals[c] && !game.puzzle[c] && game.vals[c] !== game.solution[c]) s.add(c);
    }
    return s;
  }
  function renderGame() {
    if (!game) return;
    const given = game.puzzle.map((v) => !!v);
    renderBoard($('board'), {
      n: game.n, reg: game.reg, vals: game.vals, given, notes: game.notes, sel: ui.sel,
      highlight: S.settings.highlight,
      errs: S.settings.errors === 'instant' || ui.showErrs ? wrongSet() : null,
      hl: coach.hl, pop: ui.pop, wave: ui.wave, hyp: hypoCells(),
    });
    ui.pop = -1; ui.wave = null;
    $('timer').textContent = fmtTime(game.elapsed);
    updatePad(); updateMeta();
    $('notesBtn').classList.toggle('on', ui.notes);
    $('notesPill').textContent = ui.notes ? 'ON' : 'OFF';
    $('undoBtn').disabled = !game.undo.length || (game.hypo && game.undo.length <= game.hypo.undoLen);
    const hy = game.hypo;
    $('hypoBar').classList.toggle('hidden', !hy);
    $('hypoBtn').classList.toggle('on', !!hy);
    if (hy) $('hypoLabel').textContent = hy.anchor ? t('Pari : {c} = {d}', { c: E.cellName(E.geometry(lay()), hy.anchor[0]), d: hy.anchor[1] }) : t('Pari : joue un chiffre');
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
    pad.style.setProperty('--cols', game.n > 9 ? Math.ceil(game.n / 2) : game.n);
    pad.classList.toggle('wide', game.n < 9);
    pad.classList.toggle('two', game.n > 9);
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
    if (c < 0) { toast(t('Sélectionne une case')); return; }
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
    const g = E.geometry(lay());
    const before = [snapshot(c)];
    if (S.settings.autoClean) for (const p of g.peers[c]) if (game.notes[p] & (1 << (d - 1))) before.push(snapshot(p));
    game.vals[c] = d; game.notes[c] = 0;
    if (S.settings.autoClean) for (const p of g.peers[c]) game.notes[p] &= ~(1 << (d - 1));
    commit(before);
    ui.pop = c;
    if (game.hypo) {
      if (!game.hypo.anchor) game.hypo.anchor = [c, d];
      fx.tap(); onMove(true); renderGame(); save();
      watchHypo();
      if (game.vals.every((v, i) => v === game.solution[i])) { game.hypo = null; win(); }
      return;
    }
    const wrong = d !== game.solution[c];
    onMove(!wrong || !byUser);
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
  function clearNotes() {
    if (!game || game.finished) return;
    const cells = [];
    game.notes.forEach((m, c) => { if (m) cells.push(c); });
    if (!cells.length) { toast(t('Aucune note à effacer')); return; }
    const before = cells.map(snapshot);
    cells.forEach((c) => { game.notes[c] = 0; });
    commit(before); fx.tap(); renderGame(); save();
    toast(tp(cells.length, '{n} case vidée · « Annuler » pour revenir', '{n} cases vidées · « Annuler » pour revenir'));
  }
  function undo() {
    if (!game || !game.undo.length || game.finished) return;
    if (game.hypo && game.undo.length <= game.hypo.undoLen) { toast(t('Abandonne l\'hypothèse pour revenir plus loin')); return; }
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
    const hc = hypoCells();
    const cands = E.candidates(lay(), game.vals.map((v, c) => (v === game.solution[c] || game.puzzle[c] || hc.has(c) ? v : 0)), known());
    const before = [];
    for (let c = 0; c < cands.length; c++) if (!game.vals[c]) { before.push(snapshot(c)); game.notes[c] = cands[c]; }
    commit(before); renderGame(); save();
    toast(t('Notes remplies'));
  }

  $('board').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (gameZoom.consumeClick()) return;
    if (!cell || !game || ui.paused) return;
    if (coach.await) { coach.await(+cell.dataset.c); return; }
    if (coach.open) closeCoach();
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
      [t('Zoomer la grille (+)'), () => gameZoom.step(1.5)],
      [t('Dézoomer la grille (−)'), () => gameZoom.step(1 / 1.5)],
      [t('Remplir toutes les notes'), fillNotes],
      [t('Rétablir'), redo],
      [t('Vérifier la grille'), () => {
        const w = wrongSet();
        if (!w.size) { toast(t('Aucune erreur pour l\'instant')); return; }
        ui.showErrs = true; renderGame();
        toast(tp(w.size, '{n} erreur signalée', '{n} erreurs signalées'));
        setTimeout(() => { ui.showErrs = false; renderGame(); }, 2500);
      }],
      [t('Copier le code de la grille'), () => {
        const done = () => toast(t('Code copié : {code}', { code: game.code }));
        if (navigator.clipboard) navigator.clipboard.writeText(game.code).then(done, () => toast(game.code, 4000)); else toast(game.code, 4000);
      }],
      [t('Effacer toutes les notes'), clearNotes],
      [t('Recommencer la grille'), async () => {
        if (!(await confirmBox(t('Recommencer ?'), t('Toutes tes saisies seront effacées. Le chrono continue.'), t('Recommencer'), true))) return;
        game.vals = game.puzzle.slice(); game.notes = game.notes.map(() => 0); game.undo = []; game.redo = []; game.coachElims = []; game.hypo = null;
        renderGame(); save();
      }],
      [t('Abandonner'), async () => {
        if (!(await confirmBox(t('Abandonner ?'), t('La partie ne sera pas comptée comme réussie.'), t('Abandonner'), true))) return;
        S.current = null; game = null; save(true); show('home');
      }],
    ]);
  });
  document.addEventListener('keydown', (e) => {
    if (current !== 'game' || !game || !$('modal').classList.contains('hidden')) return;
    const n = game.n;
    if (/^[1-9]$/.test(e.key) && +e.key <= n) { input(+e.key); return; }
    if (n > 9 && /^[a-g]$/i.test(e.key) && 9 + parseInt(e.key, 17) - 9 <= n) { input(parseInt(e.key, 17)); return; }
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
      if (S.settings.errors !== 'instant') toast(t('La grille est pleine mais contient des erreurs'));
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
    const bk = g.n + (g.reg ? 'P' : '') + '-' + g.diff;
    const record = !S.best[bk] || secs < S.best[bk];
    if (record) S.best[bk] = secs;
    S.history.unshift({ date: Date.now(), n: g.n, diff: g.diff, code: g.code, time: secs, errors: g.errors, hints: g.hints, xp, daily: !!g.daily, reg: g.reg ? 1 : 0 });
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
        '<div class="win-hero"><span class="eyebrow">' + t('Grille résolue') + (record ? ' · ' + t('nouveau record') : '') + '</span>' +
        '<div class="big">+' + xp + ' XP</div><span class="muted">' + t('{diff} {name} en {time}', { diff: DIFFS[g.diff], name: fmtName(g), time: fmtTime(secs) }) + '</span></div>' +
        (after > before ? '<div class="levelup">' + t('Niveau {n} atteint · {rank}', { n: after, rank: rankOf(after) }) + '</div>' : '') +
        '<ul class="win-lines">' + lines.map((l) => '<li><span>' + l[0] + '</span><b>' + l[1] + '</b></li>').join('') +
        '<li><span>' + t('Erreurs') + '</span><b>' + g.errors + '</b></li><li><span>' + t('Série') + '</span><b>' + t('{n} j', { n: p.streak }) + '</b></li></ul>' +
        (badges.length ? '<div class="win-badges">' + badges.map((b) => '<span>' + b.em + ' ' + b.name + '</span>').join('') + '</div>' : '') +
        '<div class="btns"><button class="btn" id="winHome">' + t('Accueil') + '</button><button class="btn primary" id="winNext">' + t('Nouvelle grille') + '</button></div>',
        (card) => {
          card.querySelector('#winHome').onclick = () => { delete $('modal').dataset.locked; closeModal(); game = null; show('home'); HOOK('afterWin', g); };
          card.querySelector('#winNext').onclick = () => { delete $('modal').dataset.locked; closeModal(); HOOK('afterWin', g); newGame({ n: g.n, diff: g.diff, jig: !!g.reg }); };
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
    const chip = h('button', { class: 'zoom-chip hidden', 'aria-label': t('Réinitialiser le zoom') });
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
      chip.textContent = I.num(z.s, 1) + '× · ↺';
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

  /* ================= Sensei, le maître des grilles ================= */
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

  /* --- Visage --- */
  function faceSVG(mood) {
    const eye = (x) => {
      if (mood === 'happy') return '<path d="M' + (x - 6) + ' 31 Q' + x + ' 24 ' + (x + 6) + ' 31" class="g-line"/>';
      if (mood === 'laugh') return '<path d="M' + (x - 6) + ' 26 L' + (x + 4) + ' 30 L' + (x - 6) + ' 34" class="g-line"/>';
      if (mood === 'sly' && x < 32) return '<path d="M' + (x - 6) + ' 31 L' + (x + 6) + ' 31" class="g-line"/>';
      const r = mood === 'wow' ? 8 : 7;
      const px = mood === 'think' ? 2.5 : mood === 'sly' ? 2 : 0;
      const py = mood === 'think' ? -3 : mood === 'sad' ? 2.5 : 0;
      const pr = mood === 'wow' ? 2.6 : 3.4;
      return '<g class="g-eye"><ellipse cx="' + x + '" cy="30" rx="' + (r - 1) + '" ry="' + r + '" fill="#fff"/><circle cx="' + (x + px) + '" cy="' + (30 + py) + '" r="' + pr + '" fill="#15161a"/></g>';
    };
    const mouths = {
      neutral: '<path d="M25 44 Q32 49 39 44" class="g-line"/>',
      happy: '<path d="M22 41 Q32 55 42 41 Z" fill="#15161a"/>',
      laugh: '<path d="M21 40 Q32 57 43 40 Z" fill="#15161a"/>',
      think: '<path d="M26 46 L37 44" class="g-line"/>',
      wow: '<ellipse cx="32" cy="46" rx="4" ry="5" fill="#15161a"/>',
      sly: '<path d="M24 45 Q34 49 41 41" class="g-line"/>',
      sad: '<path d="M25 48 Q32 42 39 48" class="g-line"/>',
    };
    // Sensei : bandeau noué, sourcils et barbiche blancs
    const brows = mood === 'sad' ? '<path d="M15 21 L27 24 M49 21 L37 24" class="g-brow"/>'
      : mood === 'sly' ? '<path d="M15 23 Q21 21 27 23 M36 20 L48 23" class="g-brow"/>'
      : mood === 'wow' ? '<path d="M15 19 Q21 15 27 19 M37 19 Q43 15 49 19" class="g-brow"/>'
      : '<path d="M15 22 Q21 19 27 22 M37 22 Q43 19 49 22" class="g-brow"/>';
    const extra = mood === 'think' ? '<circle cx="56" cy="5" r="2.2" class="g-dot"/><circle cx="61" cy="0" r="1.6" class="g-dot"/>' : '';
    return '<svg viewBox="0 0 64 64" class="g-svg ' + mood + '">' +
      '<rect x="5" y="9" width="54" height="50" rx="17" class="g-body"/>' +
      '<path d="M7.2 12.5 Q32 9.5 56.8 12.5 L58.6 18.5 Q32 15.5 5.4 18.5 Z" class="s-band"/>' +
      '<path d="M55 14 L63 9.5 L61.5 16.5 Z M55 16 L62.5 22.5 L56.5 21.5 Z" class="s-band"/><circle cx="55.5" cy="15.2" r="2.4" class="s-band"/>' +
      brows + eye(22) + eye(42) + (mouths[mood] || mouths.neutral) +
      '<path d="M27.5 52.5 Q32 63 36.5 52.5 Q32 55 27.5 52.5 Z" class="s-beard"/>' + extra + '</svg>';
  }
  const MOOD_LABEL = { neutral: t('maître des grilles'), happy: t('ravi'), laugh: t('hilare'), think: t('réfléchit…'), wow: t('stupéfait'), sly: t('malicieux'), sad: t('perplexe') };
  const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
  $('hintFace').innerHTML = faceSVG('neutral');

  /* --- Dialogue --- */
  const coach = { open: false, hl: null, await: null, typing: null };
  let quipT = null;
  function say(mood, text, choices, opts) {
    opts = opts || {};
    coach.open = true;
    coach.hl = opts.hl || null;
    coach.await = opts.await || null;
    $('gQuip').classList.add('hidden'); clearTimeout(quipT);
    const sheet = $('coachSheet');
    sheet.classList.remove('hidden');
    $('gFace').innerHTML = faceSVG(mood);
    $('gMood').textContent = MOOD_LABEL[mood] || '';
    // effet machine à écrire
    const el = $('gText');
    clearInterval(coach.typing);
    let i = 0;
    el.textContent = '';
    coach.typing = setInterval(() => {
      i += 2;
      el.textContent = text.slice(0, i);
      if (i >= text.length) clearInterval(coach.typing);
    }, 14);
    el.onclick = () => { clearInterval(coach.typing); el.textContent = text; };
    const box = $('gChoices');
    box.innerHTML = '';
    box.className = 'g-choices' + (opts.digits ? ' digits' : '');
    (choices || []).forEach((ch) => {
      const b = h('button', { class: 'g-chip' + (ch.primary ? ' primary' : '') + (ch.ghost ? ' ghost' : '') }, esc(ch.label));
      b.addEventListener('click', () => { fx.tap(); ch.fn(); });
      box.appendChild(b);
    });
    renderGame();
  }
  function think(text, then) {
    say('think', text, []);
    setTimeout(then, 750 + Math.random() * 600);
  }
  function closeCoach(silent) {
    if (!coach.open) return;
    coach.open = false; coach.hl = null; coach.await = null;
    clearInterval(coach.typing);
    $('coachSheet').classList.add('hidden');
    if (!silent) renderGame();
  }
  const BYE = { label: t('Merci, je continue'), ghost: true, fn: () => closeCoach() };
  function cname(c) { return E.cellName(E.geometry(lay()), c); }
  function boxOfCell(c) { const g = E.geometry(lay()); return new Set(g.units[g.boxOf[c]].cells); }
  function hint() { game.hints++; updateMeta(); }
  function digitChoices(ds, onPick) { return ds.map((d) => ({ label: String(d), fn: () => onPick(d) })); }

  /* Ce que le joueur sait déjà : éliminations validées avec Sensei + celles de ses notes,
     tant que ces notes gardent le bon chiffre (sinon elles sont signalées, pas utilisées). */
  function noteOk(c) { return !(game.notes[c] && !(game.notes[c] & (1 << (game.solution[c] - 1)))); }
  function known() {
    const out = game.coachElims.slice();
    for (let c = 0; c < game.vals.length; c++) {
      const m = game.notes[c];
      if (game.vals[c] || !m || !noteOk(c)) continue;
      for (let d = 1; d <= game.n; d++) if (!(m & (1 << (d - 1)))) out.push([c, d]);
    }
    return out;
  }
  function noteErrors() {
    const out = [];
    for (let c = 0; c < game.vals.length; c++) if (!game.vals[c] && !noteOk(c)) out.push(c);
    return out;
  }
  function noteTalk(after) {
    const bad = noteErrors();
    say('sad', t('Tes notes en {cells} ne contiennent pas le bon chiffre : il manque un candidat. Je les ignore pour raisonner.', { cells: bad.map(cname).join(', ') }), [
      { label: t('Recalcule ces notes'), primary: true, fn: () => {
        hint();
        const before = bad.map(snapshot);
        bad.forEach((c) => { game.notes[c] = 0; });
        const cands = E.candidates(lay(), baseVals(), known());
        bad.forEach((c) => { game.notes[c] = cands[c]; });
        commit(before); save(); after();
      } },
      { label: t('Continue quand même'), fn: guide },
      { label: t('Je corrige moi-même'), ghost: true, fn: () => closeCoach() },
    ], { hl: { active: true, zone: new Set(), rm: new Set(bad) } });
  }

  /* Valeurs « sûres » : entrées correctes hors hypothèse. */
  function baseVals() {
    const src = game.hypo ? game.hypo.vals : game.vals;
    return src.map((v, c) => (v && v === game.solution[c] ? v : 0));
  }

  /* --- Accueil --- */
  function openCoach() {
    if (!game || game.finished || ui.paused) return;
    if (coach.open) { closeCoach(); return; }
    if (game.hypo) {
      const a = game.hypo.anchor;
      say('sly', (a ? t('Une hypothèse en cours ({c} = {d})… Tu veux que je la mette à l\'épreuve ?', { c: cname(a[0]), d: a[1] }) : t('Une hypothèse en cours… Tu veux que je la mette à l\'épreuve ?')), [
        { label: t('Juge mon hypothèse'), primary: true, fn: judgeHypo },
        { label: t('Guide-moi plutôt'), fn: guide },
        BYE,
      ]);
      return;
    }
    const filled = game.vals.filter((v) => v).length / game.vals.length;
    const greet = pickOne([
      t('Sensei, maître des grilles. Je lis dans les sudokus comme dans un livre ouvert. Que veux-tu ?'),
      t('Le disciple revient… Que cherches-tu aujourd\'hui ?'),
      t('Tiens, tiens… tu m\'appelles déjà ? Dis-moi tout.'),
      t('Pense à une case… Non, attends. Dis-moi plutôt ce que tu veux.'),
      filled > 0.7 ? t('On approche du but ! Un dernier coup de pouce ?') : t('La grille résiste ? Elle ne me résistera pas longtemps.'),
    ]);
    say('neutral', greet, [
      { label: t('Guide-moi'), primary: true, fn: guide },
      ...(noteErrors().length ? [{ label: t('Vérifie mes notes'), fn: () => noteTalk(guide) }] : []),
      { label: t('J\'ai une idée à tester'), fn: askIdea },
      { label: t('Je tente une hypothèse'), fn: () => { closeCoach(); startHypo(); } },
      BYE,
    ]);
  }

  /* --- Erreurs : on ne raisonne pas sur du sable --- */
  function realErrors() {
    const w = [...wrongSet()];
    return game.hypo ? w.filter((c) => game.hypo.vals[c]) : w;
  }
  function errorTalk(after) {
    const wrong = realErrors();
    say('sad', t('Avant tout… une erreur s\'est glissée dans ta grille. Je ne peux pas raisonner sur du sable !'), [
      { label: t('Où ça ?'), primary: true, fn: () => {
        hint();
        say('sly', t('Fouille le bloc {b}.', { b: E.geometry(lay()).boxOf[wrong[0]] + 1 }) + (wrong.length > 1 ? ' ' + t('Et ce n\'est pas la seule…') : ''), [
          { label: t('Corrige pour moi'), fn: () => { hint(); eraseCells(wrong); after(); } },
          BYE,
        ], { hl: { active: true, zone: boxOfCell(wrong[0]) } });
      } },
      { label: t('Corrige pour moi'), fn: () => { hint(); hint(); eraseCells(wrong); after(); } },
      BYE,
    ]);
  }
  function eraseCells(cells) {
    const before = cells.map(snapshot);
    cells.forEach((c) => { game.vals[c] = 0; if (game.hypo) game.hypo.vals[c] = 0; });
    commit(before); save();
  }

  /* --- Mode « Guide-moi » --- */
  function guide() {
    if (realErrors().length) { errorTalk(guide); return; }
    const nb = noteErrors();
    if (nb.length) toast(t('Notes incomplètes en {cells} : je les ignore', { cells: nb.slice(0, 3).map(cname).join(', ') + (nb.length > 3 ? '…' : '') }));
    const vals = baseVals();
    const step = E.nextStep(lay(), vals, known());
    if (!step) {
      const cands = E.candidates(lay(), vals, known());
      let best = -1;
      for (let c = 0; c < cands.length; c++) if (!vals[c] && (best < 0 || E.pop(cands[c]) < E.pop(cands[best]))) best = c;
      say('sad', t('Même moi, je sèche sur celle-là. Je te souffle la case {c} ?', { c: cname(best) }), [
        { label: t('Souffle-la'), primary: true, fn: () => { hint(); closeCoach(true); ui.sel = best; placeValue(best, game.solution[best], false); } },
        BYE,
      ], { hl: { active: true, zone: new Set([best]) } });
      return;
    }
    hint();
    const ctx = { step, vals };
    const intro = step.level === 0 ? pickOne([t('Il y a un coup tout simple qui t\'attend.'), t('Facile, celui-là. Ouvre l\'œil !')])
      : step.level <= 3 ? pickOne([t('J\'ai repéré un joli coup.'), t('Hmm, je vois quelque chose d\'intéressant…')])
      : pickOne([t('Accroche-toi, celui-là est coriace.'), t('Coup de maître en vue. Tu es prêt ?')]);
    say('sly', intro + ' ' + step.hint1, [
      { label: t('Je vois, je joue !'), primary: true, fn: () => { closeCoach(); quip('happy', t('Vas-y, je te regarde 👀')); } },
      { label: t('Un indice de plus'), fn: () => guide2(ctx) },
      { label: t('Montre-moi'), ghost: true, fn: () => gate('reveal', () => guide3(ctx)) },
    ], { hl: stepHighlight(step, 1, lay(), vals, known()) });
  }
  function guide2(ctx) {
    hint();
    const s = ctx.step;
    const hl = stepHighlight(s, 2, lay(), ctx.vals, known());
    const more = { label: t('Montre-moi'), ghost: true, fn: () => gate('reveal', () => guide3(ctx)) };
    if (s.tech === 'contradiction') {
      say('think', t('Ici, il faut raisonner par l\'absurde.') + ' ' + s.hint2, [
        { label: t('On déroule ensemble'), primary: true, fn: () => walkStep(s) },
        more,
      ], { hl });
      return;
    }
    if (s.place) {
      const ask = (prefix) => say('neutral', prefix + t('La technique : {tech}.', { tech: s.name }) + ' ' + s.hint2 + ' ' + t('Touche la case où ça se joue.'), [more], {
        hl,
        await: (c) => {
          if (c === s.place[0]) { askPlaceDigit(ctx); return; }
          ask(pickOne([t('Raté !'), t('Pas celle-là…'), t('Non non non.')]) + ' ');
        },
      });
      ask('');
    } else {
      const elimDigits = [...new Set(s.elim.map((x) => x[1]))];
      const pool = [...new Set(s.digits.concat(elimDigits))].sort((a, b) => a - b);
      const opts = pool.length > 1 ? pool : E.digitsOf((1 << game.n) - 1);
      const ask = (prefix) => say('neutral', prefix + t('La technique : {tech}.', { tech: s.name }) + ' ' + s.hint2 + ' ' + t('Quel chiffre peut-on éliminer ?'),
        digitChoices(opts, (d) => {
          if (elimDigits.indexOf(d) >= 0) { praise(); guide3(ctx, true); }
          else ask(pickOne([t('Non, celui-là reste.'), t('Hmm, pas ce chiffre.')]) + ' ');
        }).concat([more]), { hl, digits: true });
      ask('');
    }
  }
  function askPlaceDigit(ctx) {
    const s = ctx.step, c = s.place[0];
    const cands = E.candidates(lay(), ctx.vals, known())[c];
    say('happy', t('Exact, c\'est bien {c} ! Et quel chiffre va là ?', { c: cname(c) }), digitChoices(E.digitsOf(cands), (d) => {
      if (d === s.place[1]) {
        closeCoach(true); ui.sel = c; placeValue(c, d, false);
        afterStep(pickOne([t('Bravo, tout seul ou presque !'), t('Parfait. Tu progresses à vue d\'œil.')]));
      } else say('laugh', t('Ha ! Non. Regarde bien sa ligne, sa colonne et son bloc…'), digitChoices(E.digitsOf(cands), (d2) => {
        if (d2 === s.place[1]) { closeCoach(true); ui.sel = c; placeValue(c, d2, false); afterStep(t('Voilà ! Il fallait chercher un peu.')); }
        else guide3(ctx);
      }), { hl: { active: true, zone: new Set(E.geometry(lay()).peers[c].concat([c])), tgt: new Set([c]) }, digits: true });
    }), { hl: { active: true, zone: boxOfCell(c), tgt: new Set([c]) }, digits: true });
  }
  function guide3(ctx, earned) {
    if (!earned) hint();
    const s = ctx.step;
    if (s.tech === 'contradiction') { walkStep(s); return; }
    tech(s.tech).seen++;
    say(earned ? 'happy' : 'neutral', t('{tech} ! {text}', { tech: s.name, text: s.text }), [
      { label: s.place ? t('Placer le {d}', { d: s.place[1] }) : t('Éliminer'), primary: true, fn: () => { applyStepToGame(s); afterStep(); } },
      { label: t('Je le fais moi-même'), ghost: true, fn: () => closeCoach() },
    ], { hl: stepHighlight(s, 3, lay(), ctx.vals, known()) });
  }
  function praise() { buzz(10); }
  function afterStep(msg) {
    save();
    if (game.finished) return;
    say('happy', (msg || pickOne([t('Et de un !'), t('Joli !'), t('Tu vois, c\'était là.'), t('Élémentaire.')])) + ' ' + t('On continue ensemble ?'), [
      { label: t('Coup suivant'), primary: true, fn: guide },
      { label: t('Je reprends la main'), ghost: true, fn: () => closeCoach() },
    ]);
  }
  function applyStepToGame(s) {
    closeCoach(true);
    if (s.place) { ui.sel = s.place[0]; placeValue(s.place[0], s.place[1], false); return; }
    const before = [];
    s.elim.forEach(([c, d]) => {
      if (game.solution[c] !== d) game.coachElims.push([c, d]);
      if (game.notes[c] & (1 << (d - 1))) { before.push(snapshot(c)); game.notes[c] &= ~(1 << (d - 1)); }
    });
    commit(before); renderGame(); save();
  }

  /* --- Déroulé d'une chaîne par l'absurde --- */
  function walk(opts) {
    // opts : { start, chain, contra, contraText, cell, digit, end:[choices], conclusion }
    const links = E.chainText(lay(), opts.chain);
    const ghosts = {};
    if (opts.cell != null) ghosts[opts.cell] = opts.digit;
    const chainCells = new Set(Object.keys(ghosts).map(Number));
    let i = -1;
    const hlNow = (end) => ({ active: true, zone: new Set(), pat: new Set(), ghosts: Object.assign({}, ghosts), chain: new Set(chainCells), rm: end && opts.contra ? new Set(opts.contra.cells) : null });
    const next = () => {
      i++;
      if (i < links.length) {
        const l = opts.chain[i];
        ghosts[l.c] = l.d; chainCells.add(l.c);
        say('think', (i === 0 ? t('Alors {x}.', { x: links[i] }) : pickOne([t('Puis {x}.', { x: links[i] }), t('Du coup, {x}.', { x: links[i] }), t('Ensuite, {x}.', { x: links[i] })])), [
          { label: i === links.length - 1 ? t('Et alors ?') : t('Ensuite ▸'), primary: true, fn: next },
          { label: t('Tout voir'), ghost: true, fn: () => { while (i < links.length - 1) { i++; ghosts[opts.chain[i].c] = opts.chain[i].d; chainCells.add(opts.chain[i].c); } next(); } },
        ], { hl: hlNow(false) });
      } else {
        say('wow', t('Et là… {x} ! Impossible.', { x: opts.contraText }), [
          { label: t('Donc ?'), primary: true, fn: () => say('happy', opts.conclusion, opts.end, { hl: hlNow(true) }) },
        ], { hl: hlNow(true) });
      }
    };
    say('sly', opts.start, [{ label: t('Voyons ça ▸'), primary: true, fn: next }], { hl: hlNow(false) });
  }
  function contraWords(step) { return step.contraText; }
  function walkStep(s) {
    const [c, d] = s.elim[0];
    tech('contradiction').seen++;
    walk({
      start: t('Supposons que {c} vaille {d}. Suivons les conséquences…', { c: cname(c), d }),
      chain: s.chain, contra: s.contra, contraText: contraWords(s), cell: c, digit: d,
      conclusion: t('Conclusion : {c} ne peut pas valoir {d}. C\'est ça, le raisonnement par l\'absurde !', { c: cname(c), d }),
      end: [
        { label: t('Éliminer le {d}', { d }), primary: true, fn: () => { S.counters.absurd = (S.counters.absurd || 0) + 1; applyStepToGame(s); afterStep(); } },
        { label: t('Je reprends la main'), ghost: true, fn: () => closeCoach() },
      ],
    });
  }

  /* --- « J'ai une idée » : Sensei devine si tu as raison --- */
  function askIdea() {
    const s = ui.sel;
    if (s >= 0 && !game.vals[s]) { askIdeaDigit(s); return; }
    say('sly', t('Pense à une case… et touche-la. Je ne regarde pas. 🙈'), [BYE], {
      await: (c) => {
        if (game.vals[c]) { say('laugh', t('Celle-là est déjà remplie, petit malin ! Une case vide, s\'il te plaît.'), [BYE], { await: coach.await }); return; }
        askIdeaDigit(c);
      },
    });
  }
  function askIdeaDigit(c) {
    ui.sel = c;
    say('neutral', t('Et quel chiffre vois-tu en {c} ?', { c: cname(c) }), digitChoices(E.digitsOf((1 << game.n) - 1), (d) => judgeIdea(c, d)),
      { hl: { active: true, zone: new Set(E.geometry(lay()).peers[c]), tgt: new Set([c]) }, digits: true });
  }
  function judgeIdea(c, d) {
    think(pickOne([t('Hmm… laisse-moi réfléchir'), t('Je consulte les astres'), t('Je calcule toutes les possibilités')]) + '…', () => {
      hint();
      const r = E.testIdea(lay(), game.vals, known(), c, d);
      const hlCell = { active: true, zone: boxOfCell(c), tgt: new Set([c]), ghost: [c, d] };
      if (r.verdict === 'clash') {
        say('laugh', t('Ha ha ! Impossible : {x}. Tu me fais marcher ?', { x: r.text }), [
          { label: t('Une autre idée'), primary: true, fn: askIdea }, { label: t('Guide-moi'), fn: guide }, BYE,
        ], { hl: { active: true, zone: new Set([c, r.peer]), rm: new Set([r.peer]), tgt: new Set([c]) } });
      } else if (r.verdict === 'false') {
        say('wow', (r.step.chain.length ? t('Je l\'ai ! Ton idée est fausse… et je peux le prouver en {n} coups.', { n: r.step.chain.length + 1 }) : t('Je l\'ai ! Ton idée est fausse… et je peux le prouver en un coup.')), [
          { label: t('Prouve-le'), primary: true, fn: () => walkStep(r.step) },
          { label: t('Je cherche pourquoi'), fn: () => closeCoach() },
        ], { hl: hlCell });
      } else if (r.verdict === 'true') {
        const why = r.how === 'alts'
          ? t('Toutes les autres options de cette case mènent à l\'absurde. C\'est forcément {d}.', { d })
          : t('C\'est démontrable : {x}', { x: r.text });
        const ch = [{ label: t('Je le place'), primary: true, fn: () => { closeCoach(true); ui.sel = c; placeValue(c, d, false); afterStep(t('Et voilà le travail !')); } }];
        if (r.how === 'alts') ch.push({ label: t('Montre une preuve'), fn: () => walkStep(r.proofs[0]) });
        ch.push(BYE);
        say('happy', pickOne([t('Excellente intuition !'), t('Bien vu, je n\'aurais pas dit mieux.')]) + ' ' + why, ch, { hl: hlCell });
      } else {
        say('think', t('Ni vrai ni faux avec de simples déductions… C\'est un pari ! Je ne peux rien prouver pour l\'instant.'), [
          { label: t('Je la joue en hypothèse'), primary: true, fn: () => { closeCoach(true); startHypo(); ui.sel = c; placeValue(c, d, true); } },
          { label: t('Ton intuition, Sensei ?'), fn: () => {
            hint();
            if (game.solution[c] === d) say('sly', t('Mon petit doigt me dit… fonce. Mais je ne t\'ai rien dit. 🤫'), [BYE], { hl: hlCell });
            else say('sad', t('Mon petit doigt me dit… méfie-toi de celle-là.'), [{ label: t('Une autre idée'), fn: askIdea }, BYE], { hl: hlCell });
          } },
          { label: t('Une autre idée'), ghost: true, fn: askIdea },
        ], { hl: hlCell });
      }
    });
  }

  /* --- Mode hypothèse --- */
  function startHypo() {
    if (!game || game.finished) return;
    if (game.hypo) { toast(t('Une hypothèse est déjà en cours')); return; }
    game.hypo = { vals: game.vals.slice(), notes: game.notes.slice(), elims: game.coachElims.length, undoLen: game.undo.length, anchor: null };
    game.hypoCount = (game.hypoCount || 0) + 1;
    renderGame(); save();
    quip('sly', t('Mode hypothèse ! Tes prochains chiffres sont des paris. Je surveille…'));
  }
  function hypoCells() {
    const s = new Set();
    if (!game || !game.hypo) return s;
    game.vals.forEach((v, c) => { if (v && v !== game.hypo.vals[c]) s.add(c); });
    return s;
  }
  function validateHypo() {
    if (!game.hypo) return;
    const wrong = [...hypoCells()].filter((c) => game.vals[c] !== game.solution[c]).length;
    game.errors += wrong;
    game.hypo = null;
    closeCoach(true);
    renderGame(); save();
    if (wrong && S.settings.errors === 'instant') quip('sad', tp(wrong, 'Hypothèse validée… mais {n} chiffre ne tient pas.', 'Hypothèse validée… mais {n} chiffres ne tiennent pas.'));
    else quip('happy', t('Hypothèse validée. Audacieux !'));
    checkWin();
  }
  function abandonHypo(eliminate) {
    const h0 = game.hypo;
    if (!h0) return;
    game.vals = h0.vals.slice(); game.notes = h0.notes.slice();
    game.undo.length = Math.min(game.undo.length, h0.undoLen); game.redo = [];
    game.hypo = null;
    closeCoach(true);
    if (eliminate && h0.anchor) {
      const [c, d] = h0.anchor;
      if (game.solution[c] !== d) game.coachElims.push([c, d]);
      if (!game.notes[c]) game.notes[c] = E.candidates(lay(), baseVals(), game.coachElims)[c];
      game.notes[c] &= ~(1 << (d - 1));
      ui.sel = c;
      quip('happy', t('Retour au point de départ, et le {d} est rayé de {c}. Bien joué !', { d, c: cname(c) }));
    } else quip('neutral', t('Hypothèse abandonnée. On repart du dernier point sûr.'));
    renderGame(); save();
  }
  function judgeHypo() {
    think(t('Voyons où mène ton hypothèse…'), () => {
      hint();
      const r = E.challenge(lay(), game.vals, known());
      const a = game.hypo && game.hypo.anchor;
      const back = { label: a ? t('Revenir et rayer le {d}', { d: a[1] }) : t('Abandonner l\'hypothèse'), primary: true, fn: () => abandonHypo(true) };
      if (r.now) {
        say('wow', t('C\'est déjà cassé : {x} !', { x: r.text }), [back, BYE], { hl: { active: true, zone: new Set(), rm: new Set(r.now.cells) } });
      } else if (r.contra) {
        say('sly', tp(r.chain.length, 'Continue comme ça et tu fonces dans le mur. En {n} coup forcé, {x}.', 'Continue comme ça et tu fonces dans le mur. En {n} coups forcés, {x}.', { x: r.text }), [
          { label: t('Montre-moi'), primary: true, fn: () => walk({
            start: t('Partons de ta position actuelle, sans rien inventer.'), chain: r.chain, contra: r.contra, contraText: r.text,
            conclusion: t('Ton hypothèse mène à une impasse : elle est fausse.') + (a ? ' ' + t('Le {d} de {c} peut être rayé.', { d: a[1], c: cname(a[0]) }) : ''),
            end: [back, { label: t('Je regarde encore'), ghost: true, fn: () => closeCoach() }],
          }) },
          { label: t('Je veux le voir seul'), fn: () => closeCoach() },
        ]);
      } else if (r.solved) {
        say('happy', t('Ton hypothèse mène jusqu\'au bout sans accroc. Valide-la !'), [{ label: t('Valider'), primary: true, fn: validateHypo }, BYE]);
      } else {
        say('think', t('Rien ne cloche pour l\'instant. Ni prouvée, ni réfutée : il va falloir pousser plus loin.'), [
          { label: t('Ton intuition ?'), fn: () => {
            hint();
            const ok = [...hypoCells()].every((c) => game.vals[c] === game.solution[c]);
            say(ok ? 'sly' : 'sad', ok ? t('Mon flair dit : tu es sur la bonne piste. Continue !') : t('Mon flair dit : quelque chose cloche dans tes paris…'), [BYE]);
          } },
          { label: t('Je continue'), primary: true, fn: () => closeCoach() },
        ]);
      }
    });
  }
  /* Contradiction visible dès qu'elle apparaît pendant une hypothèse. */
  function watchHypo() {
    if (!game.hypo) return;
    const r = E.challenge(lay(), game.vals, known());
    if (!r.now) return;
    const a = game.hypo.anchor;
    fx.err();
    say('wow', t('Boum ! {x}.', { x: r.text.charAt(0).toUpperCase() + r.text.slice(1) }) + ' ' + (a ? t('Ton hypothèse {c} = {d} ne tient pas !', { c: cname(a[0]), d: a[1] }) : t('Ton hypothèse ne tient pas !')), [
      { label: a ? t('Revenir et rayer le {d}', { d: a[1] }) : t('Abandonner'), primary: true, fn: () => abandonHypo(true) },
      { label: t('Je regarde d\'abord'), ghost: true, fn: () => closeCoach() },
    ], { hl: { active: true, zone: new Set(), rm: new Set(r.now.cells) } });
  }

  /* --- Petites réactions pendant la partie --- */
  function quip(mood, text, ms) {
    if (!S.settings.chatty || current !== 'game' || coach.open) return;
    const q = $('gQuip');
    q.innerHTML = '<span class="g-face sm">' + faceSVG(mood) + '</span><span>' + esc(text) + '</span>';
    q.classList.remove('hidden');
    clearTimeout(quipT);
    quipT = setTimeout(() => q.classList.add('hidden'), ms || 3200);
  }
  $('gQuip').addEventListener('click', () => { $('gQuip').classList.add('hidden'); openCoach(); });
  function onMove(ok) {
    ui.lastMove = Date.now(); ui.idleQuip = false;
    if (!game || game.hypo) return;
    if (ok) {
      ui.errStreak = 0;
    } else if (S.settings.errors === 'instant') {
      ui.errStreak = (ui.errStreak || 0) + 1;
      if (ui.errStreak === 2) quip('sad', pickOne([t('Respire… tu veux un coup de main ?'), t('Aïe, aïe. Tape sur moi si tu bloques.')]));
    }
  }
  setInterval(() => {
    if (current !== 'game' || !game || game.finished || ui.paused || coach.open || ui.idleQuip) return;
    if (Date.now() - (ui.lastMove || Date.now()) > 150000) { ui.idleQuip = true; quip('think', t('Tu sèches ? Je suis là si besoin.'), 5000); }
  }, 5000);

  $('hintBtn').addEventListener('click', openCoach);
  $('coachClose').addEventListener('click', () => closeCoach());
  $('hypoBtn').addEventListener('click', () => { if (game && game.hypo) openCoach(); else startHypo(); });
  $('hypoOk').addEventListener('click', validateHypo);
  $('hypoNo').addEventListener('click', () => abandonHypo(false));
  $('hypoJudge').addEventListener('click', () => { closeCoach(true); judgeHypo(); });

  /* ================= Import d'une grille papier ================= */
  const scan = { digits: new Array(81).fill(0), unsure: new Set(), sel: -1, photo: null, active: false, showPhoto: false };
  function scanShowPick(err) {
    scan.active = false;
    $('scanPick').classList.remove('hidden');
    $('scanReview').classList.add('hidden');
    $('scanErr').classList.toggle('hidden', !err);
    $('scanErr').textContent = err || '';
  }
  onShow.scan = function () { if (!scan.active) scanShowPick(); else renderScan(); };
  function scanConflicts() {
    const g = E.geometry(9), bad = new Set();
    for (let c = 0; c < 81; c++) if (scan.digits[c]) for (const p of g.peers[c]) if (scan.digits[p] === scan.digits[c]) bad.add(c);
    return bad;
  }
  function renderScan() {
    const errs = scanConflicts();
    renderBoard($('scanBoard'), {
      n: 9, vals: scan.digits, given: scan.digits.map(() => true), notes: new Array(81).fill(0), sel: scan.sel, highlight: false, errs, flag: scan.unsure,
    });
    $('scanWrap').classList.toggle('photo', scan.showPhoto && !!scan.photo);
    $('scanPhotoToggle').classList.toggle('hidden', !scan.photo);
    $('scanPhotoToggle').textContent = scan.showPhoto ? t('Masquer la photo') : t('Comparer à la photo');
    const count = scan.digits.filter((v) => v).length;
    let msg, ok = false;
    if (errs.size) msg = t('⚠️ Chiffres en conflit (en rouge) : corrige-les.');
    else if (count < 17) msg = tp(count, '{n} chiffre. Il en faut au moins 17 pour une solution unique.', '{n} chiffres. Il en faut au moins 17 pour une solution unique.');
    else {
      const n = E.countSolutions(scan.digits, 9, 2);
      if (n === 0) msg = t('⚠️ Aucune solution : un chiffre est sans doute mal lu.');
      else if (n > 1) msg = t('⚠️ Plusieurs solutions : il manque probablement un chiffre.');
      else { ok = true; msg = t('✓ Grille valide, solution unique.') + (scan.unsure.size ? ' ' + t('Vérifie les cases en orange.') : ''); }
    }
    $('scanStatus').textContent = msg;
    $('scanStatus').className = 'scan-status' + (ok ? ' ok' : '');
    $('scanPlay').disabled = !ok;
    $('scanKeep').disabled = !ok;
  }
  function scanOpenReview(digits, unsure, photo) {
    scan.digits = digits; scan.unsure = new Set(unsure || []); scan.photo = photo || null; scan.sel = -1; scan.active = true; scan.showPhoto = false;
    $('scanImg').src = photo || '';
    $('scanPick').classList.add('hidden');
    $('scanReview').classList.remove('hidden');
    const pad = $('scanPad');
    if (!pad.children.length) {
      pad.style.setProperty('--cols', 10);
      for (let d = 1; d <= 9; d++) pad.appendChild(h('button', { class: 'key', 'data-d': d }, '<b>' + d + '</b>'));
      pad.appendChild(h('button', { class: 'key', 'data-d': 0 }, '<b>⌫</b>'));
    }
    renderScan();
  }
  async function scanRead(file) {
    if (!file) return;
    $('scanPick').classList.add('hidden');
    $('scanReview').classList.remove('hidden');
    $('scanStatus').textContent = t('Lecture de la grille…');
    $('scanPlay').disabled = true; $('scanKeep').disabled = true;
    $('scanBoard').innerHTML = '';
    try {
      const r = await new Promise((res, rej) => setTimeout(() => window.SudokuOCR.read(file).then(res, rej), 30));
      scanOpenReview(r.digits, r.unsure, r.preview);
      toast(tp(r.digits.filter((v) => v).length, '{n} chiffre lu', '{n} chiffres lus'));
    } catch (e) {
      scanShowPick(t('Je n\'ai pas trouvé de grille sur cette photo. Cadre-la en entier, à plat et bien éclairée, puis réessaie.'));
    }
  }
  $('scanBtn').addEventListener('click', () => { scan.active = false; show('scan'); });
  $('scanCam').addEventListener('click', () => $('scanCamIn').click());
  $('scanFile').addEventListener('click', () => $('scanFileIn').click());
  ['scanCamIn', 'scanFileIn'].forEach((id) => $(id).addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; scanRead(f); }));
  $('scanManual').addEventListener('click', () => scanOpenReview(new Array(81).fill(0), [], null));
  $('scanRetake').addEventListener('click', () => scanShowPick());
  $('scanPhotoToggle').addEventListener('click', () => { scan.showPhoto = !scan.showPhoto; renderScan(); });
  $('scanBoard').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell) return;
    scan.sel = +cell.dataset.c; renderScan();
  });
  $('scanPad').addEventListener('click', (e) => {
    const k = e.target.closest('.key');
    if (!k) return;
    if (scan.sel < 0) { toast(t('Touche d\'abord une case')); return; }
    scan.digits[scan.sel] = +k.dataset.d;
    scan.unsure.delete(scan.sel);
    if (scan.sel < 80 && +k.dataset.d) scan.sel++;
    fx.tap(); renderScan();
  });
  function scanGame() {
    const puzzle = scan.digits.slice();
    if (puzzle.filter((v) => v).length < 17 || E.countSolutions(puzzle, 9, 2) !== 1) return null;
    const solution = E.solve(puzzle, 9);
    const diff = E.grade(9, puzzle).diff;
    const code = 'PAPIER-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    scan.active = false;
    return { p: { code, n: 9, puzzle, solution }, diff };
  }
  $('scanKeep').addEventListener('click', () => {
    const r = scanGame();
    if (!r) return;
    S.shelf.unshift(makeGame(r.p, { diff: r.diff, imported: true }));
    if (S.shelf.length > 20) S.shelf.length = 20;
    save(true);
    toast(t('Grille gardée · {diff} · retrouve-la sur l\'accueil', { diff: DIFFS[r.diff] }));
    show('home');
  });
  $('scanPlay').addEventListener('click', async () => {
    if (!(await confirmAbandon())) return;
    const r = scanGame();
    if (!r) return;
    const diff = r.diff;
    startGame(r.p, { diff, imported: true });
    setTimeout(() => quip('sly', t('Une grille papier ? Voyons si elle me résiste… Niveau {diff}, d\'après moi.', { diff: DIFFS[diff].toLowerCase() }), 4500), 700);
  });

  /* ================= Académie ================= */
  let lessonState = null;
  function techState(t) { const x = tech(t); return x.ex >= 3 ? 'mastered' : x.ex >= 1 ? 'learned' : 'new'; }
  onShow.academy = function () {
    const list = $('lessonList');
    list.innerHTML = '';
    let tier = '';
    window.LESSONS.forEach((L, i) => {
      if (L.tier !== tier) { tier = L.tier; list.appendChild(h('div', { class: 'eyebrow tier' }, esc(t(tier)))); }
      const st = techState(L.tech);
      const x = tech(L.tech);
      const label = st === 'mastered' ? t('Maîtrisée') : st === 'learned' ? t('Apprise · {n}/3', { n: Math.min(x.ex, 3) }) : t('À découvrir');
      const b = h('button', { class: 'card lesson-item ' + st },
        '<span class="lvl">' + (st === 'mastered' ? '<svg class="ic"><use href="#i-check"/></svg>' : i + 1) + '</span>' +
        '<span class="card-text"><strong>' + esc(E.TECHS[L.tech].name) + '</strong><span class="muted">' + esc(t(L.summary)) + '</span><span class="muted">' + label + '</span></span>');
      b.addEventListener('click', () => openLesson(L));
      list.appendChild(b);
    });
    $('academySub').textContent = t('{n} / {total} maîtrisées', { n: masteredCount(), total: E.TECH_ORDER.length });
  };
  function openLesson(L) {
    lessonState = { L, ex: null, hints: 0, fails: 0, solved: false, token: 0 };
    $('lessonTitle').textContent = E.TECHS[L.tech].name;
    $('lessonTier').textContent = t(L.tier);
    $('lessonBody').innerHTML = '<p class="lead">' + esc(t(L.summary)) + '</p>' + L.body.map((p) => '<p>' + esc(t(p)) + '</p>').join('') + '<p class="tip">💡 ' + esc(t(L.tip)) + '</p>';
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
    $('exPrompt').textContent = t('Préparation de l\'exercice…');
    $('exBoard').innerHTML = '';
    $('exBoard').style.opacity = '.3';
    $('exNext').disabled = true; $('exHint').disabled = true;
    renderDots();
    let ex = null;
    try { ex = await run('exercise', { tech: ls.L.tech, seed: Math.random().toString(36).slice(2) }); } catch (e) { ex = null; }
    if (token !== ls.token || lessonState !== ls) return;
    $('exBoard').style.opacity = '';
    $('exNext').disabled = false; $('exHint').disabled = false;
    if (!ex) { $('exPrompt').textContent = t('Pas de position trouvée cette fois. Touche « Exercice suivant ».'); return; }
    ls.ex = ex;
    $('exPrompt').textContent = ex.step.place
      ? t('Touche la case où cette technique permet de placer un chiffre.')
      : t('Touche une case d\'où cette technique élimine un candidat.');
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
        if (b.length) setTimeout(() => toast(t('Badge débloqué : {list}', { list: b.map((x) => x.em + ' ' + x.name).join(', ') }), 3200), 600);
        save();
      }
      $('exPrompt').className = 'ex-prompt ok';
      $('exPrompt').textContent = t('Bravo !') + ' ' + s.text;
      renderExercise(3);
      renderDots();
      if (tech(ls.L.tech).ex === 3 && ls.hints < 3) toast(t('{tech} maîtrisée !', { tech: E.TECHS[ls.L.tech].name }), 3000);
    } else {
      ls.fails++;
      fx.err();
      cell.classList.remove('shake'); void cell.offsetWidth; cell.classList.add('shake');
      $('exPrompt').className = 'ex-prompt ko';
      $('exPrompt').textContent = ls.fails >= 2 ? t('Pas ici.') + ' ' + s.hint1 : t('Pas ici, réessaie.');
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
    $('statXp').textContent = t('{n} XP au total', { n: xp });
    $('statXpBar').style.width = lp.pct + '%';
    $('statNext').textContent = t('{n} XP avant le niveau {L}', { n: lp.toNext, L: lp.L + 1 });
    const c = S.counters;
    const kp = [
      [c.wins, t('grilles résolues')], [t('{n} j', { n: liveStreak() }), t('série · record {n}', { n: S.profile.bestStreak })], [fmtHours(c.timeTotal), t('temps de jeu')],
      [c.perfect, t('sans faute')], [c.dailyWins, t('défis du jour')], [masteredCount() + '/' + E.TECH_ORDER.length, t('techniques')],
    ];
    $('kpis').innerHTML = kp.map((k) => '<div class="kpi"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>').join('');
    renderChart();
    const fmts = ['4', '6', '9'];
    E.SIZES.forEach((n) => ['', 'P'].forEach((p) => { const f = n + p; if (fmts.indexOf(f) < 0 && Object.keys(S.best).some((k) => k.startsWith(f + '-'))) fmts.push(f); }));
    fmts.sort((a, b) => parseInt(a) - parseInt(b) || a.length - b.length);
    let rec = '<tr><th></th>' + fmts.map((f) => '<th>' + parseInt(f) + '×' + parseInt(f) + (f.endsWith('P') ? ' P' : '') + '</th>').join('') + '</tr>';
    DIFFS.forEach((d, i) => {
      rec += '<tr><td>' + d + '</td>' + fmts.map((f) => '<td>' + (i > E.MAX_DIFF[parseInt(f)] ? '<span class="muted">·</span>' : S.best[f + '-' + i] ? fmtTime(S.best[f + '-' + i]) : '<span class="muted">—</span>') + '</td>').join('') + '</tr>';
    });
    $('records').innerHTML = rec;
    const got = BADGES.filter((b) => S.badges[b.id]).length;
    $('badgeCount').textContent = got + ' / ' + BADGES.length;
    $('badges').innerHTML = BADGES.map((b) => '<div class="badge' + (S.badges[b.id] ? ' got' : '') + '"><span class="em">' + b.em + '</span><strong>' + b.name + '</strong><span>' + b.desc + '</span></div>').join('');
    $('history').innerHTML = S.history.length
      ? S.history.slice(0, 40).map((x) => '<li><span>' + shortDate(x.date) + ' · ' + fmtName(x) + ' ' + DIFFS[x.diff] + (x.daily ? ' ☀️' : '') + '</span><span>' + fmtTime(x.time) + ' · <span class="xp">+' + x.xp + '</span></span></li>').join('')
      : '<li class="muted">' + t('Aucune partie terminée pour l\'instant.') + '</li>';
  };
  function fmtHours(s) { const hh = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return hh ? hh + ' h ' + m : m + ' min'; }
  function renderChart() {
    const pts = S.history.slice(0, 24).reverse();
    if (pts.length < 2) { $('chart').innerHTML = '<div class="empty">' + t('Termine quelques grilles pour voir ta courbe.') + '</div>'; return; }
    const W = 320, H = 120, pad = 4, max = Math.max(...pts.map((p) => p.time));
    const bw = (W - pad * 2) / pts.length;
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">';
    pts.forEach((p, i) => {
      const bh = Math.max(3, ((H - 18) * p.time) / max);
      const op = 0.35 + (p.diff / 5) * 0.65;
      svg += '<rect x="' + (pad + i * bw + 2) + '" y="' + (H - 14 - bh) + '" width="' + Math.max(2, bw - 4) + '" height="' + bh + '" rx="3" fill="var(--accent)" opacity="' + op.toFixed(2) + '"><title>' + DIFFS[p.diff] + ' ' + p.n + '×' + p.n + ' · ' + fmtTime(p.time) + '</title></rect>';
    });
    svg += '<text x="' + pad + '" y="' + (H - 2) + '" font-size="10" fill="var(--muted)">' + t('plus ancien') + '</text><text x="' + (W - pad) + '" y="' + (H - 2) + '" font-size="10" fill="var(--muted)" text-anchor="end">' + t('récent · max {t}', { t: fmtTime(max) }) + '</text></svg>';
    $('chart').innerHTML = svg;
  }

  /* ================= Réglages ================= */
  const SETTINGS = [
    { k: 'lang', label: t('Langue'), langs: true },
    { k: 'theme', label: t('Thème'), opts: [['auto', 'Auto'], ['light', t('Clair')], ['dark', t('Sombre')]] },
    { k: 'errors', label: t('Erreurs'), sub: t('Afficher les erreurs dès la saisie'), opts: [['instant', t('Visibles')], ['hidden', t('Masquées')]] },
    { k: 'highlight', label: t('Surlignage'), sub: t('Ligne, colonne, bloc et chiffres identiques') },
    { k: 'autoClean', label: t('Nettoyage des notes'), sub: t('Retire le chiffre des notes voisines') },
    { k: 'timer', label: t('Chronomètre visible') },
    { k: 'haptics', label: t('Vibrations') },
    { k: 'sound', label: t('Sons') },
    { k: 'chatty', label: t('Sensei bavard'), sub: t('Petites réactions du coach pendant la partie') },
  ];
  onShow.settings = function () {
    const box = $('settingsList');
    box.innerHTML = '';
    SETTINGS.forEach((s) => {
      const row = h('div', { class: 'set-row' }, '<label>' + s.label + (s.sub ? '<small>' + s.sub + '</small>' : '') + '</label>');
      if (s.langs) {
        const sel = h('select', { class: 'lang-sel', 'aria-label': s.label });
        [['auto', t('Automatique')]].concat(Object.entries(I.LANGS)).forEach(([v, l]) => sel.appendChild(h('option', { value: v }, l)));
        sel.value = S.settings.lang || 'auto';
        sel.addEventListener('change', () => { S.settings.lang = sel.value; save(true); location.reload(); });
        row.appendChild(sel);
      } else if (s.opts) {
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
    (HOOK('settingsRows') || []).forEach((r) => {
      const row = h('div', { class: 'set-row' }, '<label>' + r.label + (r.sub ? '<small>' + r.sub + '</small>' : '') + '</label>');
      const b = h('button', { class: 'btn small-btn' }, r.btn);
      b.addEventListener('click', r.fn);
      row.appendChild(b); box.appendChild(row);
    });
    $('version').textContent = t('Version {v} · données stockées sur cet appareil', { v: VERSION });
  };
  $('exportBtn').addEventListener('click', () => {
    save(true);
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'sudoku-sauvegarde-' + dayKey() + '.json' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(t('Sauvegarde exportée'));
  });
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.v !== 1 || !data.profile) throw new Error('format');
      if (!(await confirmBox(t('Importer ?'), t('Tes données actuelles seront remplacées par celles du fichier.'), t('Importer'), true))) return;
      S = merge(defaults(), data);
      save(true); applyTheme(); toast(t('Sauvegarde importée')); onShow.settings();
    } catch (err) { toast(t('Fichier invalide')); }
  });
  $('resetBtn').addEventListener('click', async () => {
    if (!(await confirmBox(t('Tout effacer ?'), t('Progression, historique, badges et partie en cours seront supprimés définitivement.'), t('Effacer'), true))) return;
    S = defaults(); game = null; save(true); applyTheme(); toast(t('Données effacées')); show('home');
  });

  /* ================= Démarrage ================= */
  applyTheme();
  if (S.current) loadGame(S.current);
  const start = (location.hash || '').slice(1);
  history.replaceState({ s: 'home' }, '', '#home');
  show('home', false);
  if (start === 'game' && game) show('game');
  else if (['academy', 'stats', 'settings'].indexOf(start) >= 0) show(start);

  /* API minimale pour la coque native (bouton retour Android) et la version publique. */
  window.AppAPI = {
    back() {
      if (!$('modal').classList.contains('hidden')) { if (!$('modal').dataset.locked) closeModal(); return true; }
      if (coach.open) { closeCoach(); return true; }
      if (current !== 'home') { history.back(); return true; }
      return false;
    },
    say: (...a) => say(...a), closeCoach: () => closeCoach(), toast: (...a) => toast(...a), confirm: (...a) => confirmBox(...a),
    screen: () => current, refresh: () => { if (current && onShow[current]) onShow[current](); },
    version: VERSION,
  };
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  window.addEventListener('pagehide', () => save(true));
})();
