/* Sudoku engine: génération, unicité, solveur logique « humain » et notation.
   Utilisable dans la page (window.SudokuEngine) comme dans un Web Worker (self.SudokuEngine). */
(function (root) {
  'use strict';

  /* ---------- Aléatoire reproductible ---------- */
  function hashSeed(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function rngFromSeed(seed) {
    let a = hashSeed(String(seed));
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------- Bits ---------- */
  function pop(m) { let c = 0; while (m) { m &= m - 1; c++; } return c; }
  function digitsOf(m) { const out = []; let d = 1; while (m) { if (m & 1) out.push(d); m >>>= 1; d++; } return out; }
  function bit(d) { return 1 << (d - 1); }
  function lowDigit(m) { let d = 1; while (!(m & 1)) { m >>>= 1; d++; } return d; }

  /* ---------- Géométrie ---------- */
  const GEOMS = { 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 10: [2, 5], 12: [3, 4], 15: [3, 5], 16: [4, 4] }; // [hauteur bloc, largeur bloc]
  const SIZES = [4, 6, 8, 9, 10, 12, 15, 16];
  const geoCache = {};
  /* Une « disposition » est soit n (blocs rectangulaires), soit { n, reg } : reg = n×n caractères base 36,
     le numéro du bloc de chaque case (blocs irréguliers, mode Puzzle). */
  function sizeOf(L) { return typeof L === 'object' && L ? L.n : +L; }
  function geometry(L) {
    const key = typeof L === 'object' && L ? L.n + ':' + L.reg : +L;
    if (geoCache[key]) return geoCache[key];
    const n = sizeOf(L), reg = typeof L === 'object' && L ? L.reg : null;
    const [br, bc] = GEOMS[n];
    const N2 = n * n;
    const rows = [], cols = [], boxes = [];
    for (let i = 0; i < n; i++) { rows.push([]); cols.push([]); boxes.push([]); }
    const rowOf = new Int8Array(N2), colOf = new Int8Array(N2), boxOf = new Int8Array(N2);
    const boxesPerRow = n / bc;
    for (let c = 0; c < N2; c++) {
      const r = Math.floor(c / n), k = c % n;
      const b = reg ? parseInt(reg[c], 36) : Math.floor(r / br) * boxesPerRow + Math.floor(k / bc);
      rows[r].push(c); cols[k].push(c); boxes[b].push(c);
      rowOf[c] = r; colOf[c] = k; boxOf[c] = b;
    }
    const units = [];
    boxes.forEach((cells, i) => units.push({ type: 'box', idx: i, cells }));
    rows.forEach((cells, i) => units.push({ type: 'row', idx: i, cells }));
    cols.forEach((cells, i) => units.push({ type: 'col', idx: i, cells }));
    const sees = new Uint8Array(N2 * N2);
    const peers = [];
    for (let c = 0; c < N2; c++) {
      const p = [];
      for (let o = 0; o < N2; o++) {
        if (o !== c && (rowOf[o] === rowOf[c] || colOf[o] === colOf[c] || boxOf[o] === boxOf[c])) {
          p.push(o); sees[c * N2 + o] = 1;
        }
      }
      peers.push(p);
    }
    const g = { n, N2, br, bc, jig: !!reg, rows, cols, boxes, units, rowOf, colOf, boxOf, peers, sees, ALL: (1 << n) - 1 };
    geoCache[key] = g;
    return g;
  }

  /* ---------- Solveur par backtracking (unicité / solution) ---------- */
  function solveCount(grid, L, limit, rng, budget) {
    const g = geometry(L), n = g.n;
    const vals = Array.from(grid);
    const rowM = new Int32Array(n), colM = new Int32Array(n), boxM = new Int32Array(n);
    let nodes = 0, aborted = false;
    for (let c = 0; c < g.N2; c++) {
      const v = vals[c];
      if (!v) continue;
      const b = bit(v);
      if ((rowM[g.rowOf[c]] | colM[g.colOf[c]] | boxM[g.boxOf[c]]) & b) return { count: 0, solution: null };
      rowM[g.rowOf[c]] |= b; colM[g.colOf[c]] |= b; boxM[g.boxOf[c]] |= b;
    }
    let count = 0, solution = null;
    function rec() {
      if (budget && ++nodes > budget) { aborted = true; return; }
      let best = -1, bestMask = 0, bestCnt = 99;
      for (let c = 0; c < g.N2; c++) {
        if (vals[c]) continue;
        const m = g.ALL & ~(rowM[g.rowOf[c]] | colM[g.colOf[c]] | boxM[g.boxOf[c]]);
        const cnt = pop(m);
        if (cnt === 0) return;
        if (cnt < bestCnt) { best = c; bestMask = m; bestCnt = cnt; if (cnt === 1) break; }
      }
      if (best < 0) { count++; if (!solution) solution = vals.slice(); return; }
      let ds = digitsOf(bestMask);
      if (rng) shuffle(ds, rng);
      const r = g.rowOf[best], k = g.colOf[best], bx = g.boxOf[best];
      for (const d of ds) {
        const b = bit(d);
        vals[best] = d; rowM[r] |= b; colM[k] |= b; boxM[bx] |= b;
        rec();
        vals[best] = 0; rowM[r] &= ~b; colM[k] &= ~b; boxM[bx] &= ~b;
        if (count >= limit || aborted) return;
      }
    }
    rec();
    return { count, solution, aborted };
  }
  function countSolutions(grid, L, limit) { return solveCount(grid, L, limit || 2).count; }
  function solve(grid, L) { return solveCount(grid, L, 1).solution; }
  function randomSolution(L, rng) {
    const N2 = sizeOf(L) * sizeOf(L);
    for (let t = 0; t < 30; t++) {
      const r = solveCount(new Array(N2).fill(0), L, 1, rng, 4000 + N2 * 40);
      if (r.solution) return r.solution;
    }
    return null;
  }
  /* Blocs irréguliers : on part des blocs rectangulaires et on échange au hasard des cases voisines
     entre deux blocs, en gardant chaque bloc d'un seul tenant. */
  function jigsawRegions(n, rng) {
    const [br, bc] = GEOMS[n], N2 = n * n, per = n / bc;
    const reg = new Int8Array(N2);
    for (let c = 0; c < N2; c++) reg[c] = Math.floor(Math.floor(c / n) / br) * per + Math.floor((c % n) / bc);
    const nb = (c) => { const r = Math.floor(c / n), k = c % n, o = []; if (r) o.push(c - n); if (r < n - 1) o.push(c + n); if (k) o.push(c - 1); if (k < n - 1) o.push(c + 1); return o; };
    const connected = (b) => {
      let start = -1, size = 0;
      for (let c = 0; c < N2; c++) if (reg[c] === b) { size++; if (start < 0) start = c; }
      const seen = new Set([start]), st = [start];
      while (st.length) for (const x of nb(st.pop())) if (reg[x] === b && !seen.has(x)) { seen.add(x); st.push(x); }
      return seen.size === size;
    };
    let done = 0;
    for (let t = 0; t < N2 * 60 && done < N2 * 2; t++) {
      const a = Math.floor(rng() * N2), ns = nb(a).filter((x) => reg[x] !== reg[a]);
      if (!ns.length) continue;
      const b = ns[Math.floor(rng() * ns.length)];
      // a passe dans le bloc de b ; une case de ce bloc, voisine du bloc de a, passe en échange
      const A = reg[a], B = reg[b];
      const cands = [];
      for (let c = 0; c < N2; c++) if (reg[c] === B && c !== b && nb(c).some((x) => reg[x] === A && x !== a)) cands.push(c);
      if (!cands.length) continue;
      const e = cands[Math.floor(rng() * cands.length)];
      reg[a] = B; reg[e] = A;
      if (connected(A) && connected(B)) done++;
      else { reg[a] = A; reg[e] = B; }
    }
    return Array.from(reg, (x) => x.toString(36)).join('');
  }

  /* ---------- Noms en français ---------- */
  /* Textes : traduits par I18N (js/i18n.js) quand il est chargé, sinon en français. */
  function t(s, v) {
    if (root.I18N) return root.I18N.t(s, v);
    return v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : s;
  }
  function cellName(g, c) { return t('L{r}C{c}', { r: g.rowOf[c] + 1, c: g.colOf[c] + 1 }); }
  // Trois formes par zone pour respecter la grammaire de chaque langue : {u} « la ligne 3 », {uIn} « dans la ligne 3 », {uOf} « de la ligne 3 ».
  const UNIT_FORMS = {
    row: () => [t('la ligne {n}'), t('dans la ligne {n}'), t('de la ligne {n}')],
    col: () => [t('la colonne {n}'), t('dans la colonne {n}'), t('de la colonne {n}')],
    box: () => [t('le bloc {n}'), t('dans le bloc {n}'), t('du bloc {n}')],
  };
  function unitName(u, form) {
    const f = UNIT_FORMS[u.type]()[form === 'in' ? 1 : form === 'of' ? 2 : 0];
    return f.replace('{n}', u.idx + 1);
  }
  function unitVars(u, p) {
    p = p || 'u';
    return { [p]: unitName(u), [p + 'In']: unitName(u, 'in'), [p + 'Of']: unitName(u, 'of') };
  }
  function joinAnd(items) {
    if (items.length <= 1) return items.join('');
    return t('{a} et {b}', { a: items.slice(0, -1).join(', '), b: items[items.length - 1] });
  }
  function listNames(g, cells) { return joinAnd(cells.map((c) => cellName(g, c))); }
  function listDigits(ds) { return joinAnd(ds.map(String)); }
  function elimText(g, elim) {
    // regroupe par chiffre : « le 7 de L1C2 et L1C5 »
    const byD = {};
    elim.forEach(([c, d]) => { (byD[d] = byD[d] || []).push(c); });
    return Object.keys(byD).map((d) => t('le {d} de {cells}', { d, cells: listNames(g, byD[d]) })).join(' ; ');
  }

  /* ---------- Catalogue des techniques ---------- */
  const TECHS = {
    hiddenSingle: { name: t('Singleton caché'), level: 0 },
    nakedSingle: { name: t('Singleton nu'), level: 0 },
    pointing: { name: t('Paire pointante'), level: 2 },
    claiming: { name: t('Réduction bloc/ligne'), level: 2 },
    nakedPair: { name: t('Paire nue'), level: 2 },
    hiddenPair: { name: t('Paire cachée'), level: 2 },
    nakedTriple: { name: t('Triplet nu'), level: 3 },
    hiddenTriple: { name: t('Triplet caché'), level: 3 },
    xWing: { name: 'X-Wing', level: 4 },
    xyWing: { name: 'XY-Wing', level: 4 },
    swordfish: { name: 'Swordfish', level: 5 },
    xyzWing: { name: 'XYZ-Wing', level: 5 },
    contradiction: { name: t('Raisonnement par l\'absurde'), level: 5 },
  };
  const TECH_ORDER = ['hiddenSingle', 'nakedSingle', 'pointing', 'claiming', 'nakedPair', 'hiddenPair',
    'nakedTriple', 'hiddenTriple', 'xWing', 'xyWing', 'swordfish', 'xyzWing', 'contradiction'];
  // La notation des grilles n'utilise pas l'absurde (réservé au coach et à l'académie).
  const GRADE_ORDER = TECH_ORDER.filter((t) => t !== 'contradiction');
  const DIFFS = [t('Débutant'), t('Facile'), t('Moyen'), t('Difficile'), t('Expert'), t('Diabolique')];
  const MAX_DIFF = { 4: 1, 6: 3, 8: 3, 9: 5, 10: 3, 12: 3, 15: 2, 16: 2 };

  /* ---------- État logique ---------- */
  function makeState(L, vals, elims) {
    const g = geometry(L);
    const v = Int8Array.from(vals);
    const cands = new Int32Array(g.N2);
    for (let c = 0; c < g.N2; c++) {
      if (v[c]) continue;
      let m = g.ALL;
      for (const p of g.peers[c]) if (v[p]) m &= ~bit(v[p]);
      cands[c] = m;
    }
    if (elims) for (const [c, d] of elims) if (!v[c]) cands[c] &= ~bit(d);
    return { g, vals: v, cands };
  }
  function applyStep(st, step) {
    const g = st.g;
    if (step.place) {
      const [c, d] = step.place;
      st.vals[c] = d; st.cands[c] = 0;
      for (const p of g.peers[c]) st.cands[p] &= ~bit(d);
    }
    if (step.elim) for (const [c, d] of step.elim) st.cands[c] &= ~bit(d);
  }

  function combos(arr, k, cb) {
    const idx = [];
    (function rec(start) {
      if (idx.length === k) return cb(idx.map((i) => arr[i]));
      for (let i = start; i < arr.length; i++) {
        idx.push(i);
        if (rec(i + 1) === true) return true;
        idx.pop();
      }
    })(0);
  }

  function mk(tech, data) {
    return Object.assign({ tech, name: TECHS[tech].name, level: TECHS[tech].level, place: null, elim: [], pattern: [], digits: [], units: [] }, data);
  }

  /* --- Singletons --- */
  function findHiddenSingle(st) {
    const { g, vals, cands } = st;
    for (const u of g.units) {
      for (let d = 1; d <= g.n; d++) {
        const b = bit(d);
        let pos = -1, cnt = 0, placed = false;
        for (const c of u.cells) {
          if (vals[c] === d) { placed = true; break; }
          if (cands[c] & b) { cnt++; pos = c; }
        }
        if (placed || cnt !== 1) continue;
        return mk('hiddenSingle', {
          place: [pos, d], digits: [d], units: [u], pattern: [pos],
          hint1: t('Regarde {u}.', unitVars(u)),
          hint2: t('Un chiffre n\'a qu\'une seule place possible {uIn}.', unitVars(u)),
          text: t('{uIn}, le {d} ne peut aller qu\'en {c} : toutes les autres cases sont exclues par un {d} déjà présent sur leur ligne, leur colonne ou leur bloc.',
            Object.assign(unitVars(u), { d, c: cellName(g, pos) })),
        });
      }
    }
    return null;
  }
  function findNakedSingle(st) {
    const { g, cands } = st;
    for (let c = 0; c < g.N2; c++) {
      if (cands[c] && pop(cands[c]) === 1) {
        const d = lowDigit(cands[c]);
        return mk('nakedSingle', {
          place: [c, d], digits: [d], pattern: [c],
          units: [g.units[g.boxOf[c]]],
          hint1: t('Regarde la case {c}.', { c: cellName(g, c) }),
          hint2: t('Une case n\'a plus qu\'un seul candidat possible.'),
          text: t('La case {c} n\'a plus qu\'un seul candidat : {d}. Tous les autres chiffres sont exclus par sa ligne, sa colonne ou son bloc.', { c: cellName(g, c), d }),
        });
      }
    }
    return null;
  }

  /* --- Sous-ensembles nus / cachés --- */
  function findNakedSubset(st, k) {
    const { g, cands } = st;
    const tech = k === 2 ? 'nakedPair' : 'nakedTriple';
    for (const u of g.units) {
      const empties = u.cells.filter((c) => cands[c]);
      if (empties.length <= k) continue;
      const pool = empties.filter((c) => pop(cands[c]) <= k);
      let res = null;
      combos(pool, k, (set) => {
        let uni = 0; for (const c of set) uni |= cands[c];
        if (pop(uni) !== k) return;
        const elim = [];
        for (const c of empties) {
          if (set.indexOf(c) >= 0) continue;
          for (const d of digitsOf(cands[c] & uni)) elim.push([c, d]);
        }
        if (!elim.length) return;
        const ds = digitsOf(uni);
        res = mk(tech, {
          elim, pattern: set, digits: ds, units: [u],
          hint1: t('Regarde {u}.', unitVars(u)),
          hint2: k === 2 ? t('Cherche deux cases {uOf} qui se partagent exactement deux candidats.', unitVars(u))
            : t('Cherche trois cases {uOf} qui se partagent exactement trois candidats.', unitVars(u)),
          text: t('{uIn}, les cases {cells} ne peuvent contenir que {digits}. Ces {k} chiffres leur sont donc réservés : on élimine {elim}.',
            Object.assign(unitVars(u), { cells: listNames(g, set), digits: listDigits(ds), k, elim: elimText(g, elim) })),
        });
        return true;
      });
      if (res) return res;
    }
    return null;
  }
  function findHiddenSubset(st, k) {
    const { g, vals, cands } = st;
    const tech = k === 2 ? 'hiddenPair' : 'hiddenTriple';
    for (const u of g.units) {
      const empties = u.cells.filter((c) => cands[c]);
      if (empties.length <= k) continue;
      const pos = {};
      const digits = [];
      for (let d = 1; d <= g.n; d++) {
        if (u.cells.some((c) => vals[c] === d)) continue;
        const p = empties.filter((c) => cands[c] & bit(d));
        if (p.length >= 1 && p.length <= k) { pos[d] = p; digits.push(d); }
      }
      let res = null;
      combos(digits, k, (ds) => {
        const cellSet = [];
        for (const d of ds) for (const c of pos[d]) if (cellSet.indexOf(c) < 0) cellSet.push(c);
        if (cellSet.length !== k) return;
        let keep = 0; for (const d of ds) keep |= bit(d);
        const elim = [];
        for (const c of cellSet) for (const d of digitsOf(cands[c] & ~keep)) elim.push([c, d]);
        if (!elim.length) return;
        cellSet.sort((a, b) => a - b);
        res = mk(tech, {
          elim, pattern: cellSet, digits: ds, units: [u],
          hint1: t('Regarde {u}.', unitVars(u)),
          hint2: t('{uIn}, {k} chiffres ne peuvent aller que dans les mêmes {k} cases.', Object.assign(unitVars(u), { k })),
          text: t('{uIn}, les chiffres {digits} ne peuvent aller que dans {cells}. Ces cases leur sont réservées : on élimine leurs autres candidats ({elim}).',
            Object.assign(unitVars(u), { digits: listDigits(ds), cells: listNames(g, cellSet), elim: elimText(g, elim) })),
        });
        return true;
      });
      if (res) return res;
    }
    return null;
  }

  /* --- Intersections --- */
  function findPointing(st) {
    const { g, cands } = st;
    for (let b = 0; b < g.n; b++) {
      const box = g.boxes[b];
      for (let d = 1; d <= g.n; d++) {
        const bd = bit(d);
        const p = box.filter((c) => cands[c] & bd);
        if (p.length < 2) continue;
        for (const kind of ['row', 'col']) {
          const of = kind === 'row' ? g.rowOf : g.colOf;
          const line = of[p[0]];
          if (!p.every((c) => of[c] === line)) continue;
          const lineCells = kind === 'row' ? g.rows[line] : g.cols[line];
          const elim = lineCells.filter((c) => g.boxOf[c] !== b && (cands[c] & bd)).map((c) => [c, d]);
          if (!elim.length) continue;
          const lu = g.units.find((u) => u.type === kind && u.idx === line);
          const bu = g.units[b];
          return mk('pointing', {
            elim, pattern: p, digits: [d], units: [bu, lu],
            hint1: t('Regarde le bloc {b}.', { b: b + 1 }),
            hint2: kind === 'row' ? t('Dans le bloc {b}, un chiffre est cantonné à une seule ligne.', { b: b + 1 })
              : t('Dans le bloc {b}, un chiffre est cantonné à une seule colonne.', { b: b + 1 }),
            text: t(kind === 'row'
              ? 'Dans le bloc {b}, le {d} ne peut se trouver que sur {l} ({cells}). Le {d} {lOf} sera donc dans ce bloc : on l\'élimine du reste de la ligne ({elim}).'
              : 'Dans le bloc {b}, le {d} ne peut se trouver que sur {l} ({cells}). Le {d} {lOf} sera donc dans ce bloc : on l\'élimine du reste de la colonne ({elim}).',
            Object.assign(unitVars(lu, 'l'), { b: b + 1, d, cells: listNames(g, p), elim: listNames(g, elim.map((e) => e[0])) })),
          });
        }
      }
    }
    return null;
  }
  function findClaiming(st) {
    const { g, cands } = st;
    for (const kind of ['row', 'col']) {
      const lines = kind === 'row' ? g.rows : g.cols;
      for (let i = 0; i < g.n; i++) {
        for (let d = 1; d <= g.n; d++) {
          const bd = bit(d);
          const p = lines[i].filter((c) => cands[c] & bd);
          if (p.length < 2) continue;
          const b = g.boxOf[p[0]];
          if (!p.every((c) => g.boxOf[c] === b)) continue;
          const elim = g.boxes[b].filter((c) => (kind === 'row' ? g.rowOf[c] !== i : g.colOf[c] !== i) && (cands[c] & bd)).map((c) => [c, d]);
          if (!elim.length) continue;
          const lu = g.units.find((u) => u.type === kind && u.idx === i);
          return mk('claiming', {
            elim, pattern: p, digits: [d], units: [lu, g.units[b]],
            hint1: t('Regarde {u}.', unitVars(lu)),
            hint2: t('Sur {u}, un chiffre est cantonné à un seul bloc.', unitVars(lu)),
            text: t(kind === 'row'
              ? 'Sur {u}, le {d} ne peut se trouver que dans le bloc {b} ({cells}). Le {d} de ce bloc sera donc sur cette ligne : on l\'élimine des autres cases du bloc ({elim}).'
              : 'Sur {u}, le {d} ne peut se trouver que dans le bloc {b} ({cells}). Le {d} de ce bloc sera donc sur cette colonne : on l\'élimine des autres cases du bloc ({elim}).',
            Object.assign(unitVars(lu), { d, b: b + 1, cells: listNames(g, p), elim: listNames(g, elim.map((e) => e[0])) })),
          });
        }
      }
    }
    return null;
  }

  /* --- Poissons (X-Wing, Swordfish) --- */
  function findFish(st, k) {
    const { g, cands } = st;
    const tech = k === 2 ? 'xWing' : 'swordfish';
    for (const kind of ['row', 'col']) {
      const base = kind === 'row' ? g.rows : g.cols;
      const cover = kind === 'row' ? g.cols : g.rows;
      const crossOf = kind === 'row' ? g.colOf : g.rowOf;
      for (let d = 1; d <= g.n; d++) {
        const bd = bit(d);
        const lines = [];
        for (let i = 0; i < g.n; i++) {
          const p = base[i].filter((c) => cands[c] & bd);
          if (p.length >= 2 && p.length <= k) lines.push({ i, p });
        }
        let res = null;
        combos(lines, k, (set) => {
          const crossSet = [];
          for (const l of set) for (const c of l.p) if (crossSet.indexOf(crossOf[c]) < 0) crossSet.push(crossOf[c]);
          if (crossSet.length !== k) return;
          const baseIdx = set.map((l) => l.i);
          const elim = [];
          for (const x of crossSet) for (const c of cover[x]) {
            const bi = kind === 'row' ? g.rowOf[c] : g.colOf[c];
            if (baseIdx.indexOf(bi) < 0 && (cands[c] & bd)) elim.push([c, d]);
          }
          if (!elim.length) return;
          const pattern = [];
          set.forEach((l) => l.p.forEach((c) => pattern.push(c)));
          const bNames = baseIdx.map((i) => i + 1).sort((a, b) => a - b);
          const cNames = crossSet.map((i) => i + 1).sort((a, b) => a - b);
          const V = { d, bl: listDigits(bNames), cl: listDigits(cNames), tech: TECHS[tech].name, elim: elimText(g, elim) };
          res = mk(tech, {
            elim, pattern, digits: [d],
            units: baseIdx.map((i) => g.units.find((u) => u.type === kind && u.idx === i)),
            hint1: kind === 'row' ? t('Regarde les lignes {bl}.', V) : t('Regarde les colonnes {bl}.', V),
            hint2: t('Cherche un {tech} sur les {d}.', V),
            text: kind === 'row'
              ? t('Sur les lignes {bl}, le {d} n\'est possible que dans les colonnes {cl}. Quelle que soit la répartition, ces colonnes recevront leur {d} sur ces lignes : on élimine {elim}.', V)
              : t('Sur les colonnes {bl}, le {d} n\'est possible que dans les lignes {cl}. Quelle que soit la répartition, ces lignes recevront leur {d} sur ces colonnes : on élimine {elim}.', V),
          });
          return true;
        });
        if (res) return res;
      }
    }
    return null;
  }

  /* --- Ailes (XY-Wing, XYZ-Wing) --- */
  function findXYWing(st) {
    const { g, cands, } = st;
    const N2 = g.N2;
    for (let pv = 0; pv < N2; pv++) {
      const pm = cands[pv];
      if (!pm || pop(pm) !== 2) continue;
      const wings = g.peers[pv].filter((c) => cands[c] && pop(cands[c]) === 2 && pop(cands[c] & pm) === 1);
      for (let i = 0; i < wings.length; i++) for (let j = i + 1; j < wings.length; j++) {
        const a = wings[i], b = wings[j];
        const ma = cands[a], mb = cands[b];
        if ((ma & pm) === (mb & pm)) continue;
        const za = ma & ~pm, zb = mb & ~pm;
        if (za !== zb) continue;
        const z = lowDigit(za);
        const elim = [];
        for (let c = 0; c < N2; c++) {
          if (c === pv || c === a || c === b) continue;
          if ((cands[c] & za) && g.sees[c * N2 + a] && g.sees[c * N2 + b]) elim.push([c, z]);
        }
        if (!elim.length) continue;
        const [x, y] = digitsOf(pm);
        return mk('xyWing', {
          elim, pattern: [pv, a, b], digits: [x, y, z],
          hint1: t('Concentre-toi sur les cases à deux candidats autour de {p}.', { p: cellName(g, pv) }),
          hint2: t('Cherche un XY-Wing pivotant sur {p}.', { p: cellName(g, pv) }),
          text: t('Le pivot {p} vaut {x} ou {y}. Ses deux ailes {a} et {b} contiennent chacune un de ces chiffres et le {z}. Dans tous les cas, l\'une des deux ailes vaudra {z} : toute case qui voit les deux ailes ne peut pas être {z}. On élimine {elim}.',
            { p: cellName(g, pv), x, y, a: cellName(g, a), b: cellName(g, b), z, elim: elimText(g, elim) }),
        });
      }
    }
    return null;
  }
  function findXYZWing(st) {
    const { g, cands } = st;
    const N2 = g.N2;
    for (let pv = 0; pv < N2; pv++) {
      const pm = cands[pv];
      if (!pm || pop(pm) !== 3) continue;
      const wings = g.peers[pv].filter((c) => cands[c] && pop(cands[c]) === 2 && (cands[c] & ~pm) === 0);
      for (let i = 0; i < wings.length; i++) for (let j = i + 1; j < wings.length; j++) {
        const a = wings[i], b = wings[j];
        const ma = cands[a], mb = cands[b];
        if (ma === mb || (ma | mb) !== pm) continue;
        const zm = ma & mb;
        if (pop(zm) !== 1) continue;
        const z = lowDigit(zm);
        const elim = [];
        for (let c = 0; c < N2; c++) {
          if (c === pv || c === a || c === b) continue;
          if ((cands[c] & zm) && g.sees[c * N2 + pv] && g.sees[c * N2 + a] && g.sees[c * N2 + b]) elim.push([c, z]);
        }
        if (!elim.length) continue;
        return mk('xyzWing', {
          elim, pattern: [pv, a, b], digits: digitsOf(pm),
          hint1: t('Regarde la case à trois candidats {p} et ses voisines.', { p: cellName(g, pv) }),
          hint2: t('Cherche un XYZ-Wing pivotant sur {p}.', { p: cellName(g, pv) }),
          text: t('Le pivot {p} ({digits}) et ses ailes {a} et {b} contiennent tous le {z}, et l\'un des trois vaudra forcément {z}. Une case qui voit les trois ne peut donc pas être {z} : on élimine {elim}.',
            { p: cellName(g, pv), digits: listDigits(digitsOf(pm)), a: cellName(g, a), b: cellName(g, b), z, elim: elimText(g, elim) }),
        });
      }
    }
    return null;
  }

  /* --- Contradictions et chaînes de conséquences --- */
  function contradictionIn(st) {
    const { g, vals, cands } = st;
    for (const u of g.units) {
      let seen = 0;
      for (const c of u.cells) {
        const v = vals[c];
        if (!v) continue;
        if (seen & bit(v)) return { kind: 'dup', unit: u, digit: v, cells: u.cells.filter((x) => vals[x] === v) };
        seen |= bit(v);
      }
    }
    for (let c = 0; c < g.N2; c++) if (!vals[c] && !cands[c]) return { kind: 'cell', cell: c, cells: [c] };
    for (const u of g.units) {
      for (let d = 1; d <= g.n; d++) {
        const b = bit(d);
        if (!u.cells.some((c) => vals[c] === d || (cands[c] & b))) return { kind: 'unit', unit: u, digit: d, cells: u.cells.slice() };
      }
    }
    return null;
  }
  function contraText(g, k) {
    if (k.kind === 'cell') return t('la case {c} n\'a plus aucun candidat', { c: cellName(g, k.cell) });
    if (k.kind === 'dup') return t('il y a deux {d} {uIn}', Object.assign(unitVars(k.unit), { d: k.digit }));
    return t('le {d} n\'a plus aucune place {uIn}', Object.assign(unitVars(k.unit), { d: k.digit }));
  }
  function chainLink(g, l) {
    const v = Object.assign(l.unit ? unitVars(l.unit) : {}, { c: cellName(g, l.c), d: l.d });
    return l.why === 'nakedSingle' ? t('{c} = {d} (dernier candidat)', v) : t('{c} = {d} (seule place {uIn})', v);
  }
  function cloneState(st) { return { g: st.g, vals: Int8Array.from(st.vals), cands: Int32Array.from(st.cands) }; }
  function placeIn(st, c, d) { applyStep(st, { place: [c, d] }); }
  /* Enchaîne les singletons jusqu'à une contradiction, un blocage ou la fin. */
  function propagate(st, max) {
    const chain = [];
    for (let i = 0; i < (max || 60); i++) {
      const k = contradictionIn(st);
      if (k) return { chain, contra: k };
      const s = findNakedSingle(st) || findHiddenSingle(st);
      if (!s) break;
      chain.push({ c: s.place[0], d: s.place[1], why: s.tech, unit: s.units[0] });
      applyStep(st, s);
    }
    return { chain, contra: contradictionIn(st), solved: !st.vals.some((v) => !v) };
  }
  function absurdStep(g, c, d, chain, contra) {
    const links = chain.map((l) => chainLink(g, l));
    const v = { c: cellName(g, c), d, contra: contraText(g, contra) };
    const text = t('Supposons {c} = {d}.', v) + ' ' +
      (links.length ? t('Alors {chain}.', { chain: links.join(t(', puis') + ' ') }) + ' ' : '') +
      t('Résultat : {contra}. C\'est absurde, donc {c} ne peut pas valoir {d}.', v);
    return mk('contradiction', {
      elim: [[c, d]], pattern: [c], digits: [d], chain, contra, contraText: v.contra,
      units: [g.units[g.boxOf[c]]],
      hint1: t('Concentre-toi sur la case {c}.', v),
      hint2: t('Suppose que {c} vaut {d} et suis les conséquences jusqu\'au bout.', v),
      text,
    });
  }
  function findContradiction(st) {
    const { g, vals, cands } = st;
    const cells = [];
    for (let c = 0; c < g.N2; c++) if (!vals[c] && pop(cands[c]) >= 2 && pop(cands[c]) <= 3) cells.push(c);
    cells.sort((a, b) => pop(cands[a]) - pop(cands[b]));
    let best = null;
    for (const c of cells) {
      for (const d of digitsOf(cands[c])) {
        const s2 = cloneState(st);
        placeIn(s2, c, d);
        const r = propagate(s2, 40);
        if (r.contra && (!best || r.chain.length < best.chain.length)) best = { c, d, chain: r.chain, contra: r.contra };
      }
      if (best && best.chain.length <= 4) break;
    }
    return best ? absurdStep(g, best.c, best.d, best.chain, best.contra) : null;
  }

  const FINDERS = {
    hiddenSingle: findHiddenSingle,
    nakedSingle: findNakedSingle,
    pointing: findPointing,
    claiming: findClaiming,
    nakedPair: (st) => findNakedSubset(st, 2),
    hiddenPair: (st) => findHiddenSubset(st, 2),
    nakedTriple: (st) => findNakedSubset(st, 3),
    hiddenTriple: (st) => findHiddenSubset(st, 3),
    xWing: (st) => findFish(st, 2),
    xyWing: findXYWing,
    swordfish: (st) => findFish(st, 3),
    xyzWing: findXYZWing,
    contradiction: findContradiction,
  };

  function findStep(st, order) {
    for (const t of order || TECH_ORDER) {
      const s = FINDERS[t](st);
      if (s) return s;
    }
    return null;
  }

  /* Résolution logique complète : sert à noter la difficulté. */
  function logicalSolve(n, puzzle, onStep, order) {
    const st = makeState(n, puzzle);
    let maxLevel = 0;
    const used = {};
    let steps = 0;
    for (;;) {
      if (!st.vals.some((v) => !v)) return { solved: true, maxLevel, used, steps };
      const s = findStep(st, order || GRADE_ORDER);
      if (!s) return { solved: false, maxLevel, used, steps };
      if (onStep && onStep(s, st) === true) return { stopped: true, step: s, maxLevel, used, steps };
      maxLevel = Math.max(maxLevel, s.level);
      used[s.tech] = (used[s.tech] || 0) + 1;
      applyStep(st, s);
      steps++;
    }
  }

  /* Difficulté (0..5) d'une grille. */
  function grade(L, puzzle) {
    const r = logicalSolve(L, puzzle), n = sizeOf(L);
    const givens = puzzle.filter((v) => v).length;
    let diff;
    if (!r.solved) diff = 5;
    else if (r.maxLevel === 0) diff = givens >= Math.round(n * n * 0.47) ? 0 : 1;
    else if (r.maxLevel === 2) {
      let l2 = 0;
      for (const t in r.used) if (TECHS[t].level === 2) l2 += r.used[t];
      diff = l2 >= 4 ? 3 : 2;
    } else diff = r.maxLevel; // 3..5
    diff = Math.min(diff, MAX_DIFF[n]);
    return { diff, solved: r.solved, used: r.used, givens };
  }

  /* ---------- Génération ---------- */
  function carve(L, solution, rng, minGivens, symmetric, deadline) {
    const g = geometry(L), n = L, budget = g.n > 9 ? 3000 + g.N2 * 20 : g.jig ? 6000 : 0;
    const puzzle = solution.slice();
    const order = shuffle(Array.from({ length: g.N2 }, (_, i) => i), rng);
    let givens = g.N2;
    for (const c of order) {
      if (givens <= minGivens) break;
      if (!puzzle[c]) continue;
      const mate = symmetric ? g.N2 - 1 - c : c;
      const v1 = puzzle[c], v2 = puzzle[mate];
      puzzle[c] = 0; puzzle[mate] = 0;
      const r = (deadline && Date.now() > deadline) ? { count: 2 } : solveCount(puzzle, n, 2, null, budget);
      if (r.count !== 1 || r.aborted) { puzzle[c] = v1; puzzle[mate] = v2; }
      else givens -= (mate === c ? 1 : 2);
    }
    return puzzle;
  }

  const TARGET_GIVENS = {
    9: [42, 32, 0, 0, 0, 0],
    6: [20, 14, 0, 0],
    4: [8, 5],
  };
  function targetGivens(n, diff, jig) {
    if (jig) return Math.round([0.5, 0.4, 0.3, 0.27, 0.24, 0][diff] * n * n);
    if (TARGET_GIVENS[n]) return TARGET_GIVENS[n][diff];
    return [0.52, 0.42, 0, 0][diff] * n * n | 0;
  }

  function generate(n, diff, code, jig) {
    const p = parseCode(code || '');
    if (p) { n = p.n; diff = p.diff; jig = p.jig; }
    diff = Math.min(diff, MAX_DIFF[n]);
    code = code || makeCode(n, diff, null, jig);
    const rng = rngFromSeed(code);
    const big = n > 9, t0 = Date.now(), budget = big ? 9000 : jig ? 7000 : 25000;
    const tries = big ? [2, 3, 12, 20][diff] : jig ? [4, 6, 40, 40, 60, 80][diff] : [6, 10, 150, 150, 400, 600][diff] * (n < 9 ? 4 : 1);
    let best = null;
    for (let t = 0; t < tries; t++) {
      let L = n, sol = null;
      for (let j = 0; j < 40 && !sol; j++) {
        L = jig ? { n, reg: jigsawRegions(n, rng) } : n;
        sol = randomSolution(L, rng);
      }
      if (!sol) continue;
      const sym = !jig && n === 9 && (diff <= 3 || rng() < 0.5);
      const puzzle = carve(L, sol, rng, targetGivens(n, diff, jig), sym, big || jig ? t0 + budget * 0.8 : 0);
      const gr = grade(L, puzzle);
      const dist = Math.abs(gr.diff - diff) * 10 + (diff >= 4 && !gr.solved && diff === 5 ? 1 : 0);
      if (!best || dist < best.dist) best = { puzzle, solution: sol, grade: gr, dist, reg: jig ? L.reg : null };
      if (gr.diff === diff && (diff < 5 || gr.solved || t > tries / 2)) break;
      if (best && Date.now() - t0 > budget) break;
    }
    return { n, reg: best.reg, diff, code, puzzle: best.puzzle, solution: best.solution, grade: best.grade.diff, used: best.grade.used, givens: best.grade.givens };
  }

  const DIFF_LETTERS = 'DFMHEX';
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function makeCode(n, diff, rnd, jig) {
    rnd = rnd || Math.random;
    let s = '';
    for (let i = 0; i < 6; i++) s += ALPH[Math.floor(rnd() * ALPH.length)];
    return n + (jig ? 'P' : '') + DIFF_LETTERS[diff] + '-' + s;
  }
  function parseCode(code) {
    const m = /^(4|6|8|9|10|12|15|16)(P?)([DFMHEX])-([A-Z0-9]{3,16})$/.exec(String(code).trim().toUpperCase());
    if (!m) return null;
    const n = +m[1], diff = DIFF_LETTERS.indexOf(m[3]), jig = !!m[2];
    if (diff > MAX_DIFF[n] || (jig && n === 4)) return null;
    return { n, diff, jig, code: m[0] };
  }

  /* ---------- Coach ---------- */
  /* Prochain coup logique depuis la position actuelle (valeurs correctes + éliminations déjà acquises). */
  function nextStep(n, vals, elims) {
    const st = makeState(n, vals, elims);
    return findStep(st);
  }
  function candidates(n, vals, elims) {
    return Array.from(makeState(n, vals, elims).cands);
  }

  /* Exercice : position où la technique demandée est le prochain coup logique. */
  function exercise(tech, seed) {
    const lvl = TECHS[tech].level;
    const diff = Math.max(2, lvl);
    const rng = rngFromSeed(seed || Math.random());
    const n = 9;
    const absurd = tech === 'contradiction';
    for (let t = 0; t < (absurd ? 2500 : 400); t++) {
      const sol = randomSolution(n, rng);
      const puzzle = carve(n, sol, rng, lvl === 0 ? 30 : 0, rng() < 0.6);
      let found = null;
      const r = logicalSolve(n, puzzle, (s, st) => {
        if (s.tech === tech) {
          // on évite les positions presque finies
          const empties = st.vals.filter((v) => !v).length;
          if (lvl === 0 && empties < 30) return false;
          found = { vals: Array.from(st.vals), cands: Array.from(st.cands), step: s };
          return true;
        }
        return false;
      }, absurd ? TECH_ORDER : GRADE_ORDER);
      if (r.stopped && found) {
        const elims = [];
        const base = makeState(n, found.vals);
        for (let c = 0; c < 81; c++) for (const d of digitsOf(base.cands[c] & ~found.cands[c])) elims.push([c, d]);
        return { n, puzzle, solution: sol, vals: found.vals, cands: found.cands, elims, step: found.step };
      }
    }
    return null;
  }

  /* Juge l'état actuel (avec les hypothèses du joueur) : contradiction immédiate, ou à venir par singletons. */
  function challenge(n, vals, elims) {
    const g = geometry(n);
    const st = makeState(n, vals, elims);
    const now = contradictionIn(st);
    if (now) return { now, chain: [], contra: now, text: contraText(g, now) };
    const r = propagate(st, 80);
    return { now: null, chain: r.chain, contra: r.contra, solved: r.solved, text: r.contra ? contraText(g, r.contra) : '' };
  }
  /* Teste « la case c vaut d » depuis la position donnée. */
  function testIdea(n, vals, elims, c, d) {
    const g = geometry(n);
    const base = makeState(n, vals, elims);
    const peer = g.peers[c].find((p) => base.vals[p] === d);
    if (peer != null) return { verdict: 'clash', peer, text: t('il y a déjà un {d} en {c}', { d, c: cellName(g, peer) }) };
    // Faux par l'absurde ?
    const st = cloneState(base); placeIn(st, c, d);
    const r = propagate(st, 60);
    if (r.contra) return { verdict: 'false', step: absurdStep(g, c, d, r.chain, r.contra) };
    // Vrai et démontrable ?
    if (base.cands[c] === bit(d)) return { verdict: 'true', how: 'naked', text: t('{c} n\'a plus que le {d} comme candidat.', { c: cellName(g, c), d }) };
    for (const u of g.units) {
      if (u.cells.indexOf(c) < 0) continue;
      if (u.cells.every((x) => x === c || !(base.cands[x] & bit(d)))) return { verdict: 'true', how: 'hidden', text: t('le {d} n\'a pas d\'autre place que {c} {uIn}.', Object.assign(unitVars(u), { d, c: cellName(g, c) })) };
    }
    const alts = digitsOf(base.cands[c]).filter((e) => e !== d);
    const proofs = [];
    for (const e of alts) {
      const s2 = cloneState(base); placeIn(s2, c, e);
      const r2 = propagate(s2, 60);
      if (!r2.contra) break;
      proofs.push(absurdStep(g, c, e, r2.chain, r2.contra));
    }
    if (alts.length && proofs.length === alts.length) return { verdict: 'true', how: 'alts', proofs };
    return { verdict: 'open', chain: r.chain };
  }
  function chainText(n, chain) { const g = geometry(n); return chain.map((l) => chainLink(g, l)); }

  const api = {
    challenge, testIdea, chainText,
    geometry, generate, grade, solve, countSolutions, nextStep, candidates, exercise,
    parseCode, makeCode, rngFromSeed, digitsOf, bit, pop, cellName,
    TECHS, TECH_ORDER, DIFFS, MAX_DIFF, SIZES, sizeOf,
  };
  root.SudokuEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
