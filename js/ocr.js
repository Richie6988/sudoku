/* Lecture d'une grille 9×9 sur photo, 100 % local.
   Étapes : seuillage adaptatif → plus grand composant (le quadrillage) → 4 coins →
   redressement de perspective → extraction des chiffres → reconnaissance par modèles
   (polices dessinées à la volée, puis modèles appris sur la grille elle-même).
   Chaque case est relue avec un zoom sur la photo pleine résolution. */
(function () {
  'use strict';
  const S = 450, CELL = S / 9;          // taille de la grille redressée
  const NW = 20, NH = 30;               // taille normalisée d'un chiffre
  const Z = 96;                         // zoom : chaque case est ré-échantillonnée en Z×Z depuis la photo pleine résolution

  /* ---------- Image ---------- */
  async function loadBitmap(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* repli */ }
    }
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }
  function toGray(src, maxSide) {
    const w0 = src.width, h0 = src.height;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.round(w0 * k), h = Math.round(h0 * k);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    // canal le plus clair : l'encre de couleur (cadre bleu, décor) devient « papier », seul le noir reste
    for (let i = 0; i < w * h; i++) {
      const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2];
      g[i] = 0.8 * Math.max(r, gg, b) + 0.2 * (r * 0.299 + gg * 0.587 + b * 0.114);
    }
    return { g, w, h, canvas: cv };
  }
  /* Seuillage adaptatif (moyenne locale, image intégrale). 1 = encre. */
  function threshold(g, w, h, win, C) {
    const W = w + 1;
    const I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; }
    }
    const r = win >> 1, out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const sum = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
        const mean = sum / ((y1 - y0) * (x1 - x0));
        out[y * w + x] = g[y * w + x] < mean - C ? 1 : 0;
      }
    }
    return out;
  }
  /* Composantes connexes (4-voisinage) dans une fenêtre. */
  function components(bin, w, x0, y0, x1, y1, onComp) {
    const seen = new Uint8Array(bin.length);
    const stack = new Int32Array((x1 - x0) * (y1 - y0) + 4);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const s = y * w + x;
      if (!bin[s] || seen[s]) continue;
      let sp = 0; stack[sp++] = s; seen[s] = 1;
      const c = { n: 0, minx: x, maxx: x, miny: y, maxy: y, pix: [] };
      let tl = Infinity, br = -Infinity, tr = -Infinity, bl = Infinity;
      while (sp) {
        const p = stack[--sp], px = p % w, py = (p - px) / w;
        c.n++; c.pix.push(p);
        if (px < c.minx) c.minx = px; if (px > c.maxx) c.maxx = px;
        if (py < c.miny) c.miny = py; if (py > c.maxy) c.maxy = py;
        const sm = px + py, df = px - py;
        if (sm < tl) { tl = sm; c.tl = [px, py]; } if (sm > br) { br = sm; c.br = [px, py]; }
        if (df > tr) { tr = df; c.tr = [px, py]; } if (df < bl) { bl = df; c.bl = [px, py]; }
        const nb = [p - 1, p + 1, p - w, p + w];
        for (let k = 0; k < 4; k++) {
          const q = nb[k], qx = q % w, qy = (q - qx) / w;
          if (qx < x0 || qx >= x1 || qy < y0 || qy >= y1 || (k < 2 && Math.abs(qx - px) !== 1)) continue;
          if (bin[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
        }
      }
      onComp(c);
    }
  }

  /* ---------- Perspective ---------- */
  function solve8(A, b) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      let mx = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[mx][i])) mx = r;
      [A[i], A[mx]] = [A[mx], A[i]]; [b[i], b[mx]] = [b[mx], b[i]];
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    return b.map((v, i) => v / A[i][i]);
  }
  function homography(dst) { // carré [0,S]² → coins (tl, tr, br, bl), dans l'image donnée
    const src = [[0, 0], [S, 0], [S, S], [0, S]];
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = src[i], [x, y] = dst[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const h = solve8(A, b);
    return (u, v) => {
      const z = h[6] * u + h[7] * v + 1;
      return [(h[0] * u + h[1] * v + h[2]) / z, (h[3] * u + h[4] * v + h[5]) / z];
    };
  }
  function warp(img, corners) {
    const H = homography(corners);
    const out = new Uint8Array(S * S);
    const { g, w, h } = img;
    for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
      const [x, y] = H(u + 0.5, v + 0.5);
      const xi = Math.min(w - 2, Math.max(0, Math.floor(x))), yi = Math.min(h - 2, Math.max(0, Math.floor(y)));
      const fx = Math.min(1, Math.max(0, x - xi)), fy = Math.min(1, Math.max(0, y - yi));
      const i = yi * w + xi;
      out[v * S + u] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
    }
    // aperçu couleur redressé
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d');
    const id = ctx.createImageData(S, S);
    const sctx = img.canvas.getContext('2d', { willReadFrequently: true });
    const sd = sctx.getImageData(0, 0, w, h).data;
    for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
      const [x, y] = H(u + 0.5, v + 0.5);
      const xi = Math.min(w - 1, Math.max(0, Math.round(x))), yi = Math.min(h - 1, Math.max(0, Math.round(y)));
      const si = (yi * w + xi) * 4, di = (v * S + u) * 4;
      id.data[di] = sd[si]; id.data[di + 1] = sd[si + 1]; id.data[di + 2] = sd[si + 2]; id.data[di + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    return { g: out, preview: cv };
  }

  /* ---------- Chiffres ---------- */
  function normalize(get, bx) { // get(x,y) ∈ [0,1], bx = {minx,maxx,miny,maxy}
    const bw = bx.maxx - bx.minx + 1, bh = bx.maxy - bx.miny + 1;
    const scale = Math.max(bw / NW, bh / NH);
    const tw = bw / scale, th = bh / scale;
    const ox = (NW - tw) / 2, oy = (NH - th) / 2;
    const v = new Float32Array(NW * NH);
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
      // échantillonnage par sur-échantillonnage 3×3
      let s = 0;
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const tx = (x + (sx + 0.5) / 3 - ox) * scale, ty = (y + (sy + 0.5) / 3 - oy) * scale;
        if (tx < 0 || ty < 0 || tx >= bw || ty >= bh) continue;
        s += get(bx.minx + Math.floor(tx), bx.miny + Math.floor(ty));
      }
      v[y * NW + x] = s / 9;
    }
    return center(blur(v));
  }
  function aspect(bx) { return (bx.maxx - bx.minx + 1) / (bx.maxy - bx.miny + 1); }
  function blur(v) { // flou 3×3 : rend la comparaison tolérante à l'épaisseur du trait
    const o = new Float32Array(v.length);
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= NW || yy >= NH) continue;
        s += v[yy * NW + xx] * (dx || dy ? 1 : 2); n += dx || dy ? 1 : 2;
      }
      o[y * NW + x] = s / n;
    }
    return o;
  }
  /* Nombre de « trous » d'un chiffre (0 : 1 2 3 5 7 · 1 : 4 6 9 · 2 : 8). */
  function holes(has, bx) {
    const w = bx.maxx - bx.minx + 3, h = bx.maxy - bx.miny + 3;
    const ink = (x, y) => x > 0 && y > 0 && x < w - 1 && y < h - 1 && has(bx.minx + x - 1, bx.miny + y - 1);
    const seen = new Uint8Array(w * h);
    const fill = (sx, sy) => {
      let n = 0; const st = [sx + sy * w]; seen[sx + sy * w] = 1;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w; n++;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = nx + ny * w;
          if (!seen[q] && !ink(nx, ny)) { seen[q] = 1; st.push(q); }
        }
      }
      return n;
    };
    fill(0, 0);
    let count = 0;
    const minArea = Math.max(3, (w - 2) * (h - 2) * 0.012);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (seen[x + y * w] || ink(x, y)) continue;
      if (fill(x, y) >= minArea) count++;
    }
    return Math.min(2, count);
  }
  function center(v) {
    let m = 0; for (const x of v) m += x; m /= v.length;
    let n = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= n;
    return v;
  }
  function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

  let TEMPLATES = null;
  function templates() {
    if (TEMPLATES) return TEMPLATES;
    TEMPLATES = [];
    const fonts = ['sans-serif', 'serif', 'monospace', 'Arial', 'Helvetica', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New', 'Roboto', 'Trebuchet MS'];
    const cv = document.createElement('canvas');
    cv.width = 80; cv.height = 80;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    for (const f of fonts) for (const wgt of ['400', '700', '900']) for (let d = 1; d <= 9; d++) {
      ctx.clearRect(0, 0, 80, 80);
      ctx.fillStyle = '#000'; ctx.font = wgt + ' 56px ' + f; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(d), 40, 42);
      const a = ctx.getImageData(0, 0, 80, 80).data;
      const bx = { minx: 80, maxx: -1, miny: 80, maxy: -1 };
      for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) if (a[(y * 80 + x) * 4 + 3] > 110) {
        if (x < bx.minx) bx.minx = x; if (x > bx.maxx) bx.maxx = x; if (y < bx.miny) bx.miny = y; if (y > bx.maxy) bx.maxy = y;
      }
      if (bx.maxx < 0) continue;
      const has = (x, y) => a[(y * 80 + x) * 4 + 3] > 110;
      TEMPLATES.push({ d, v: normalize((x, y) => (has(x, y) ? 1 : 0), bx), holes: holes(has, bx), asp: aspect(bx) });
    }
    return TEMPLATES;
  }
  function scores(cd, tpl) {
    const best = new Array(10).fill(-1);
    for (const t of tpl) {
      let s = dot(cd.v, t.v);
      if (cd.holes != null && t.holes != null && cd.holes !== t.holes) s -= 0.12;
      if (cd.asp != null && t.asp != null) s -= 0.8 * Math.max(0, Math.abs(cd.asp - t.asp) - 0.08);
      if (s > best[t.d]) best[t.d] = s;
    }
    return best;
  }
  /* Otsu : seuil qui sépare au mieux encre et papier dans une case. */
  function otsu(g) {
    const hist = new Array(256).fill(0);
    for (const x of g) hist[x]++;
    const total = g.length;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, t = 127;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; t = i; }
    }
    return t;
  }
  /* Zoom : ré-échantillonne une case en Z×Z depuis l'image pleine résolution. */
  function sampleCell(hi, H, r, c) {
    const out = new Uint8Array(Z * Z), m = 0.08;
    const { g, w, h } = hi;
    for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) {
      const u = (c + m + (1 - 2 * m) * (x + 0.5) / Z) * CELL, v = (r + m + (1 - 2 * m) * (y + 0.5) / Z) * CELL;
      const [px, py] = H(u, v);
      const xi = Math.min(w - 2, Math.max(0, Math.floor(px))), yi = Math.min(h - 2, Math.max(0, Math.floor(py)));
      const fx = Math.min(1, Math.max(0, px - xi)), fy = Math.min(1, Math.max(0, py - yi)), i = yi * w + xi;
      out[y * Z + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
    }
    return out;
  }
  /* Chiffre d'une case zoomée : seuil d'Otsu local, on écarte les morceaux de quadrillage (qui touchent le bord). */
  function zoomDigit(cg) {
    // fond local (fenêtre plus large qu'un trait) : insensible aux ombres et à l'épaisseur
    const r = Math.round(Z / 5), W = Z + 1, I = new Float64Array(W * W);
    for (let y = 0; y < Z; y++) { let row = 0; for (let x = 0; x < Z; x++) { row += cg[y * Z + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
    const dark = new Float32Array(Z * Z);
    let dmax = 0;
    for (let y = 0; y < Z; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(Z, y + r + 1);
      for (let x = 0; x < Z; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(Z, x + r + 1);
        const mean = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
        const d = mean - cg[y * Z + x];
        dark[y * Z + x] = d;
        if (d > dmax && x > Z * 0.15 && x < Z * 0.85 && y > Z * 0.15 && y < Z * 0.85) dmax = d;
      }
    }
    if (dmax < 22) return null;                                   // rien d'assez sombre au centre : case vide
    const bin = new Uint8Array(Z * Z);
    for (let i = 0; i < Z * Z; i++) bin[i] = dark[i] > Math.max(12, dmax * 0.35) ? 1 : 0;
    const comps = [];
    components(bin, Z, 0, 0, Z, Z, (k) => comps.push(k));
    const edge = (k) => k.minx <= 0 || k.miny <= 0 || k.maxx >= Z - 1 || k.maxy >= Z - 1;
    let best = null;
    for (const k of comps) {
      const kw = k.maxx - k.minx + 1, kh = k.maxy - k.miny + 1;
      if (k.n < Z * Z * 0.003 || kh < Z * 0.12 || kh > Z * 0.97 || kw > Z * 0.85) continue;
      if (edge(k) && (kw > Z * 0.6 || kh > Z * 0.9 || k.n < Z * Z * 0.02)) continue;
      const cx = (k.minx + k.maxx) / 2, cy = (k.miny + k.maxy) / 2;
      if (cx < Z * 0.18 || cx > Z * 0.82 || cy < Z * 0.18 || cy > Z * 0.82) continue;
      if (!best || k.n > best.n) best = k;
    }
    if (!best) return null;
    const bx = { minx: best.minx, maxx: best.maxx, miny: best.miny, maxy: best.maxy };
    const pix = new Set(best.pix);
    for (const k of comps) {
      if (k === best || edge(k) || k.n < 6) continue;
      if (k.maxx >= bx.minx - 3 && k.minx <= bx.maxx + 3 && k.maxy >= bx.miny - 3 && k.miny <= bx.maxy + 3) {
        k.pix.forEach((p) => pix.add(p));
        bx.minx = Math.min(bx.minx, k.minx); bx.maxx = Math.max(bx.maxx, k.maxx);
        bx.miny = Math.min(bx.miny, k.miny); bx.maxy = Math.max(bx.maxy, k.maxy);
      }
    }
    const has = (x, y) => pix.has(y * Z + x);
    return { v: normalize((x, y) => (has(x, y) ? 1 : 0), bx), holes: holes(has, bx), asp: aspect(bx) };
  }
  function rank(sc) {
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => sc[b] - sc[a]);
    return { d: order[0], alt: order[1], conf: sc[order[0]] - sc[order[1]], score: sc[order[0]] };
  }

  /* Corrige les doublons en basculant les cases les moins sûres vers leur 2e choix. */
  function repair(digits, info) {
    const conflicts = () => {
      const bad = new Set();
      for (let i = 0; i < 81; i++) {
        if (!digits[i]) continue;
        const r = Math.floor(i / 9), c = i % 9;
        for (let j = i + 1; j < 81; j++) {
          if (digits[j] !== digits[i]) continue;
          const r2 = Math.floor(j / 9), c2 = j % 9;
          if (r === r2 || c === c2 || (Math.floor(r / 3) === Math.floor(r2 / 3) && Math.floor(c / 3) === Math.floor(c2 / 3))) { bad.add(i); bad.add(j); }
        }
      }
      return bad;
    };
    for (let it = 0; it < 6; it++) {
      const bad = [...conflicts()];
      if (!bad.length) return;
      bad.sort((a, b) => info[a].conf - info[b].conf);
      const i = bad[0];
      if (info[i].swapped) return;
      digits[i] = info[i].alt; info[i].swapped = true; info[i].conf = 0;
    }
  }

  async function read(file) {
    const bmp = await loadBitmap(file);
    const img = toGray(bmp, 900);
    const bin = threshold(img.g, img.w, img.h, Math.max(15, Math.round(Math.max(img.w, img.h) / 28) | 1), 9);
    // le quadrillage = composant au plus grand encombrement
    let grid = null;
    components(bin, img.w, 0, 0, img.w, img.h, (k) => {
      const bw = k.maxx - k.minx, bh = k.maxy - k.miny, area = bw * bh;
      const squarish = Math.min(bw, bh) / Math.max(bw, bh || 1) > 0.55;
      if (k.n > 200 && squarish && area > img.w * img.h * 0.06) {
        // un quadrillage a des lignes qui traversent son centre ; un contour (bord de page), non
        const x0 = k.minx + bw * 0.25, x1 = k.minx + bw * 0.75, y0 = k.miny + bh * 0.25, y1 = k.miny + bh * 0.75;
        let inner = 0;
        for (const p of k.pix) { const x = p % img.w, y = (p - x) / img.w; if (x > x0 && x < x1 && y > y0 && y < y1) inner++; }
        k.score = inner; k.area = area;
        if (!grid || k.score > grid.score) grid = k;
      }
      k.pix = null;
    });
    if (!grid || grid.area < img.w * img.h * 0.08) throw new Error('Grille introuvable');
    const corners = [grid.tl, grid.tr, grid.br, grid.bl];
    const wp = warp(img, corners);                       // aperçu
    // zoom : on relit chaque case dans la photo en haute résolution
    const hi = toGray(bmp, 2400), k = hi.w / img.w;
    const H = homography(corners.map(([x, y]) => [(x + 0.5) * k - 0.5, (y + 0.5) * k - 0.5]));
    const tpl = templates();
    const vecs = [], info = [], digits = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      const cg = sampleCell(hi, H, Math.floor(i / 9), i % 9);
      const cd = zoomDigit(cg);
      vecs.push(cd);
      if (!cd) { info.push({ empty: true, conf: 1 }); continue; }
      const rk = rank(scores(cd, tpl));
      info.push(rk); digits[i] = rk.d;
    }
    // 2e passe : modèles appris sur la police de la grille
    const own = [];
    for (let d = 1; d <= 9; d++) {
      const pick = [];
      for (let i = 0; i < 81; i++) if (digits[i] === d && info[i].conf > 0.04) pick.push(vecs[i]);
      if (!pick.length) continue;
      const m = new Float32Array(NW * NH), hc = [0, 0, 0];
      let as = 0;
      pick.forEach((cd) => { for (let j = 0; j < m.length; j++) m[j] += cd.v[j]; hc[cd.holes]++; as += cd.asp; });
      own.push({ d, v: center(m), holes: hc.indexOf(Math.max(...hc)), asp: as / pick.length });
    }
    if (own.length >= 5) {
      for (let i = 0; i < 81; i++) {
        if (!vecs[i]) continue;
        const a = scores(vecs[i], tpl), b = scores(vecs[i], own);
        const comb = a.map((x, d) => (b[d] > -1 ? 0.4 * x + 0.6 * b[d] : x - 0.15));
        const rk = rank(comb);
        info[i] = rk; digits[i] = rk.d;
      }
    }
    repair(digits, info);
    const unsure = [];
    for (let i = 0; i < 81; i++) if (digits[i] && (info[i].conf < 0.05 || info[i].swapped)) unsure.push(i);
    return { digits, unsure, preview: wp.preview.toDataURL('image/jpeg', 0.8) };
  }

  window.SudokuOCR = { read };
})();
