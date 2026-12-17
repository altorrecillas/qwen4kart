// Datos de personajes y circuitos.
// Los circuitos "Gava Grand Circuit" y "Circuit de Catalunya" provienen del
// juego antiguo (juego/index.html), escalados a longitud arcade (~1050-1250 m).

export const ROSTER = [
  { name: 'Camilo', body: 0x1144ee, accent: 0x002299, skill: 1.05 },
  { name: 'Rafa',   body: 0xff7700, accent: 0xcc4400, skill: 1.00 },
  { name: 'Alba',   body: 0xff44aa, accent: 0xcc1177, skill: 0.97 },
  { name: 'Ivan',   body: 0x7a5230, accent: 0x4a2e10, skill: 0.92, lPlate: true }
];

export const TRACKS = [
  {
    name: 'Valle Verde',
    laps: 3,
    samples: 360,
    scale: 1,
    controls: [
      [0, -90], [60, -95], [110, -70], [130, -20], [115, 30], [135, 75],
      [100, 110], [40, 95], [0, 115], [-60, 100], [-110, 110], [-140, 60],
      [-115, 10], [-140, -45], [-95, -90], [-40, -70]
    ],
    theme: { sky: 0x87c5eb, ground: 0x5fb56a, hill: 0x3f7a46, tree: 0x2e7d32, sun: 0xfff2d6, hemiGround: 0x3e7a46 }
  },
  {
    name: 'Cañón Rojo',
    laps: 3,
    samples: 360,
    scale: 1,
    controls: [
      [-120, -120], [0, -140], [120, -120], [150, -40], [100, 0], [140, 60],
      [100, 130], [0, 110], [-40, 140], [-120, 120], [-150, 40], [-100, -10],
      [-150, -60]
    ],
    theme: { sky: 0xf6a45c, ground: 0xd9a066, hill: 0xa8673a, tree: 0x5a7d3a, sun: 0xffd9a0, hemiGround: 0x8a5a30 }
  },
  {
    name: 'Gava Grand Circuit',
    laps: 3,
    samples: 480,
    scale: 0.413,
    controls: [
      [0, -220], [100, -218], [200, -210], [270, -158], [310, -75], [315, 25],
      [305, 110], [335, 175], [310, 255], [305, 335], [275, 415], [205, 460],
      [120, 470], [20, 470], [-80, 460], [-165, 430], [-245, 370], [-295, 285],
      [-315, 178], [-308, 70], [-292, -32], [-325, -118], [-298, -202], [-262, -278],
      [-208, -338], [-160, -358], [-128, -362], [-86, -360], [-44, -356], [-20, -330],
      [-10, -288], [0, -250]
    ],
    theme: { sky: 0x7fc8f7, ground: 0x62b45a, hill: 0x3c7a3c, tree: 0x27762f, sun: 0xfff6e0, hemiGround: 0x3c7a3c }
  },
  {
    name: 'Circuit de Catalunya',
    laps: 3,
    samples: 800,
    scale: 0.313,
    // Trazado real del Circuit de Barcelona-Catalunya (Montmeló), F1:
    // geometría OSM (way 1427313504) proyectada a metros, centrada y con la
    // recta de meta como primer tramo; escala arcade 0.313 (~1250 m)
    controls: [
      [120, 283], [91, 331], [61, 380], [31, 428], [1, 477], [-29, 526], [-58, 574], [-88, 623],
      [-118, 671], [-148, 720], [-189, 725], [-239, 697], [-291, 675], [-344, 653], [-397, 631],
      [-449, 610], [-497, 579], [-511, 531], [-545, 485], [-566, 432], [-571, 376], [-565, 319],
      [-549, 265], [-523, 214], [-492, 166], [-462, 118], [-431, 69], [-400, 22], [-369, -26],
      [-344, -65], [-315, -114], [-297, -168], [-284, -224], [-271, -279], [-253, -333], [-222, -380],
      [-172, -405], [-130, -440], [-82, -472], [-46, -515], [-22, -548], [12, -593], [54, -632],
      [99, -667], [144, -702], [191, -734], [246, -733], [298, -709], [350, -685], [401, -659],
      [450, -631], [489, -599], [533, -599], [565, -553], [564, -498], [538, -447], [514, -396],
      [487, -345], [461, -295], [433, -245], [406, -195], [378, -145], [348, -97], [319, -48],
      [279, -8], [270, 42], [238, 89], [206, 136], [181, 186], [150, 234]
    ],
    // Tema mediterráneo soleado (Montmeló): cielo claro, campo seco dorado
    theme: { sky: 0x8fc7ec, ground: 0xb0aa66, hill: 0x8f9550, tree: 0x5f7d38, sun: 0xfff3d0, hemiGround: 0x8f8a52 }
  }
];
