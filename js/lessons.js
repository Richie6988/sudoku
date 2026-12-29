/* Contenu pédagogique de l'académie : une leçon par technique du coach. */
window.LESSONS = [
  {
    tech: 'hiddenSingle', tier: 'Les bases',
    summary: 'Un chiffre n\'a qu\'une seule place possible dans une ligne, une colonne ou un bloc.',
    body: [
      'Choisis un chiffre et une zone (un bloc, par exemple). Pour chaque case vide de la zone, vérifie si ce chiffre est déjà présent sur sa ligne, sa colonne ou son bloc.',
      'S\'il ne reste qu\'une seule case possible, le chiffre va forcément là. C\'est la technique la plus utilisée : commence toujours par balayer les blocs chiffre par chiffre.',
    ],
    tip: 'Balaye les chiffres les plus présents sur la grille en premier : ils laissent peu de places libres.',
  },
  {
    tech: 'nakedSingle', tier: 'Les bases',
    summary: 'Une case n\'a plus qu\'un seul candidat.',
    body: [
      'Prends une case et regarde tous les chiffres présents sur sa ligne, sa colonne et son bloc. S\'ils éliminent tous les chiffres sauf un, ce dernier est la réponse.',
      'Cette technique devient très puissante quand tu tiens tes notes à jour : une case réduite à une seule note est un singleton nu.',
    ],
    tip: 'Les cases au croisement d\'une ligne et d\'une colonne très remplies sont les meilleures candidates.',
  },
  {
    tech: 'pointing', tier: 'Intersections',
    summary: 'Dans un bloc, un chiffre est confiné à une seule ligne (ou colonne).',
    body: [
      'Si, dans un bloc, toutes les places possibles d\'un chiffre sont alignées sur la même ligne, alors ce chiffre sera sur cette ligne, à l\'intérieur du bloc.',
      'Conséquence : il ne peut pas apparaître ailleurs sur cette ligne. On l\'élimine des cases de la ligne situées hors du bloc.',
    ],
    tip: 'Le bloc « pointe » vers la ligne : suis la direction de l\'alignement.',
  },
  {
    tech: 'claiming', tier: 'Intersections',
    summary: 'Sur une ligne (ou colonne), un chiffre est confiné à un seul bloc.',
    body: [
      'C\'est l\'inverse de la paire pointante. Si, sur une ligne, toutes les places possibles d\'un chiffre tombent dans le même bloc, la ligne « réclame » ce chiffre dans ce bloc.',
      'On peut donc l\'éliminer des autres cases du bloc qui ne sont pas sur cette ligne.',
    ],
    tip: 'Regarde les lignes où un chiffre n\'a que 2 ou 3 places.',
  },
  {
    tech: 'nakedPair', tier: 'Sous-ensembles',
    summary: 'Deux cases d\'une zone se partagent exactement les deux mêmes candidats.',
    body: [
      'Si deux cases d\'une même zone ne peuvent contenir que {3, 7}, l\'une sera 3 et l\'autre 7. On ne sait pas laquelle, mais ces deux chiffres sont réservés.',
      'On élimine donc 3 et 7 de toutes les autres cases de la zone.',
    ],
    tip: 'Repère les cases avec exactement deux notes : les paires sautent aux yeux.',
  },
  {
    tech: 'hiddenPair', tier: 'Sous-ensembles',
    summary: 'Deux chiffres n\'ont que les deux mêmes places possibles dans une zone.',
    body: [
      'Si, dans une zone, le 4 et le 9 ne peuvent aller que dans les deux mêmes cases, ces deux cases contiendront 4 et 9.',
      'Leurs autres candidats sont donc faux : on les élimine. La paire était « cachée » parmi d\'autres notes.',
    ],
    tip: 'Pour chaque chiffre, compte ses places possibles dans la zone. Cherche deux chiffres à deux places identiques.',
  },
  {
    tech: 'nakedTriple', tier: 'Sous-ensembles',
    summary: 'Trois cases d\'une zone ne contiennent, à elles trois, que trois candidats.',
    body: [
      'Généralisation de la paire nue : trois cases dont l\'union des candidats est {1, 5, 8} (par exemple {1,5}, {5,8} et {1,8}).',
      'Ces trois chiffres leur sont réservés : on les élimine du reste de la zone. Chaque case n\'a pas besoin de contenir les trois chiffres.',
    ],
    tip: 'Pense « union » : l\'ensemble des notes des trois cases tient en trois chiffres.',
  },
  {
    tech: 'hiddenTriple', tier: 'Sous-ensembles',
    summary: 'Trois chiffres n\'ont que trois places possibles dans une zone.',
    body: [
      'Si trois chiffres d\'une zone ne peuvent aller que dans les trois mêmes cases, ces cases leur appartiennent.',
      'On élimine tous les autres candidats de ces trois cases.',
    ],
    tip: 'Technique rare et difficile à voir : vérifie-la quand une zone semble bloquée.',
  },
  {
    tech: 'xWing', tier: 'Poissons',
    summary: 'Un chiffre forme un rectangle sur deux lignes et deux colonnes.',
    body: [
      'Sur deux lignes, un chiffre n\'est possible que dans les deux mêmes colonnes. Les quatre cases forment un rectangle.',
      'Soit le chiffre occupe les coins « en diagonale », soit l\'autre diagonale. Dans les deux cas, chacune des deux colonnes reçoit son chiffre sur ces lignes : on l\'élimine du reste des colonnes.',
      'Le même raisonnement marche en inversant lignes et colonnes.',
    ],
    tip: 'Choisis un chiffre et cherche les lignes où il n\'a que deux places.',
  },
  {
    tech: 'xyWing', tier: 'Ailes',
    summary: 'Un pivot {X,Y} et deux ailes {X,Z} et {Y,Z} éliminent Z.',
    body: [
      'Le pivot ne peut valoir que X ou Y. S\'il vaut X, l\'aile {X,Z} vaut Z. S\'il vaut Y, l\'aile {Y,Z} vaut Z.',
      'Dans tous les cas, une des deux ailes vaut Z. Toute case qui voit les deux ailes ne peut donc pas contenir Z.',
    ],
    tip: 'Ne travaille qu\'avec des cases à deux candidats : ce sont les briques de l\'XY-Wing.',
  },
  {
    tech: 'swordfish', tier: 'Poissons',
    summary: 'Le X-Wing à trois lignes et trois colonnes.',
    body: [
      'Sur trois lignes, un chiffre n\'est possible que dans trois colonnes (pas forcément les trois sur chaque ligne).',
      'Ces trois colonnes recevront leur chiffre sur ces trois lignes : on l\'élimine du reste des colonnes.',
    ],
    tip: 'Cherche des lignes où le chiffre n\'a que deux ou trois places, dans les mêmes trois colonnes.',
  },
  {
    tech: 'xyzWing', tier: 'Ailes',
    summary: 'Un pivot {X,Y,Z} et deux ailes {X,Z} et {Y,Z} éliminent Z.',
    body: [
      'Variante de l\'XY-Wing où le pivot contient aussi Z. L\'un des trois (pivot ou ailes) vaudra forcément Z.',
      'On ne peut éliminer Z que des cases qui voient les trois cases à la fois, en général dans le bloc du pivot.',
    ],
    tip: 'Le pivot et une aile sont presque toujours dans le même bloc.',
  },
  {
    tech: 'contradiction', tier: 'Raisonnement',
    summary: 'Supposer un chiffre, suivre les conséquences, tomber sur une impossibilité.',
    body: [
      'Quand aucune technique ne marche, choisis une case avec deux ou trois candidats et suppose l\'un d\'eux. Déroule les coups forcés (singletons) qui en découlent.',
      'Si tu arrives à une impossibilité (une case sans candidat, un chiffre sans place dans une zone, un doublon), la supposition était fausse : tu peux rayer ce candidat.',
      'Dans le jeu, le bouton Hypothèse te permet de tester un pari en couleur, puis de revenir en arrière. Gaspard peut aussi juger ton pari.',
    ],
    tip: 'Choisis les cases à deux candidats : si l\'un mène à l\'absurde, l\'autre est forcément le bon.',
  },
];
