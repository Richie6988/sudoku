/* Traductions. Le français est la langue source : les textes du code servent de clés,
   chaque langue est un dictionnaire « texte français → traduction » (js/locales/*.js).
   Utilisable dans la page comme dans le Web Worker. */
(function (root) {
  'use strict';
  const LANGS = { fr: 'Français', en: 'English', es: 'Español', de: 'Deutsch', it: 'Italiano', pt: 'Português' };
  const LOCALE = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', de: 'de-DE', it: 'it-IT', pt: 'pt-BR' };
  const dict = {};
  const missing = new Set();
  let lang = 'fr';

  function detect() {
    let pref = 'auto';
    try { pref = (JSON.parse(root.localStorage.getItem('sudoku.v1') || '{}').settings || {}).lang || 'auto'; } catch (e) { /* worker */ }
    if (LANGS[pref]) return pref;
    const nav = root.navigator || {};
    for (const l of nav.languages || [nav.language]) { const k = String(l || '').slice(0, 2).toLowerCase(); if (LANGS[k]) return k; }
    return 'en';
  }
  function fill(s, v) {
    if (!v) return s;
    const out = s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
    // un texte qui commence par un élément inséré prend une majuscule (« na linha 3, … » → « Na linha 3, … »)
    return s.charAt(0) === '{' ? out.charAt(0).toUpperCase() + out.slice(1) : out;
  }
  // Une clé peut porter un contexte (« Annuler@@undo ») quand un même mot français se traduit de deux façons.
  function t(src, vars) {
    let s = src.replace(/@@\w+$/, '');
    if (lang !== 'fr') {
      const d = dict[lang];
      if (d && d[src] != null) s = d[src];
      else { missing.add(src); if (dict.en && dict.en[src] != null) s = dict.en[src]; }
    }
    return fill(s, vars);
  }
  // Pluriel : en français et en portugais, 0 et 1 sont au singulier ; ailleurs, 1 seulement.
  function tp(n, one, other, vars) {
    const sing = lang === 'fr' || lang === 'pt' ? Math.abs(n) <= 1 : n === 1;
    return t(sing ? one : other, Object.assign({ n }, vars));
  }
  function translateDOM(el) {
    if (lang === 'fr' || typeof document === 'undefined') return;
    const w = document.createTreeWalker(el || document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    (el || document.body).querySelectorAll('[data-i18n]').forEach((x) => { x.textContent = t(x.dataset.i18n); });
    nodes.forEach((n) => {
      const p = n.parentElement;
      if (!p || /^(SCRIPT|STYLE)$/.test(p.nodeName) || p.closest('svg,[translate="no"],[data-i18n]')) return;
      const m = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/), key = m[2].replace(/\s+/g, ' ');
      if (/[A-Za-zÀ-ÿ]{2}/.test(key)) n.nodeValue = m[1] + t(key) + m[3];
    });
    (el || document.body).querySelectorAll('[placeholder],[aria-label],[title]').forEach((x) => {
      if (x.closest('[translate="no"]')) return;
      for (const a of ['placeholder', 'aria-label', 'title']) {
        const v = x.getAttribute(a);
        if (v && /[A-Za-zÀ-ÿ]{2}/.test(v)) x.setAttribute(a, t(v));
      }
    });
  }
  function setLang(l) {
    lang = LANGS[l] ? l : 'fr';
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
  }
  const locale = () => LOCALE[lang];
  root.I18N = {
    LANGS, t, tp, translateDOM, setLang, missing, locale,
    get lang() { return lang; },
    add(l, d) { dict[l] = Object.assign(dict[l] || {}, d); },
    has(l, src) { return !!(dict[l] && dict[l][src] != null); },
    dict,
    num: (x, digits) => Number(x).toLocaleString(locale(), digits != null ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : undefined),
    month: (i) => new Intl.DateTimeFormat(locale(), { month: 'short' }).format(new Date(2024, i, 15)),
  };
  setLang(detect());
})(typeof self !== 'undefined' ? self : this);
