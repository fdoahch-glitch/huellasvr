import generated from "../data/worlds.generated.json";

export type QualityName = "alta" | "media" | "baja";

export interface Quality {
  name: QualityName;
  /** Factor de cantidad de objetos: alta 1, media 0.6, baja 0.3 */
  k: number;
}

export interface TextureDef { d: string; n?: string; mean: [number, number, number]; size: number }

export interface AssetDef {
  file: string;
  n: number;
  size: [number, number];
  sink?: number;
  squash?: number;
  tilt?: number;
  bright?: number;
  tint?: string;
  keep?: number;
  rMin?: number;
  rMax?: number;
  free?: boolean;
  clump?: number;
  water?: number;
  band?: [number, number];
}

export interface DinoBase {
  id: string;
  name: string;
  file: string;
  length: number;
  angle: number;
  dist: number;
  roam: number;
  flip: boolean;
  text: string;
}

export interface DinoInstance extends DinoBase {
  x: number;
  z: number;
  herd?: boolean;
  idx?: number;
  young?: boolean;
}

/** Configuración de un mundo (datos extraídos del main.js original; los campos varían según el mundo). */
export interface WorldConfig {
  title: string;
  sub: string;
  welcome: string;
  tod?: string;
  hub?: boolean;
  walk?: number;
  sky?: string;
  sky3d?: boolean;
  skyTint?: [number, number, number];
  panorama?: string;
  panoRot?: number;
  panoShift?: number;
  fog: { color: string; density: number };
  hemi: { color: string; ground: string; intensity: number };
  sun: { color: string; intensity: number; pos: string };
  dinos: string[];
  place?: Record<string, { x: number; z: number; roam: number }>;
  rivers?: { pts: [number, number][]; w: number }[];
  lagoons?: { x: number; z: number; rx: number; rz: number; rot: number; y?: number }[];
  bars?: { x: number; z: number; rx: number; rz: number; rot: number }[];
  barColor?: string;
  waterPal?: { edge: string; mid: string; center: string; sA: string; sB: string };
  waterW?: number;
  noBank?: boolean;
  forest?: string;
  forestTex?: string;
  forestN?: Record<string, number>;
  shrubColor?: [number, number, number];
  ringMin?: number;
  assets: AssetDef[];
  terrain?: {
    height: string;
    color: string;
    width: number;
    meta: [number, number, number, number, number, number];
    center?: boolean;
    photo?: boolean;
    soft?: boolean;
    tint?: string;
    bright?: number;
    fade?: [number, number];
    photoLum?: number;
    photoSat?: number;
    photoBright?: number;
    photoTint?: [number, number, number];
    detail?: { sand: TextureDef; gravel: TextureDef; crack: TextureDef };
    sides?: Record<string, string>;
  };
  herd?: {
    center: { x: number; z: number };
    spread: number;
    water?: Record<string, number | boolean>;
    members?: { n?: number; id: string; sizes: number[] }[];
    id?: string;
    sizes?: number[];
  };
  [extra: string]: unknown;
}

interface Generated {
  ALL_DINOS: DinoBase[];
  PUB: Record<string, WorldConfig>;
  QK: number;
}

const data = generated as unknown as Generated;

export const allDinos: DinoBase[] = data.ALL_DINOS;
export const publishedWorlds: Record<string, WorldConfig> = data.PUB;

/** Ids de URL de los mundos (?mundo=...). */
export const worldKeys = ["atacamatitan", "arackar", "patagonia", "stegouros", "aysen"] as const;
export type WorldKey = (typeof worldKeys)[number] | "portada";

export function detectQuality(search = location.search): Quality {
  let q: string | null = new URLSearchParams(search).get("q");
  try { q = q || localStorage.getItem("huellasQ"); } catch { /* sin almacenamiento */ }
  if (!q) {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const movil = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);   // celular: media por defecto (alta se puede elegir)
    q = movil || (navigator.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 3 ? "media" : "alta";
  }
  const name: QualityName = q === "media" || q === "baja" ? q : "alta";
  return { name, k: { alta: 1, media: 0.6, baja: 0.3 }[name] };
}

export function realMode(search = location.search): boolean {
  const q = new URLSearchParams(search).get("real");
  try {
    if (q === "1" || q === "0") localStorage.setItem("huellasReal", q);
    return localStorage.getItem("huellasReal") === "1";
  } catch { return q === "1"; }
}

/** Altura de los ojos de quien juega, en metros (la cámara cuelga a esta altura sobre el suelo). Igual en ambos modos de tamaño. */
export const EYE_HEIGHT = 1.4;

/** Largo real aproximado del adulto de cada especie (m): lo que usa el modo «Tamaño real». */
export const REAL_LENGTH: Record<string, number> = { atacamatitan: 9, arackar: 7, chilesaurus: 3, gonkoken: 3.8, stegouros: 1.9 };

/**
 * Escala comprimida del modo normal: los dinosaurios chicos se agrandan sobre su tamaño real para no verse como un conejo
 * junto a quien juega, y los gigantes se dejan como están. El orden real se conserva siempre
 * (Stegouros < Chilesaurus < Gonkoken < Arackar < Atacamatitán).
 */
export const GAME_SCALE: Record<string, number> = { atacamatitan: 1, arackar: 1, gonkoken: 1.3, chilesaurus: 1.4, stegouros: 1.6 };

/** Largo del adulto en el juego (m) según el modo; sale del mayor tamaño de la manada del mundo. */
export function adultLength(id: string, real: boolean): number {
  const base = allDinos.find((d) => d.id === id);
  const fromHerd = Math.max(0, ...Object.values(publishedWorlds).flatMap((w) => (w.herd?.members ?? []).filter((m) => m.id === id).map((m) => Math.max(...m.sizes))));
  const normal = (fromHerd || base?.length || 0) * (GAME_SCALE[id] ?? 1);
  return +(real ? REAL_LENGTH[id] ?? normal : normal).toFixed(2);
}

/** Expande `world.herd` a la lista de dinosaurios del mundo (misma lógica que el main.js original). */
export function buildDinoList(world: WorldConfig, quality: Quality, real: boolean): DinoInstance[] {
  const out: DinoInstance[] = [];
  const H = world.herd;
  if (!H || !H.members) return out;
  let n = 0;
  for (const m of H.members) {
    const base = allDinos.find((d) => d.id === m.id);
    if (!base) continue;
    let maxL = Math.max(...m.sizes);
    let sizesM = m.sizes.map((v) => +(v * (GAME_SCALE[m.id] ?? 1)).toFixed(2));
    maxL = Math.max(...sizesM);
    let want = m.n ? Math.max(6, Math.round(m.n * 0.55 * Math.max(0.65, quality.k))) : m.sizes.length;
    if (real) {
      const target = REAL_LENGTH[m.id] || maxL;
      const k = target / Math.max(...m.sizes);
      const L = m.sizes.length;
      sizesM = [0, 0.15, 0.4, 0.62].map((f) => +(m.sizes[Math.min(L - 1, Math.floor(f * (L - 1)))] * k).toFixed(2));
      maxL = Math.max(...sizesM);
      want = 4;
    }
    const sizes: number[] = [];
    for (let i = 0; i < want; i++) {
      sizes.push(i < sizesM.length ? sizesM[i] : +(sizesM[i % sizesM.length] * (0.82 + ((i * 37) % 17) / 70)).toFixed(2));
    }
    for (const L of sizes) {
      const a = n * 2.4 + 0.7;
      const r = 6 + (n % 6) * 2.0;
      let x = H.center.x + Math.cos(a) * r;
      let z = H.center.z + Math.sin(a) * r;
      const dd = Math.hypot(x, z);
      const need = L * 0.7 + 4;
      if (dd < need) { const k = need / Math.max(dd, 0.1); x *= k; z *= k; }
      out.push({
        ...base,
        file: n < 5 ? base.file : base.file.replace("models/", "models/lo_"),
        length: L, roam: 4, herd: true, idx: n, young: L < maxL * 0.5, x, z
      });
      n++;
    }
  }
  return out;
}
