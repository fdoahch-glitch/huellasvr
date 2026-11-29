import type { WorldId } from "./worlds";

/**
 * Recursos reales traídos de la versión original (A-Frame), por mundo:
 * modelos GLB (araucarias y helechos de Tripo, rocas, guijarros y troncos), textura del suelo con relieve,
 * corteza, follaje, frondas y cielo fotográfico. Las cantidades son las mismas del original (calidad alta).
 */
export interface GroundTexture { d: string; n: string; mean: [number, number, number]; size: number }
export interface WorldAssets {
  /** carpeta en public/textures con bark.jpg, leaf.jpg, frond.png, grass.png y sky.jpg */
  folder: WorldId;
  ground: GroundTexture;
  /** modelos GLB cerca del jugador */
  veg: { adult: number; young: number; fern: number; fern2: number; pebble: number; rocks: number; logs: number; rock: string };
  /** bosque de borde (formas propias con corteza y follaje fotográficos) */
  forest: { adult: number; young: number; treeFern: number; ringMin: number };
}

const G = (d: string, n: string, mean: [number, number, number], size: number): GroundTexture => ({ d: `textures/ground/${d}.ktx2`, n: `textures/ground/${n}.ktx2`, mean, size });   // KTX2: comprimidas para la tarjeta gráfica
const REDSAND = G("tex_sand_d", "tex_sand_n", [0.503, 0.352, 0.274], 2.4);
const CRACK = G("tex_crack_d", "tex_gsand_n", [0.395, 0.291, 0.203], 3.2);
const DIRT = G("tx_dirt_d", "tx_dirt_n", [0.416, 0.352, 0.264], 3);
const LEAVES = G("tx_leaves_d", "tx_leaves_n", [0.448, 0.343, 0.19], 2.4);

export const worldAssets: Record<WorldId, WorldAssets> = {
  tolar: { folder: "tolar", ground: REDSAND,
    veg: { adult: 3, young: 5, fern: 30, fern2: 50, pebble: 220, rocks: 70, logs: 3, rock: "#c88a6a" },
    forest: { adult: 22, young: 28, treeFern: 50, ringMin: 46 } },
  hornitos: { folder: "hornitos", ground: CRACK,
    veg: { adult: 5, young: 9, fern: 50, fern2: 80, pebble: 120, rocks: 34, logs: 3, rock: "#8a8078" },
    forest: { adult: 45, young: 70, treeFern: 110, ringMin: 46 } },
  toqui: { folder: "toqui", ground: DIRT,
    veg: { adult: 7, young: 12, fern: 110, fern2: 190, pebble: 200, rocks: 26, logs: 6, rock: "#6d6c6a" },
    forest: { adult: 90, young: 200, treeFern: 280, ringMin: 46 } },
  "dorotea-superior": { folder: "dorotea-superior", ground: DIRT,
    veg: { adult: 5, young: 7, fern: 40, fern2: 60, pebble: 160, rocks: 10, logs: 9, rock: "#bdb6a6" },
    forest: { adult: 60, young: 110, treeFern: 140, ringMin: 46 } },
  "dorotea-inferior": { folder: "dorotea-inferior", ground: LEAVES,
    veg: { adult: 16, young: 26, fern: 100, fern2: 170, pebble: 50, rocks: 14, logs: 10, rock: "#a8a294" },
    forest: { adult: 200, young: 320, treeFern: 300, ringMin: 30 } }
};

/** Cada modelo, como en el original: tamaño (m), hundido, aplastado, distancia al agua y radios. */
export interface AssetSpec { file: string; n: number; size: [number, number]; sink?: number; squash?: number; tilt?: number; tint?: string; bright?: number; water?: number; band?: [number, number]; rMin?: number; rMax: number; clump?: number; keepHerd?: number; sway?: number }

export function assetList(a: WorldAssets): AssetSpec[] {
  const v = a.veg;
  return [
    { file: "models/veg/araucaria_adulta.glb", n: v.adult, size: [15, 23], sink: 0.02, water: 5, keepHerd: 12, rMin: 20, rMax: 50 },
    { file: "models/veg/araucaria_joven.glb", n: v.young, size: [3.5, 8], sink: 0.07, water: 3, keepHerd: 8, rMin: 9, rMax: 44 },
    { file: "models/veg/fern_tripo.glb", n: v.fern, clump: 0.65, size: [0.9, 1.8], sink: 0.05, water: 1.2, rMin: 2.5, rMax: 30, sway: 0.05 },
    { file: "models/veg/fern_small.glb", n: v.fern2, clump: 0.6, size: [0.7, 1.5], bright: 1.15, water: 1.2, rMin: 2.5, rMax: 32, sway: 0.05 },
    { file: "models/veg/pebble.glb", n: v.pebble, size: [0.12, 0.45], sink: 0.2, squash: 1.5, tint: v.rock, bright: 1.6, band: [0, 6], rMax: 34 },
    { file: "models/env/rock_07.glb", n: v.rocks, size: [0.6, 1.8], sink: 0.15, squash: 1.4, tilt: 0.25, tint: v.rock, bright: 1.6, rMin: 6, rMax: 44 },
    { file: "models/env/dead_tree_trunk_02.glb", n: v.logs, size: [3.5, 6], sink: 0.1, water: 3, keepHerd: 6, rMin: 8, rMax: 40 },
    // cerca del jugador (detalle del suelo)
    { file: "models/env/rock_09.glb", n: 220, size: [0.12, 0.4], sink: 0.2, squash: 1.5, tint: v.rock, bright: 1.9, rMax: 16 },
    { file: "models/env/fern_02.glb", n: 110, size: [0.7, 1.3], bright: 1.2, water: 1, rMax: 18, sway: 0.05 },
    { file: "models/env/rock_07.glb", n: 40, size: [0.35, 0.8], sink: 0.15, squash: 1.4, tint: v.rock, bright: 1.8, rMax: 22 }
  ];
}
