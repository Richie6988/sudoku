// Construit js/locales/<langue>.js à partir des sources i18n/*.txt : node scripts/i18n-build.mjs [dossier-source] [dossier-sortie]
// Format : une ligne « > texte français », puis une ligne par langue « en English text ».
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const src = root + (process.argv[2] || 'i18n') + '/', out = root + (process.argv[3] || 'js/locales') + '/';
const LANGS = ['en', 'es', 'de', 'it', 'pt'];
const dict = Object.fromEntries(LANGS.map((l) => [l, {}]));
let key = null, errors = 0;
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.txt')).sort()) {
  fs.readFileSync(src + f, 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    if (line.startsWith('> ')) { key = line.slice(2).trim(); return; }
    const l = line.slice(0, 2), v = line.slice(3).trim();
    if (!LANGS.includes(l) || line[2] !== ' ' || key == null) { console.error(f + ':' + (i + 1) + ' ligne illisible : ' + line); errors++; return; }
    if (dict[l][key] != null) { console.error(f + ':' + (i + 1) + ' doublon ' + l + ' : ' + key); errors++; }
    dict[l][key] = v;
  });
}
fs.mkdirSync(out, { recursive: true });
for (const l of LANGS) fs.writeFileSync(out + l + '.js', '/* Généré par scripts/i18n-build.mjs depuis i18n/*.txt : ne pas modifier à la main. */\nI18N.add(\'' + l + '\', ' + JSON.stringify(dict[l], null, 1) + ');\n');
console.log(LANGS.map((l) => l + ' ' + Object.keys(dict[l]).length).join(' · '));
process.exit(errors ? 1 : 0);
