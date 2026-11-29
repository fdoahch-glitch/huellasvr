import type { Habitat, RGB } from "../../domain/habitats";

/**
 * Relieve propio de cada hábitat, generado igual que en la versión original:
 * cauces hundidos con orillas y barras de grava, lagunas, cerros alrededor y colores del suelo
 * según la cercanía al agua y al bosque. Todo es determinista (misma semilla → mismo mundo).
 */
export const TERRAIN_SIZE = 300;
export const TERRAIN_SEGMENTS = 200;
export const WATER_LEVEL = 0.045;

export interface HabitatTerrain {
  heightAt: (x: number, z: number) => number;
  waterDistance: (x: number, z: number) => number;   // metros hasta la orilla (0 dentro del agua)
  inWater: (x: number, z: number) => boolean;
  heights: Float32Array;
  colors: Float32Array;                              // RGB por vértice (0..1)
  segments: number; size: number;
  denseRivers: { pts: [number, number][]; w: number }[];
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function hash(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (hash(xi, yi, seed) * (1 - u) + hash(xi + 1, yi, seed) * u) * (1 - v) + (hash(xi, yi + 1, seed) * (1 - u) + hash(xi + 1, yi + 1, seed) * u) * v;
}
/** Ruido suave con longitud de onda aproximada en metros. */
function fbm(x: number, z: number, wavelength: number, seed: number): number {
  let t = 0, a = 1, s = 0, f = 1 / wavelength;
  for (let o = 0; o < 4; o++) { t += a * valueNoise(x * f, z * f, seed + o * 13); s += a; a *= 0.5; f *= 2; }
  return t / s;
}

/** Curva Catmull-Rom por los puntos de control (igual que la versión original). */
export function densify(pts: [number, number][], k = 14): [number, number][] {
  const P = [pts[0], ...pts, pts[pts.length - 1]], out: [number, number][] = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    for (let s = 0; s < k; s++) {
      const t = s / k, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)) as [number, number]);
    }
  }
  out.push(P[P.length - 2]);
  return out;
}

function segDist(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const abx = b[0] - a[0], abz = b[1] - a[1], l2 = abx * abx + abz * abz + 1e-9;
  const t = Math.min(1, Math.max(0, ((px - a[0]) * abx + (pz - a[1]) * abz) / l2));
  return Math.hypot(px - (a[0] + t * abx), pz - (a[1] + t * abz));
}

export function buildHabitatTerrain(h: Habitat): HabitatTerrain {
  const T = h.terrain, seed = T.seed, N = TERRAIN_SEGMENTS, S = TERRAIN_SIZE, cell = S / N;
  const denseRivers = T.rivers.map((r) => ({ pts: densify(r.pts), w: r.w }));

  /** rel: distancia relativa al agua (≈0.5 orilla), dmin: metros hasta el agua. */
  const fields = (x: number, z: number) => {
    let rel = 1e9, dmin = 1e9;
    for (const r of denseRivers) {
      let best = 1e9;
      for (let i = 0; i < r.pts.length - 1; i++) best = Math.min(best, segDist(x, z, r.pts[i], r.pts[i + 1]));
      rel = Math.min(rel, best / r.w); dmin = Math.min(dmin, best);
    }
    for (const l of T.lagoons) {
      const dn = Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz), sd = (dn - 1) * Math.min(l.rx, l.rz);
      rel = Math.min(rel, Math.max(0, 0.6 + sd / 8)); dmin = Math.min(dmin, Math.max(0, sd) + 4);
    }
    return { rel, dmin };
  };

  const heights = new Float32Array((N + 1) * (N + 1));
  const rels = new Float32Array((N + 1) * (N + 1));
  const dmins = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -S / 2 + i * cell, z = -S / 2 + j * cell, k = j * (N + 1) + i;
    const { rel, dmin } = fields(x, z);
    const n1 = fbm(x, z, 56, seed), n2 = fbm(x, z, 28, seed + 7), n3 = fbm(x, z, 14, seed + 19);
    const rad = Math.max(Math.abs(x), Math.abs(z));
    let land = (n2 - 0.5) * 0.55 * smooth(14, 60, dmin) + (n3 - 0.5) * 0.18 * smooth(2, 8, dmin);
    const valley = 1 - Math.exp(-Math.pow(dmin / 22, 2));
    land += smooth(T.hills[1], 138, rad) * (11 + 7 * n1) * (0.25 + 0.75 * valley) + smooth(T.hills[0], 100, rad) * (n1 - 0.5) * 5.5 * (0.3 + 0.7 * valley);
    const bank = smooth(0.3, 0.66, rel);
    let y = land * bank - 0.55 * (1 - bank) + (T.lagoons.length ? 0 : 0.26) * bank * smooth(0.5, 0.8, rel) * (1 - smooth(0.9, 1.45, rel));
    if (T.bars) y += Math.max(0, n3 - 0.58) * 5 * smooth(0.05, 0.35, rel) * (1 - smooth(0.45, 0.7, rel)) * 0.6;
    heights[k] = y; rels[k] = rel; dmins[k] = dmin;
  }
  const c0 = heights[(N / 2) * (N + 1) + N / 2];
  for (let k = 0; k < heights.length; k++) heights[k] -= c0;

  // colores del suelo
  const C = T.colors, colors = new Float32Array((N + 1) * (N + 1) * 3);
  const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -S / 2 + i * cell, z = -S / 2 + j * cell, k = j * (N + 1) + i;
    const a = fbm(x, z, 47, seed + 50), b = fbm(x, z, 16, seed + 60), c = fbm(x, z, 6, seed + 70), f = fbm(x, z, 2.5, seed + 80);
    let col = mix(C.a, C.b, b);
    col = mix(col, C.c, smooth(C.patch[0], C.patch[1], a) * C.patchW);
    col = mix(col, C.mud, (1 - smooth(0.55, 1.35, rels[k])) * 0.8);
    const gravel = mix(C.gravel2, C.gravel, c);
    col = mix(col, gravel, (1 - smooth(0.2, 0.75, rels[k])) * 0.92);
    const radm = Math.hypot(x, z);
    const fz = smooth(C.forestZone[0], C.forestZone[1], radm) * C.forestK * (0.6 + 0.8 * a) * (1 - 0.7 * Math.exp(-Math.pow(dmins[k] / 18, 2)));
    col = mix(col, mix(C.forest, C.forest2, c), Math.min(1, fz));
    const shade = 0.86 + 0.28 * f;
    colors[k * 3] = Math.min(1, col[0] * shade / 255); colors[k * 3 + 1] = Math.min(1, col[1] * shade / 255); colors[k * 3 + 2] = Math.min(1, col[2] * shade / 255);
  }

  const sample = (arr: Float32Array, x: number, z: number) => {
    const fx = Math.min(N - 1e-4, Math.max(0, (x + S / 2) / cell)), fz = Math.min(N - 1e-4, Math.max(0, (z + S / 2) / cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * (N + 1) + i;
    return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + N + 1] * (1 - u) + arr[k + N + 2] * u) * v;
  };
  return {
    heightAt: (x, z) => sample(heights, x, z),
    waterDistance: (x, z) => {
      const r = sample(rels, x, z);
      if (r < 0.5) return 0;
      return Math.max(0, sample(dmins, x, z) - 0.5 * minWidthNear(x, z));
    },
    inWater: (x, z) => sample(rels, x, z) < 0.55,
    heights, colors, segments: N, size: S, denseRivers
  };

  function minWidthNear(x: number, z: number): number {
    let w = 8;
    for (const r of denseRivers) { for (let i = 0; i < r.pts.length - 1; i += 2) if (segDist(x, z, r.pts[i], r.pts[i + 1]) < r.w * 3) { w = r.w; break; } }
    return w;
  }
}
