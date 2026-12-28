/* Calculs lourds (génération, exercices) hors du fil principal. */
importScripts('engine.js');
self.onmessage = function (e) {
  const { id, type, args } = e.data;
  let result = null, error = null;
  try {
    if (type === 'generate') result = SudokuEngine.generate(args.n, args.diff, args.code);
    else if (type === 'exercise') result = SudokuEngine.exercise(args.tech, args.seed);
  } catch (err) { error = String(err && err.message || err); }
  self.postMessage({ id, result, error });
};
