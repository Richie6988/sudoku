// Vérifie que chaque langue traduit tous les textes : node scripts/i18n-check.mjs [--list] [--json fichier]
// Clés = textes français passés à t()/tp() ou modèles « {…} », leçons de l'académie, textes de index.html.
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('..', import.meta.url).pathname;
const read = (f) => fs.readFileSync(root + f, 'utf8');
const unq = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
const keys = new Map();
const add = (k, where, any) => { k = k.replace(/\s+/g, ' ').trim(); if ((any ? /\S/ : /[A-Za-zÀ-ÿ]{2}/).test(k) && !keys.has(k)) keys.set(k, where); };
const JS = (process.env.I18N_JS || 'js/app.js js/engine.js').split(' ').filter((f) => fs.existsSync(root + f));
const lit = "'((?:[^'\\\\\\n]|\\\\.)*)'";
for (const f of JS) {
  const s = read(f);
  for (const m of s.matchAll(new RegExp('\\btp?\\((?:[^,()]+,\\s*)?' + lit + '(?:,\\s*' + lit + ')?', 'g'))) { add(unq(m[1]), f, true); if (m[2] && /\{/.test(m[2])) add(unq(m[2]), f, true); }
  for (const m of s.matchAll(new RegExp(lit, 'g'))) if (/\{\w+\}/.test(m[1]) && /[a-zà-ÿ]{3} /.test(m[1]) && !/[<=]/.test(m[1])) add(unq(m[1]), f);
}
const ctx = { window: {} }; vm.runInNewContext(read('js/lessons.js'), ctx);
for (const L of ctx.window.LESSONS) [L.tier, L.summary, L.tip, ...L.body].forEach((x) => add(x, 'lessons'));
for (const f of (process.env.I18N_HTML || 'index.html').split(' ')) {
  if (!fs.existsSync(root + f)) continue;
  const html = read(f).replace(/<(script|style|svg|title|head)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]*translate="no"[^>]*>[^<]*/g, '');
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) add(m[1], f);
  for (const m of html.replace(/(<[^>]*data-i18n=[^>]*>)[^<]*/g, '$1').matchAll(/>([^<>]+)</g)) add(m[1].replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'), f);
  for (const m of html.matchAll(/\s(?:placeholder|aria-label|title)="([^"]+)"/g)) add(m[1], f);
}
const arg = process.argv;
if (arg.includes('--json')) { fs.writeFileSync(arg[arg.indexOf('--json') + 1], JSON.stringify([...keys.keys()], null, 1)); }
const sandbox = { self: {}, navigator: { languages: ['fr'] } };
sandbox.self = sandbox; vm.createContext(sandbox);
vm.runInContext(read('js/i18n.js'), sandbox);
const extra = (process.env.I18N_LOCALES_EXTRA || '').split(' ').filter(Boolean);
let bad = 0;
for (const l of Object.keys(sandbox.I18N.LANGS).filter((x) => x !== 'fr')) {
  for (const f of ['js/locales/' + l + '.js', ...extra]) if (fs.existsSync(root + f)) vm.runInContext(read(f), sandbox);
  const d = sandbox.I18N.dict[l] || {};
  const miss = [...keys.keys()].filter((k) => d[k] == null);
  const unused = Object.keys(d).filter((k) => !keys.has(k));
  // {u}, {uIn} et {uOf} sont trois formes de la même zone : une langue peut employer l'une pour l'autre.
  const fam = (v) => v.replace(/(In|Of)$/, '');
  const ph = [...keys.keys()].filter((k) => d[k] != null && [...k.matchAll(/\{(\w+)\}/g)].some((m) => ![...d[k].matchAll(/\{(\w+)\}/g)].some((x) => fam(x[1]) === fam(m[1]))));
  console.log(l + ': ' + (keys.size - miss.length) + '/' + keys.size + (miss.length ? ' — ' + miss.length + ' manquant(s)' : '') + (ph.length ? ' — ' + ph.length + ' variable(s) perdue(s)' : '') + (unused.length ? ' — ' + unused.length + ' inutilisé(s)' : ''));
  if (arg.includes('--list')) { miss.slice(0, 40).forEach((k) => console.log('   - ' + k)); ph.forEach((k) => console.log('   ! ' + k)); unused.slice(0, 20).forEach((k) => console.log('   ~ ' + k)); }
  bad += miss.length + ph.length;
}
process.exit(bad ? 1 : 0);
