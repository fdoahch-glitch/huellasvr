import {
  Color3,
  CreateCylinderVertexData,
  Geometry,
  Material,
  MaterialPluginBase,
  Mesh,
  StandardMaterial,
  VertexData,
  type Scene,
  type UniformBuffer
} from "@babylonjs/core";
import type { GameContext } from "../context";
import { hyp } from "../world/hyp";

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type EulerOrder = "XYZ" | "YXZ";

/**
 * Escribe en `out[o..o+15]` la matriz compose(pos, euler(rx,ry,rz,order), scale) de three.js.
 * El arreglo columna-mayor de three coincide con el formato de matrices de Babylon (traslación en 12..14).
 */
export function composeMatrix(
  out: Float32Array | number[], o: number,
  x: number, y: number, z: number,
  rx: number, ry: number, rz: number, order: EulerOrder,
  sx: number, sy: number, sz: number
): void {
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  let m0: number, m4: number, m8: number, m1: number, m5: number, m9: number, m2: number, m6: number, m10: number;
  if (order === "XYZ") {
    const ae = a * e, af = a * f, be = b * e, bf = b * f;
    m0 = c * e; m4 = -c * f; m8 = d;
    m1 = af + be * d; m5 = ae - bf * d; m9 = -b * c;
    m2 = bf - ae * d; m6 = be + af * d; m10 = a * c;
  } else {
    const ce = c * e, cf = c * f, de = d * e, df = d * f;
    m0 = ce + df * b; m4 = de * b - cf; m8 = a * d;
    m1 = a * f; m5 = a * e; m9 = -b;
    m2 = cf * b - de; m6 = df + ce * b; m10 = a * c;
  }
  out[o] = m0 * sx; out[o + 1] = m1 * sx; out[o + 2] = m2 * sx; out[o + 3] = 0;
  out[o + 4] = m4 * sy; out[o + 5] = m5 * sy; out[o + 6] = m6 * sy; out[o + 7] = 0;
  out[o + 8] = m8 * sz; out[o + 9] = m9 * sz; out[o + 10] = m10 * sz; out[o + 11] = 0;
  out[o + 12] = x; out[o + 13] = y; out[o + 14] = z; out[o + 15] = 1;
}

/* ---------------- Color ---------------- */

export function hexToRgb(hex: string): [number, number, number] {
  const c = Color3.FromHexString(hex.length === 4 ? "#" + [...hex.slice(1)].map((h) => h + h).join("") : hex);
  return [c.r, c.g, c.b];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (min + max) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l <= 0.5 ? d / (max + min) : d / (2 - max - min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const f = (p: number, q: number, t: number): number => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * 6 * (2 / 3 - t);
    return p;
  };
  if (s === 0) return [l, l, l];
  const q = l <= 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [f(p, q, h + 1 / 3), f(p, q, h), f(p, q, h - 1 / 3)];
}

/** Equivalente a THREE.Color.offsetHSL sobre un color base. */
export function offsetHSL(rgb: [number, number, number], dh: number, ds: number, dl: number): [number, number, number] {
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  return hslToRgb(((h + dh) % 1 + 1) % 1, Math.min(1, Math.max(0, s + ds)), Math.min(1, Math.max(0, l + dl)));
}

export const toGamma = (v: number): number => Math.pow(Math.max(0, v), 1 / 2.2);
export const toLinear = (v: number): number => Math.pow(Math.max(0, v), 2.2);

/* ---------------- Geometría (VertexData) ---------------- */

export function translateVD(vd: VertexData, x: number, y: number, z: number): VertexData {
  const p = vd.positions as number[] | Float32Array;
  for (let i = 0; i < p.length; i += 3) { p[i] += x; p[i + 1] += y; p[i + 2] += z; }
  return vd;
}

export function scaleVD(vd: VertexData, x: number, y: number, z: number): VertexData {
  const p = vd.positions as number[] | Float32Array;
  for (let i = 0; i < p.length; i += 3) { p[i] *= x; p[i + 1] *= y; p[i + 2] *= z; }
  return vd;
}

export function cylinderVD(rTop: number, rBottom: number, height: number, tess: number, sub = 1, caps = true): VertexData {
  return CreateCylinderVertexData({
    height, diameterTop: rTop * 2, diameterBottom: rBottom * 2, tessellation: tess, subdivisions: sub,
    cap: caps ? Mesh.CAP_ALL : Mesh.NO_CAP
  });
}

export function icoVD(radius: number, detail: number): VertexData {
  return VertexData.CreateIcoSphere({ radius, subdivisions: detail + 1, flat: true });
}

/** Desindexa y recalcula normales por cara (flatShading); el sentido se toma de las normales originales. */
export function flatShade(vd: VertexData): VertexData {
  const P = vd.positions as ArrayLike<number>, I = vd.indices as ArrayLike<number>;
  const U = vd.uvs as ArrayLike<number> | null | undefined, S = vd.normals as ArrayLike<number> | null | undefined;
  const n = I.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = U ? new Float32Array(n * 2) : null, idx = new Uint32Array(n);
  for (let t = 0; t < n; t += 3) {
    for (let k = 0; k < 3; k++) {
      const s = I[t + k];
      pos[(t + k) * 3] = P[s * 3]; pos[(t + k) * 3 + 1] = P[s * 3 + 1]; pos[(t + k) * 3 + 2] = P[s * 3 + 2];
      if (uv && U) { uv[(t + k) * 2] = U[s * 2]; uv[(t + k) * 2 + 1] = U[s * 2 + 1]; }
      idx[t + k] = t + k;
    }
    const ax = pos[(t + 1) * 3] - pos[t * 3], ay = pos[(t + 1) * 3 + 1] - pos[t * 3 + 1], az = pos[(t + 1) * 3 + 2] - pos[t * 3 + 2];
    const bx = pos[(t + 2) * 3] - pos[t * 3], by = pos[(t + 2) * 3 + 1] - pos[t * 3 + 1], bz = pos[(t + 2) * 3 + 2] - pos[t * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (S) {
      const s0 = I[t], s1 = I[t + 1], s2 = I[t + 2];
      const dot = nx * (S[s0 * 3] + S[s1 * 3] + S[s2 * 3]) + ny * (S[s0 * 3 + 1] + S[s1 * 3 + 1] + S[s2 * 3 + 1]) + nz * (S[s0 * 3 + 2] + S[s1 * 3 + 2] + S[s2 * 3 + 2]);
      if (dot < 0) { nx = -nx; ny = -ny; nz = -nz; }
    }
    for (let k = 0; k < 3; k++) { nor[(t + k) * 3] = nx; nor[(t + k) * 3 + 1] = ny; nor[(t + k) * 3 + 2] = nz; }
  }
  const o = new VertexData();
  o.positions = pos; o.normals = nor; o.indices = idx;
  if (uv) o.uvs = uv;
  return o;
}

/** Une geometrías (posición + uv) y recalcula normales suaves (THREE merge + computeVertexNormals). */
export function mergeVD(list: VertexData[]): VertexData {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  let off = 0;
  for (const g of list) {
    const p = g.positions as ArrayLike<number>, u = g.uvs as ArrayLike<number> | null | undefined, ix = g.indices as ArrayLike<number>;
    for (let i = 0; i < p.length; i++) P.push(p[i]);
    const cnt = p.length / 3;
    for (let i = 0; i < cnt; i++) U.push(u ? u[i * 2] : 0, u ? u[i * 2 + 1] : 0);
    for (let i = 0; i < ix.length; i++) I.push(ix[i] + off);
    off += cnt;
  }
  const N: number[] = [];
  VertexData.ComputeNormals(P, I, N);
  const o = new VertexData();
  o.positions = P; o.normals = N; o.uvs = U; o.indices = I;
  return o;
}

/** Plano en XY con segmentos (como PlaneGeometry de three). */
export function planeVD(w: number, h: number, sw: number, sh: number): VertexData {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  for (let iy = 0; iy <= sh; iy++) {
    for (let ix = 0; ix <= sw; ix++) {
      P.push((ix / sw - 0.5) * w, (0.5 - iy / sh) * h, 0);
      U.push(ix / sw, 1 - iy / sh);
    }
  }
  for (let iy = 0; iy < sh; iy++) {
    for (let ix = 0; ix < sw; ix++) {
      const a = ix + (sw + 1) * iy, b = ix + (sw + 1) * (iy + 1), c = ix + 1 + (sw + 1) * (iy + 1), d = ix + 1 + (sw + 1) * iy;
      I.push(a, b, d, b, c, d);
    }
  }
  const o = new VertexData();
  o.positions = P; o.uvs = U; o.indices = I;
  return o;
}

export function rotateYVD(vd: VertexData, a: number): VertexData {
  const p = vd.positions as number[] | Float32Array, c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < p.length; i += 3) { const x = p[i], z = p[i + 2]; p[i] = c * x + s * z; p[i + 2] = -s * x + c * z; }
  return vd;
}

export function rotateXVD(vd: VertexData, a: number): VertexData {
  const p = vd.positions as number[] | Float32Array, c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < p.length; i += 3) { const y = p[i + 1], z = p[i + 2]; p[i + 1] = c * y - s * z; p[i + 2] = s * y + c * z; }
  return vd;
}

/**
 * Versión simplificada (agrupación de vértices en celdas) con ~target× los triángulos;
 * null si no vale la pena (misma heurística que simplifyGeo del original).
 */
export function simplifyVD(vd: VertexData, target: number): VertexData | null {
  try {
    const P = vd.positions as ArrayLike<number> | null | undefined;
    if (!P) return null;
    const N = vd.normals as ArrayLike<number> | null | undefined, U = vd.uvs as ArrayLike<number> | null | undefined, C = vd.colors as ArrayLike<number> | null | undefined;
    const I = vd.indices as ArrayLike<number> | null | undefined, vc = P.length / 3, tc = (I ? I.length : vc) / 3;
    if (tc < 700) return null;
    let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    for (let i = 0; i < vc; i++) {
      mnx = Math.min(mnx, P[i * 3]); mxx = Math.max(mxx, P[i * 3]);
      mny = Math.min(mny, P[i * 3 + 1]); mxy = Math.max(mxy, P[i * 3 + 1]);
      mnz = Math.min(mnz, P[i * 3 + 2]); mxz = Math.max(mxz, P[i * 3 + 2]);
    }
    const dim = Math.max(mxx - mnx, mxy - mny, mxz - mnz) || 1, cs4 = C ? C.length / vc : 0;
    for (const cells of [16, 12, 9, 7, 5]) {
      const cs = dim / cells, map = new Map<string, number>(), cl = new Int32Array(vc);
      let m = 0;
      for (let i = 0; i < vc; i++) {
        const k = Math.floor((P[i * 3] - mnx) / cs) + "," + Math.floor((P[i * 3 + 1] - mny) / cs) + "," + Math.floor((P[i * 3 + 2] - mnz) / cs);
        let c = map.get(k);
        if (c === undefined) { c = m++; map.set(k, c); }
        cl[i] = c;
      }
      const idx: number[] = [], g = (i: number): number => (I ? I[i] : i);
      for (let t = 0; t < tc; t++) {
        const a = cl[g(t * 3)], b = cl[g(t * 3 + 1)], c = cl[g(t * 3 + 2)];
        if (a !== b && b !== c && a !== c) idx.push(a, b, c);
      }
      if (idx.length / 3 > tc * target && cells > 5) continue;
      if (idx.length < 30) return null;
      const pos = new Float32Array(m * 3), nor = N ? new Float32Array(m * 3) : null, uv = U ? new Float32Array(m * 2) : null, col = C ? new Float32Array(m * cs4) : null, cnt = new Float32Array(m);
      for (let i = 0; i < vc; i++) {
        const c = cl[i]; cnt[c]++;
        pos[c * 3] += P[i * 3]; pos[c * 3 + 1] += P[i * 3 + 1]; pos[c * 3 + 2] += P[i * 3 + 2];
        if (nor && N) { nor[c * 3] += N[i * 3]; nor[c * 3 + 1] += N[i * 3 + 1]; nor[c * 3 + 2] += N[i * 3 + 2]; }
        if (uv && U) { uv[c * 2] += U[i * 2]; uv[c * 2 + 1] += U[i * 2 + 1]; }
        if (col && C) for (let k = 0; k < cs4; k++) col[c * cs4 + k] += C[i * cs4 + k];
      }
      for (let c = 0; c < m; c++) {
        const q = 1 / cnt[c];
        pos[c * 3] *= q; pos[c * 3 + 1] *= q; pos[c * 3 + 2] *= q;
        if (nor) { const l = Math.hypot(nor[c * 3], nor[c * 3 + 1], nor[c * 3 + 2]) || 1; nor[c * 3] /= l; nor[c * 3 + 1] /= l; nor[c * 3 + 2] /= l; }
        if (uv) { uv[c * 2] *= q; uv[c * 2 + 1] *= q; }
        if (col) for (let k = 0; k < cs4; k++) col[c * cs4 + k] *= q;
      }
      const o = new VertexData();
      o.positions = pos;
      if (nor) o.normals = nor;
      if (uv) o.uvs = uv;
      if (col) o.colors = col;
      o.indices = m > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
      return o;
    }
  } catch { /* sin versión simple */ }
  return null;
}

/* ---------------- Viento (reemplaza onBeforeCompile) ---------------- */

export interface WindSpec {
  /** x += sin(w*fx + px*kx + pz*kxz) * ax * h ; z += cos(w*fz + pz*kz) * az * h  (h = altura local) */
  fx: number; kx: number; kxz: number; ax: number;
  fz: number; kz: number; az: number;
}

export const WIND_FERN: WindSpec = { fx: 1.6, kx: 0.8, kxz: 0.5, ax: 0.045, fz: 1.3, kz: 0.7, az: 0.03 };
export const windSway = (amp: number): WindSpec => ({ fx: 1.3, kx: 0.6, kxz: 0.4, ax: amp, fz: 1.1, kz: 0.5, az: amp * 0.7 });

class WindPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly spec: WindSpec, private readonly wind: () => number) {
    super(material, "HuellasWind", 300, { HUELLAS_WIND: false });
    this._enable(true);
  }

  getClassName(): string { return "HuellasWind"; }

  prepareDefines(defines: Record<string, unknown>): void { defines.HUELLAS_WIND = true; }

  getUniforms(): { ubo: { name: string; size: number; type: string }[]; vertex: string } {
    return {
      ubo: [{ name: "uW", size: 1, type: "float" }, { name: "uWA", size: 4, type: "vec4" }, { name: "uWB", size: 4, type: "vec4" }],
      vertex: "#ifdef HUELLAS_WIND\nuniform float uW;\nuniform vec4 uWA;\nuniform vec4 uWB;\n#endif"
    };
  }

  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_POSITION: `#if defined(HUELLAS_WIND) && defined(INSTANCES)
float hh = max(positionUpdated.y, 0.0);
positionUpdated.x += sin(uW * uWA.x + world3.x * uWA.y + world3.z * uWA.z) * uWA.w * hh;
positionUpdated.z += cos(uW * uWB.x + world3.z * uWB.y) * uWB.z * hh;
#endif`
    };
  }

  hardBindForSubMesh(ub: UniformBuffer): void {
    const s = this.spec;
    ub.updateFloat("uW", this.wind());
    ub.updateFloat4("uWA", s.fx, s.kx, s.kxz, s.ax);
    ub.updateFloat4("uWB", s.fz, s.kz, s.az, 0);
  }
}

/** Añade viento por vértice a un StandardMaterial usado con thin instances. */
export function addWind(ctx: GameContext, mat: StandardMaterial, spec: WindSpec): void {
  new WindPlugin(mat, spec, () => ctx.env.wind);
}

/* ---------------- Bloques con thin instances + LOD ---------------- */

export interface PartDef {
  vd: VertexData;
  /** Geometría simplificada para bloques lejanos (null = sin LOD para esta parte). */
  lo?: VertexData | null;
  material: Material;
}

export interface ChunkOpts {
  cell: number;
  /** Distancia (m) a partir de la cual los bloques cambian a la geometría simple. */
  lodDist?: number;
  /** Guarda dónde quedó cada instancia para poder editarla luego (setMatrix). */
  track?: boolean;
}

interface ChunkRec { meshes: Mesh[]; los: (Mesh | null)[]; mats: Float32Array; dirty: boolean }

interface LodEntry { rec: ChunkRec; x: number; z: number; r: number; D: number; far: boolean }

/** Conjunto de instancias repartido en bloques con bounding propia (culling por bloque) y LOD por bloque. */
export class ChunkedSet {
  readonly chunks: ChunkRec[] = [];
  private readonly where: ([ChunkRec, number] | null)[] | null;
  private readonly geos: Geometry[] = [];

  constructor(private readonly ctx: GameContext, readonly name: string, parts: PartDef[], mats: Float32Array, cols: Float32Array | null, opts: ChunkOpts, lod: LodEntry[]) {
    const scene = ctx.scene, n = mats.length / 16;
    this.where = opts.track ? new Array<[ChunkRec, number] | null>(n).fill(null) : null;
    const hasLod = parts.some((p) => p.lo) && !!opts.lodDist;
    let tris = 0;
    for (const p of parts) tris += (p.vd.indices?.length ?? 0) / 3;
    const cells = new Map<string, number[]>();
    if ((tris * n >= 24000 || hasLod) && n > 0) {
      for (let i = 0; i < n; i++) {
        const k = Math.floor(mats[i * 16 + 12] / opts.cell) + "," + Math.floor(mats[i * 16 + 14] / opts.cell);
        const a = cells.get(k);
        if (a) a.push(i); else cells.set(k, [i]);
      }
    }
    // lo pequeño o en un solo bloque sin LOD: no vale la pena partirlo
    const groups: number[][] = cells.size >= 2 || (hasLod && cells.size > 0) ? [...cells.values()] : [Array.from({ length: n }, (_, i) => i)];
    const hiGeo = parts.map((p, k) => this.geometry(`${this.name}_g${k}`, scene, p.vd));
    const loGeo = parts.map((p, k) => (p.lo && hasLod ? this.geometry(`${this.name}_l${k}`, scene, p.lo) : null));
    let c = 0;
    for (const ids of groups) {
      if (!ids.length) continue;
      const m = new Float32Array(ids.length * 16), cc = cols ? new Float32Array(ids.length * 4) : null;
      ids.forEach((i, j) => {
        m.set(mats.subarray(i * 16, i * 16 + 16), j * 16);
        if (cc && cols) { cc[j * 4] = cols[i * 4]; cc[j * 4 + 1] = cols[i * 4 + 1]; cc[j * 4 + 2] = cols[i * 4 + 2]; cc[j * 4 + 3] = 1; }
      });
      const rec: ChunkRec = { meshes: [], los: [], mats: m, dirty: false };
      parts.forEach((p, k) => {
        rec.meshes.push(this.build(`${this.name}_${c}_${k}`, hiGeo[k], p.material, m, cc, !!opts.track, false));
        const lg = loGeo[k];
        rec.los.push(lg ? this.build(`${this.name}_${c}_${k}l`, lg, p.material, m, cc, false, true) : null);
      });
      const w = this.where;
      if (w) ids.forEach((i, j) => { w[i] = [rec, j]; });
      this.chunks.push(rec);
      if (hasLod && opts.lodDist) {
        let cx = 0, cz = 0, r = -1;
        for (const mm of rec.meshes) {
          const b = mm.getBoundingInfo().boundingSphere;
          if (b.radiusWorld > r) { r = b.radiusWorld; cx = b.centerWorld.x; cz = b.centerWorld.z; }
        }
        lod.push({ rec, x: cx, z: cz, r, D: opts.lodDist, far: false });
      }
      c++;
    }
  }

  private geometry(id: string, scene: Scene, vd: VertexData): Geometry {
    const g = new Geometry(id, scene, vd);
    this.geos.push(g);
    return g;
  }

  private build(id: string, geo: Geometry, mat: Material, m: Float32Array, cc: Float32Array | null, updatable: boolean, lo: boolean): Mesh {
    const mesh = new Mesh(id, this.ctx.scene);
    geo.applyToMesh(mesh);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer("matrix", m, 16, !updatable);
    if (cc) mesh.thinInstanceSetBuffer("color", cc, 4, true);
    mesh.thinInstanceRefreshBoundingInfo(true);
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
    if (lo) mesh.setEnabled(false);
    return mesh;
  }

  /** Reescribe la matriz de la instancia i (requiere track); llamar flush() después. */
  setMatrix(i: number, src: ArrayLike<number>, off: number): void {
    const w = this.where?.[i];
    if (!w) return;
    const [rec, j] = w;
    for (let k = 0; k < 16; k++) rec.mats[j * 16 + k] = src[off + k];
    rec.dirty = true;
  }

  flush(): void {
    for (const rec of this.chunks) {
      if (!rec.dirty) continue;
      rec.dirty = false;
      for (const m of rec.meshes) m.thinInstanceBufferUpdated("matrix");
      for (const m of rec.los) if (m) m.thinInstanceBufferUpdated("matrix");
    }
  }

  dispose(): void {
    for (const rec of this.chunks) {
      for (const m of rec.meshes) m.dispose();
      for (const m of rec.los) if (m) m.dispose();
    }
    for (const g of this.geos) g.dispose();
    this.chunks.length = 0;
  }
}

/** Sistema por contexto: crea conjuntos y alterna hi/lo por bloque según distancia a la cámara. */
export class InstanceSystem {
  private readonly lod: LodEntry[] = [];
  private readonly sets: ChunkedSet[] = [];
  private acc = 1;

  constructor(private readonly ctx: GameContext) {
    ctx.onFrame((dt) => {
      if (!this.lod.length) return;
      this.acc += dt;
      if (this.acc < 0.3) return;
      this.acc = 0;
      const p = ctx.playerPosition();
      for (const e of this.lod) {
        const d = hyp(e.x - p.x, e.z - p.z) - e.r;
        const far = e.far ? d > e.D - 5 : d > e.D + 5;
        if (far === e.far) continue;
        e.far = far;
        e.rec.meshes.forEach((m, k) => { if (e.rec.los[k]) m.setEnabled(!far); });
        e.rec.los.forEach((m) => { if (m) m.setEnabled(far); });
      }
    });
    ctx.onDispose(() => { for (const s of this.sets.splice(0)) s.dispose(); this.lod.length = 0; });
  }

  add(name: string, parts: PartDef[], mats: Float32Array, cols: Float32Array | null, opts: ChunkOpts): ChunkedSet {
    const s = new ChunkedSet(this.ctx, name, parts, mats, cols, opts, this.lod);
    this.sets.push(s);
    return s;
  }
}

const systems = new WeakMap<GameContext, InstanceSystem>();
export function instanceSystem(ctx: GameContext): InstanceSystem {
  let s = systems.get(ctx);
  if (!s) { s = new InstanceSystem(ctx); systems.set(ctx, s); }
  return s;
}
