# Sudoku

Web app de Sudoku installable sur Android (PWA), 100 % hors ligne, sans compte ni serveur.

## Fonctions (V1)
- **Générateur infini** : 4×4, 6×6, 9×9, solution unique garantie, 6 niveaux notés selon les techniques réellement nécessaires.
- **Codes de grille** : chaque grille a un code (ex. `9M-K3F9QZ`) pour la rejouer. **Défi du jour** identique pour tous.
- **Jeu** : notes, annuler/rétablir, gomme, surlignage, nettoyage auto des notes, erreurs visibles ou masquées, pause, reprise.
- **Coach** : indice en 3 paliers (zone → technique → coup expliqué et appliqué). 12 techniques : singletons, paires/triplets nus et cachés, pointantes, réductions, X-Wing, Swordfish, XY-Wing, XYZ-Wing.
- **Académie** : une leçon par technique + exercices générés à l'infini (3 réussites = maîtrisée).
- **Progression** : XP, niveaux et rangs, série de jours, 22 badges, records, historique, courbe des temps.
- **Sauvegarde** locale, export/import JSON.

## Structure
```
index.html            écrans
css/app.css           design (clair/sombre)
js/engine.js          générateur, solveur, techniques, notation
js/worker.js          calculs en arrière-plan
js/lessons.js         contenu de l'académie
js/app.js             interface, partie, coach, progression
sw.js                 cache hors ligne
manifest.webmanifest  installation Android
```

## Langues
Français (langue source), anglais, espagnol, allemand, italien, portugais (Brésil). La langue suit celle du téléphone, ou se choisit dans Réglages.
- Les textes français du code servent de clés : `t('Texte')`, `tp(n, 'singulier', 'pluriel')`.
- Les traductions s'écrivent dans `i18n/*.txt` (une ligne `> texte français`, puis une ligne par langue).
- `node scripts/i18n-build.mjs` génère `js/locales/*.js` ; `node scripts/i18n-check.mjs --list` liste ce qui manque.

## Lancer en local
```bash
python3 -m http.server 8080
```
Puis ouvrir http://localhost:8080.

## Installer sur Android
L'installation (et le mode hors ligne) exige une page servie en HTTPS ou depuis `localhost`.
Ouvrir l'URL dans Chrome → menu ⋮ → **Ajouter à l'écran d'accueil** / **Installer l'application**.
Une fois installée, l'app fonctionne sans réseau ; les données restent sur le téléphone.
