import { anisoGlobal } from "../controls/aniso";
import {
  Color3,
  DynamicTexture,
  Mesh,
  PBRMaterial,
  Scene,
  Texture,
  VertexData
} from "@babylonjs/core";

export function mulberry32(a: number): () => number {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Color hexadecimal -> espacio lineal (three.js con ColorManagement trabaja así). */
export function linear(hex: string): Color3 {
  return Color3.FromHexString(hex).toLinearSpace();
}

export function newCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return { c, g: c.getContext("2d")! };
}

export function canvasTexture(scene: Scene, c: HTMLCanvasElement, opts: { repeat?: boolean; aniso?: number; mipmaps?: boolean } = {}): DynamicTexture {
  const t = new DynamicTexture("cv", { width: c.width, height: c.height }, scene, opts.mipmaps ?? true, Texture.TRILINEAR_SAMPLINGMODE, undefined, true);
  t.getContext().drawImage(c, 0, 0);
  t.update(true);
  const mode = opts.repeat ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
  t.wrapU = mode; t.wrapV = mode;
  t.anisotropicFilteringLevel = Math.max(opts.aniso ?? 4, anisoGlobal);
  return t;
}

export function loadTexture(scene: Scene, url: string, opts: { srgb?: boolean; repeat?: boolean; aniso?: number } = {}): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const t = new Texture(url, scene, {
      noMipmap: false, invertY: true, samplingMode: Texture.TRILINEAR_SAMPLINGMODE, useSRGBBuffer: !!opts.srgb,
      onLoad: () => resolve(t),
      onError: (m) => reject(new Error(`No se pudo cargar ${url}: ${m ?? ""}`))
    });
    const mode = opts.repeat ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
    t.wrapU = mode; t.wrapV = mode;
    t.anisotropicFilteringLevel = Math.max(opts.aniso ?? 4, anisoGlobal);
  });
}

/** Misma fórmula que THREE.BufferGeometry.computeVertexNormals (ponderada por área). */
export function computeNormals(pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const cbx = pos[c] - pos[b], cby = pos[c + 1] - pos[b + 1], cbz = pos[c + 2] - pos[b + 2];
    const abx = pos[a] - pos[b], aby = pos[a + 1] - pos[b + 1], abz = pos[a + 2] - pos[b + 2];
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

export function buildMesh(name: string, scene: Scene, positions: ArrayLike<number>, indices: ArrayLike<number>, o: { normals?: Float32Array | null; colors3?: ArrayLike<number> } = {}): Mesh {
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions instanceof Float32Array ? positions : Float32Array.from(positions);
  vd.indices = indices instanceof Uint32Array || indices instanceof Uint16Array ? indices : Uint32Array.from(indices);
  if (o.normals !== null) vd.normals = o.normals ?? computeNormals(positions, indices);
  if (o.colors3) {
    const c4 = new Float32Array((o.colors3.length / 3) * 4);
    for (let i = 0, j = 0; i < o.colors3.length; i += 3, j += 4) { c4[j] = o.colors3[i]; c4[j + 1] = o.colors3[i + 1]; c4[j + 2] = o.colors3[i + 2]; c4[j + 3] = 1; }
    vd.colors = c4;
  }
  vd.applyToMesh(m);
  m.isPickable = false;
  return m;
}

/** Material PBR "Lambert": rugosidad 1, sin metal ni brillo (equivale a MeshStandard/Lambert de three con luces hemisférica + solar). */
export function litMaterial(name: string, scene: Scene, color: Color3): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = color;
  m.metallic = 0; m.roughness = 1;
  m.specularIntensity = 0;
  m.backFaceCulling = false;
  return m;
}

/** Material sin iluminación (MeshBasicMaterial): pasa por niebla y tonemapping como en el original. */
export function unlitMaterial(name: string, scene: Scene): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.unlit = true;
  m.backFaceCulling = false;
  return m;
}

/** Equivalente a polygonOffset(factor, units) de three.js (Babylon invierte el signo). */
export function polyOffset(m: PBRMaterial, factor: number, units: number): void {
  m.zOffset = -factor;
  m.zOffsetUnits = -units;
}

export const GLSL_NOISE = `
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wVn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y); }
`;

/** ¿Este mundo se dibuja con el GLB de Blender? (mismo criterio que main.ts; `?blender=0` lo apaga). El agua se arma distinto en cada caso. */
export const usaMundoBlender = (worldKey: string): boolean => worldKey !== "portada" && new URLSearchParams(location.search).get("blender") !== "0";
