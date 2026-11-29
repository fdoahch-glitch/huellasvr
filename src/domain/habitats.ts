import type { WorldId } from "./worlds";

/**
 * Diseño estructural de cada hábitat (traído de la versión original three.js).
 * Cada especie tiene su propio relieve, agua, suelo, cielo, luz, montañas, vegetación y manada,
 * basados en la geología del lugar del hallazgo.
 * Coordenadas en metros; el jugador parte en (0, 0) mirando hacia -Z, donde está el agua.
 */
export type RGB = [number, number, number];

export interface River { pts: [number, number][]; w: number }
export interface Lagoon { x: number; z: number; rx: number; rz: number }
export interface Volcano { ang: number; d: number; h: number; rad: number; smoke: number; col: string }
export interface MountainRing {
  bands: [number, number, number][];          // radio interior, radio exterior, altura
  strata?: string[];                          // capas de colores (Atacama)
  forest: string; forestH: number; forestF?: number;
  rock: string; rock2?: string; haze: string; seed: number;
  open?: { ang: number; w: number; k: [number, number, number] };   // abertura (mar o lago)
  volcano?: Volcano;
}
export interface HerdMember { species: SpeciesId; n: number; sizes: number[] }
export type SpeciesId = "atacamatitan" | "arackar" | "chilesaurus" | "gonkoken" | "stegouros";
export type TimeOfDay = "dia" | "atardecer" | "noche";

export interface Habitat {
  key: SpeciesId;
  name: string;                                // nombre para niños
  welcome: string;
  tod: TimeOfDay;
  sky: { top: string; horizon: string; tint: RGB };
  fog: { color: string; density: number };
  hemi: { color: string; ground: string; intensity: number };
  sun: { color: string; intensity: number; dir: [number, number, number] };
  terrain: {
    rivers: River[]; lagoons: Lagoon[]; bars: boolean; hills: [number, number];
    seed: number;
    colors: { a: RGB; b: RGB; c: RGB; patch: [number, number]; patchW: number; mud: RGB; gravel: RGB; gravel2: RGB; forest: RGB; forest2: RGB; forestZone: [number, number]; forestK: number };
  };
  water: { edge: string; mid: string; center: string };
  mountains: MountainRing;
  vegetation: {
    leaf: string; bark: string;
    near: { araucaria: number; youngAraucaria: number; treeFern: number; fern: number; cycad: number; horsetail: number; rocks: number; pebbles: number; logs: number };
    ring: { araucaria: number; youngAraucaria: number; treeFern: number };
    ringMin: number; rock: string;
  };
  herd: { center: [number, number]; spread: number; water: { x: number; z: number; w: number; pond?: Lagoon }; members: HerdMember[] };
}

export const habitats: Record<WorldId, Habitat> = {
  // Atacamatitan · Formación Tolar: llanura roja y semiárida con un río de muchos brazos.
  tolar: {
    key: "atacamatitan", name: "Llanura roja del Atacama",
    welcome: "Hace unos 70 millones de años esto era una llanura de tierra roja cruzada por un río de muchos brazos. Las rocas rojas de la Formación Tolar guardan los huesos de Atacamatitan.",
    tod: "dia",
    sky: { top: "#3f7fc8", horizon: "#e6d6c2", tint: [1.02, 1, 0.96] },
    fog: { color: "#d8c2a4", density: 0.0038 },
    hemi: { color: "#fff0dc", ground: "#8a4e34", intensity: 1.05 },
    sun: { color: "#fff2d6", intensity: 1.2, dir: [-0.45, -1, 0.3] },
    terrain: {
      rivers: [{ pts: [[-160, -34], [-90, -30], [-40, -27], [10, -29], [60, -35], [160, -30]], w: 18 }, { pts: [[-90, -30], [-50, -41], [0, -44], [60, -35]], w: 7 }],
      lagoons: [], bars: true, hills: [48, 92], seed: 11,
      colors: { a: [150, 82, 52], b: [170, 98, 62], c: [104, 110, 58], patch: [0.7, 0.8], patchW: 0.35, mud: [120, 84, 62], gravel: [160, 140, 124], gravel2: [120, 100, 90], forest: [70, 80, 44], forest2: [88, 94, 52], forestZone: [60, 100], forestK: 0.18 }
    },
    water: { edge: "#a08a74", mid: "#857a6a", center: "#706c62" },
    mountains: { bands: [[150, 205, 26], [205, 262, 58], [258, 318, 100]], strata: ["#b5654a", "#c98a5c", "#9c5a5a", "#d9b48a", "#8e4f45", "#c47a52", "#a86a58"], forest: "#7a7040", forestH: 5, rock: "#8a6a5a", haze: "#e6d6c2", seed: 11 },
    vegetation: {
      leaf: "#5f7a3a", bark: "#6a5040",
      near: { araucaria: 2, youngAraucaria: 4, treeFern: 2, fern: 26, cycad: 10, horsetail: 10, rocks: 60, pebbles: 160, logs: 3 },
      ring: { araucaria: 20, youngAraucaria: 26, treeFern: 10 }, ringMin: 46, rock: "#b8714f"
    },
    herd: { center: [4, -4], spread: 9, water: { x: 3, z: -15.4, w: 18 }, members: [{ species: "atacamatitan", n: 22, sizes: [10, 9.8, 9.5, 9.2, 9, 8.8, 8.5, 8.2, 7.5, 7, 6.5, 6, 5.5, 4.5, 4, 3.6, 3.2, 2.8, 2.5, 2.2, 2, 1.8] }] }
  },
  // Arackar · Formación Hornitos: laguna en una cuenca de calizas claras, con volcanes.
  hornitos: {
    key: "arackar", name: "Laguna de los volcanes",
    welcome: "Una laguna de aguas claras en una cuenca rodeada de volcanes. En su fondo se formaban calizas, y la ceniza volcánica cubría el valle de vez en cuando.",
    tod: "dia",
    sky: { top: "#4a8ad0", horizon: "#ecd8bc", tint: [1, 0.97, 0.92] },
    fog: { color: "#e2c6a0", density: 0.0042 },
    hemi: { color: "#ffe6c8", ground: "#9a7a5a", intensity: 1.0 },
    sun: { color: "#ffd9a0", intensity: 1.15, dir: [0.6, -0.8, 0.4] },
    terrain: {
      rivers: [], lagoons: [{ x: 8, z: -31, rx: 20, rz: 11 }, { x: -38, z: -12, rx: 7, rz: 5 }], bars: false, hills: [48, 92], seed: 23,
      colors: { a: [196, 174, 144], b: [182, 150, 116], c: [118, 128, 70], patch: [0.62, 0.72], patchW: 0.45, mud: [214, 206, 186], gravel: [176, 168, 156], gravel2: [126, 118, 110], forest: [64, 82, 46], forest2: [80, 96, 52], forestZone: [55, 95], forestK: 0.3 }
    },
    water: { edge: "#8fd0c4", mid: "#3fa5a6", center: "#24869a" },
    mountains: { bands: [[150, 205, 22], [205, 262, 44], [258, 318, 74]], strata: ["#dccdb2", "#c6ae8c", "#e8dec8", "#8c7d6c", "#bfa07c", "#5e5650", "#d2c0a0"], forest: "#6c8048", forestH: 10, rock: "#7a7068", haze: "#ecd4b2", seed: 23,
      volcano: { ang: -1.95, d: 245, h: 125, rad: 120, smoke: 0.35, col: "#4c4440" } },
    vegetation: {
      leaf: "#65813f", bark: "#6a5444",
      near: { araucaria: 4, youngAraucaria: 8, treeFern: 4, fern: 40, cycad: 14, horsetail: 24, rocks: 34, pebbles: 120, logs: 3 },
      ring: { araucaria: 40, youngAraucaria: 60, treeFern: 30 }, ringMin: 46, rock: "#6a625c"
    },
    herd: { center: [4, -4], spread: 9, water: { x: 8, z: -31, w: 0, pond: { x: 8, z: -31, rx: 20, rz: 11 } }, members: [{ species: "arackar", n: 24, sizes: [8, 7.8, 7.5, 7.2, 7, 6.8, 6.5, 6.2, 5.5, 5.2, 5, 4.5, 4, 3.2, 2.8, 2.5, 2.3, 2.1, 1.9, 1.7, 1.5, 1.3, 1.2] }] }
  },
  // Chilesaurus · Formación Toqui: delta volcánico del Jurásico que desemboca en un lago.
  toqui: {
    key: "chilesaurus", name: "Delta de los volcanes grises",
    welcome: "Hace 147 millones de años, en el Jurásico, aquí los ríos formaban un delta y los volcanes cercanos cubrían todo de ceniza gris. Todavía no existían las flores: solo helechos, colas de caballo y coníferas.",
    tod: "dia",
    sky: { top: "#6f8798", horizon: "#b9bec0", tint: [0.86, 0.88, 0.9] },
    fog: { color: "#9da2a2", density: 0.006 },
    hemi: { color: "#d6d8d4", ground: "#55584e", intensity: 0.9 },
    sun: { color: "#f4ead6", intensity: 0.75, dir: [-0.5, -0.9, 0.4] },
    terrain: {
      rivers: [{ pts: [[-110, 160], [-70, 70], [-38, 18], [-22, -12], [-16, -40]], w: 7 }, { pts: [[70, 160], [45, 70], [24, 18], [14, -12], [10, -40]], w: 6 }, { pts: [[-38, 18], [-31, 2], [-22, -12]], w: 3.5 }],
      lagoons: [{ x: 0, z: -125, rx: 210, rz: 92 }], bars: true, hills: [48, 92], seed: 41,
      colors: { a: [116, 114, 108], b: [100, 101, 96], c: [88, 96, 74], patch: [0.58, 0.7], patchW: 0.55, mud: [72, 72, 68], gravel: [132, 130, 124], gravel2: [96, 94, 90], forest: [62, 70, 56], forest2: [72, 80, 62], forestZone: [50, 92], forestK: 0.6 }
    },
    water: { edge: "#6f828a", mid: "#4a6672", center: "#38535f" },
    mountains: { bands: [[150, 205, 22], [205, 262, 52], [258, 318, 96]], forest: "#3d5a33", forestH: 999, forestF: 0.5, rock: "#4e4f52", rock2: "#3e4044", haze: "#b4babc", seed: 41,
      open: { ang: -Math.PI / 2, w: 0.5, k: [1, 0.85, 0.45] }, volcano: { ang: -0.7, d: 250, h: 150, rad: 110, smoke: 1, col: "#3a3634" } },
    vegetation: {
      leaf: "#3f6a36", bark: "#4f4438",
      near: { araucaria: 6, youngAraucaria: 10, treeFern: 14, fern: 120, cycad: 18, horsetail: 60, rocks: 26, pebbles: 200, logs: 6 },
      ring: { araucaria: 70, youngAraucaria: 140, treeFern: 120 }, ringMin: 40, rock: "#5d5c5a"
    },
    herd: { center: [3, -8], spread: 10, water: { x: 3, z: -31.9, w: 22 }, members: [{ species: "chilesaurus", n: 28, sizes: [3, 2.9, 2.8, 2.7, 2.6, 2.5, 2.4, 2.2, 2.1, 2, 1.9, 1.8, 1.6, 1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.9, 0.8, 0.7] }] }
  },
  // Gonkoken · Formación Dorotea (costa): estuario donde un río se junta con el mar.
  "dorotea-superior": {
    key: "gonkoken", name: "Costa del estuario",
    welcome: "Llegaste a la costa: aquí un río se junta con el mar y la marea sube y baja. Las manadas de Gonkoken caminaban por estas orillas, cerca de los primeros bosques de Nothofagus.",
    tod: "dia",
    sky: { top: "#7d9cb8", horizon: "#c9d3d4", tint: [0.9, 0.95, 1] },
    fog: { color: "#b7c4c6", density: 0.0052 },
    hemi: { color: "#e4ecec", ground: "#5f6a52", intensity: 0.95 },
    sun: { color: "#f2f4ff", intensity: 0.85, dir: [-0.3, -0.9, 0.5] },
    terrain: {
      rivers: [{ pts: [[-160, 46], [-95, 24], [-48, 6], [-24, -14], [-14, -40]], w: 9 }],
      lagoons: [{ x: 0, z: -330, rx: 900, rz: 300 }], bars: false, hills: [48, 92], seed: 37,
      colors: { a: [110, 104, 84], b: [96, 96, 76], c: [80, 98, 54], patch: [0.6, 0.72], patchW: 0.5, mud: [98, 90, 74], gravel: [176, 164, 134], gravel2: [150, 140, 116], forest: [46, 66, 42], forest2: [60, 82, 48], forestZone: [48, 90], forestK: 0.65 }
    },
    water: { edge: "#86a39c", mid: "#5e837f", center: "#4a6f70" },
    mountains: { bands: [[150, 205, 16], [205, 262, 30], [258, 318, 48]], forest: "#45603a", forestH: 999, forestF: 0.8, rock: "#7a7a70", rock2: "#646a66", haze: "#c9d3d4", seed: 37,
      open: { ang: -Math.PI / 2, w: 1.0, k: [1, 1, 1] } },
    vegetation: {
      leaf: "#4a7040", bark: "#5a4a3e",
      near: { araucaria: 4, youngAraucaria: 6, treeFern: 6, fern: 50, cycad: 6, horsetail: 30, rocks: 10, pebbles: 160, logs: 9 },
      ring: { araucaria: 55, youngAraucaria: 100, treeFern: 70 }, ringMin: 42, rock: "#bdb6a6"
    },
    herd: { center: [4, -8], spread: 10, water: { x: 3, z: -28.4, w: 22 }, members: [{ species: "gonkoken", n: 22, sizes: [4, 3.8, 3.6, 3.4, 3.2, 3, 2.8, 2.6, 2.3, 2, 1.8, 1.5, 1.3] }] }
  },
  // Stegouros · Formación Dorotea (interior): claro en un bosque húmedo con un arroyo.
  "dorotea-inferior": {
    key: "stegouros", name: "Claro del bosque húmedo",
    welcome: "Estás en un claro de un bosque húmedo con araucarias, mañíos y los primeros Nothofagus. El pequeño Stegouros se esconde entre los helechos: mira su cola con forma de macana.",
    tod: "dia",
    sky: { top: "#5f8fb0", horizon: "#bccab8", tint: [0.93, 1, 0.95] },
    fog: { color: "#a9b8a0", density: 0.0085 },
    hemi: { color: "#e6f0d6", ground: "#4a5a34", intensity: 0.95 },
    sun: { color: "#fff4d8", intensity: 0.85, dir: [-0.35, -1, 0.25] },
    terrain: {
      rivers: [{ pts: [[-160, -6], [-70, -14], [-24, -9], [8, -17], [40, -12], [160, -22]], w: 5 }],
      lagoons: [], bars: false, hills: [40, 80], seed: 53,
      colors: { a: [70, 62, 42], b: [86, 74, 48], c: [62, 86, 42], patch: [0.5, 0.64], patchW: 0.6, mud: [68, 58, 42], gravel: [122, 114, 98], gravel2: [96, 88, 76], forest: [40, 58, 34], forest2: [52, 72, 40], forestZone: [36, 70], forestK: 1.0 }
    },
    water: { edge: "#7c7a58", mid: "#5a6a50", center: "#485c48" },
    mountains: { bands: [[150, 205, 28], [205, 262, 40], [258, 318, 58]], forest: "#3f5a34", forestH: 999, forestF: 0.92, rock: "#6a6c60", rock2: "#5a5e56", haze: "#bccab8", seed: 53 },
    vegetation: {
      leaf: "#3d6a34", bark: "#4e4036",
      near: { araucaria: 14, youngAraucaria: 22, treeFern: 24, fern: 140, cycad: 20, horsetail: 50, rocks: 14, pebbles: 50, logs: 10 },
      ring: { araucaria: 200, youngAraucaria: 300, treeFern: 240 }, ringMin: 30, rock: "#a8a294"
    },
    herd: { center: [3, 4], spread: 9, water: { x: 3, z: -11.9, w: 14 }, members: [{ species: "stegouros", n: 18, sizes: [2, 1.9, 1.8, 1.7, 1.6, 1.5, 1.4, 1.2, 1, 0.9, 0.8] }] }
  }
};

export function getHabitat(id: WorldId): Habitat {
  return habitats[id];
}
