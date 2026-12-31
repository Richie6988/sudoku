/* Calculs lourds (génération, exercices) hors du fil principal. */
importScripts('i18n.js', 'locales/en.js', 'locales/es.js', 'locales/de.js', 'locales/it.js', 'locales/pt.js', 'engine.js');
self.onmessage = function (e) {
  const { id, type, args, lang } = e.data;
  if (lang && lang !== I18N.lang) I18N.setLang(lang);
  let result = null, error = null;
  try {
    if (type === 'generate') result = SudokuEngine.generate(args.n, args.diff, args.code);
    else if (type === 'exercise') result = SudokuEngine.exercise(args.tech, args.seed);
  } catch (err) { error = String(err && err.message || err); }
  self.postMessage({ id, result, error });
};
