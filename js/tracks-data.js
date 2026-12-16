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
    laps: 2,
    samples: 720,
    scale: 0.645,
    controls: [
      [83, -443], [123, -449], [163, -449], [209, -439], [249, -415], [279, -381], [297, -337],
      [305, -291], [303, -237], [297, -193], [295, -145], [301, -99], [305, -51],
      [313, 9], [301, 85], [259, 155], [189, 199], [107, 209], [41, 185],
      [5, 149], [-19, 107], [-41, 75],
      [-83, 57], [-123, 43],
      [-161, 21], [-199, -21], [-221, -71],
      [-221, -115], [-199, -169], [-159, -199],
      [-109, -219], [-61, -225], [-59, -255],
      [-61, -289], [-59, -317], [-45, -341], [-29, -361], [-9, -373], [11, -385],
      [27, -399], [45, -415], [59, -427], [69, -433]
    ],
    theme: { sky: 0xa8c6dd, ground: 0x9fae62, hill: 0x77804a, tree: 0x4f7a35, sun: 0xffe9c4, hemiGround: 0x77804a }
  }
];
