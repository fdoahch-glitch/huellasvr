import {
  Color3,
  LoadAssetContainerAsync,
  Material,
  PBRMaterial,
  StandardMaterial,
  VertexData,
  type BaseTexture,
  type Mesh
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { GameContext } from "../context";
import type { AssetDef } from "../config";
import { buildDinoList, realMode } from "../config";
import {
  WIND_FERN, addWind, composeMatrix, hexToRgb, instanceSystem, mulberry32, simplifyVD, toGamma, toLinear,
  type PartDef
} from "./instancing";

export interface BakedPart { vd: VertexData; src: Material | null }

export interface BakedGlb {
  parts: BakedPart[];
  min: [number, number, number];
  max: [number, number, number];
}

const cache = new WeakMap<GameContext, Map<string, Promise<BakedGlb | null>>>();

/** Carga un GLB y "hornea" la transformación del mundo de cada malla en sus vértices. */
export function loadBaked(ctx: GameContext, path: string): Promise<BakedGlb | null> {
  let m = cache.get(ctx);
  if (!m) { m = new Map(); cache.set(ctx, m); }
  let p = m.get(path);
  if (!p) { p = doLoad(ctx, path); m.set(path, p); }
  return p;
}

async function doLoad(ctx: GameContext, path: string): Promise<BakedGlb | null> {
  try {
    const container = await LoadAssetContainerAsync(ctx.asset(path), ctx.scene);
    const parts: BakedPart[] = [];
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const node of container.rootNodes) node.computeWorldMatrix(true);
    for (const mesh of container.meshes as Mesh[]) {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
      mesh.computeWorldMatrix(true);
      const vd = VertexData.ExtractFromMesh(mesh, true, true);
      vd.transform(mesh.getWorldMatrix());
      const P = vd.positions as ArrayLike<number>;
      for (let i = 0; i < P.length; i += 3) {
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i + k]); max[k] = Math.max(max[k], P[i + k]); }
      }
      parts.push({ vd, src: mesh.material });
    }
    // solo se liberan las mallas; las texturas siguen en uso por los materiales convertidos
    for (const mesh of container.meshes.slice()) mesh.dispose(false, false);
    return parts.length ? { parts, min, max } : null;
  } catch (e) {
    console.warn("No se pudo cargar", path, e);
    return null;
  }
}

/** Copia la geometría con una traslación aplicada (el original queda intacto para reutilizarlo). */
export function shifted(vd: VertexData, dx: number, dy: number, dz: number): VertexData {
  const o = new VertexData(), P = vd.positions as ArrayLike<number>, q = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) { q[i] = P[i] + dx; q[i + 1] = P[i + 1] + dy; q[i + 2] = P[i + 2] + dz; }
  o.positions = q; o.normals = vd.normals; o.uvs = vd.uvs; o.colors = vd.colors; o.indices = vd.indices;
  return o;
}

export interface ConvertOpts { tint?: string; bright?: number; double?: boolean; wind?: boolean }

/** Material del GLB → StandardMaterial sin brillo (rugoso, sin metal, sin entorno), con tinte y brillo. */
export function convertMaterial(ctx: GameContext, src: Material | null, name: string, o: ConvertOpts = {}): { mat: StandardMaterial; cutout: boolean } {
  const m = new StandardMaterial(name, ctx.scene);
  m.specularColor = Color3.Black();
  m.specularPower = 1;
  let tex: BaseTexture | null = null, base = new Color3(1, 1, 1), mode = 0, cutoff = 0.4, alpha = 1, cull = true, side: number | null = null;
  if (src instanceof PBRMaterial) {
    tex = src.albedoTexture; base = src.albedoColor.clone(); mode = src.transparencyMode ?? 0; cutoff = src.alphaCutOff; alpha = src.alpha;
    cull = src.backFaceCulling; side = src.sideOrientation;
  } else if (src instanceof StandardMaterial) {
    tex = src.diffuseTexture; base = src.diffuseColor.clone(); mode = src.transparencyMode ?? 0; cutoff = src.alphaCutOff; alpha = src.alpha;
    cull = src.backFaceCulling; side = src.sideOrientation;
  }
  // el tinte y el brillo se multiplican en espacio lineal, como en three.js
  const tint = o.tint ? hexToRgb(o.tint) : [1, 1, 1], br = o.bright ?? 1;
  m.diffuseColor = new Color3(
    toGamma(toLinear(base.r) * toLinear(tint[0]) * br),
    toGamma(toLinear(base.g) * toLinear(tint[1]) * br),
    toGamma(toLinear(base.b) * toLinear(tint[2]) * br)
  );
  if (tex) m.diffuseTexture = tex;
  const cutout = mode !== Material.MATERIAL_OPAQUE;
  if (cutout && tex) {
    tex.hasAlpha = true;
    m.transparencyMode = Material.MATERIAL_ALPHATEST;
    m.alphaCutOff = cutoff || 0.4;
  }
  m.alpha = alpha;
  m.backFaceCulling = o.double ? false : cull;
  m.twoSidedLighting = !m.backFaceCulling;
  if (side !== null && src) m.sideOrientation = side;
  if (o.wind) addWind(ctx, m, WIND_FERN);
  return { mat: m, cutout };
}

/** 'env-assets' del original: modelos GLB de models/env y models/veg repartidos como thin instances por bloques. */
export async function setupEnvAssets(ctx: GameContext): Promise<void> {
  const list: AssetDef[] = ctx.world.assets ?? [];
  if (!list.length) return;
  const W = ctx.world, k = ctx.quality.k;
  const rnd = mulberry32(77 + ([...(W.forest || "x")].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 9973));
  const hasWater = !!(W.rivers || W.lagoons);
  const homes = buildDinoList(W, ctx.quality, realMode()).map((d) => ({ x: d.x, z: d.z, r: d.roam + d.length * 0.6 + 3 }));
    // Excluir piedrecitas que causan rayas negras en el suelo (ver agent flora turn 1)
    const EXCLUDE_PEBBLE = new Set(["models/veg/pebble.glb"]);
  const pts = new Map<AssetDef, [number, number][]>();
  const defaultMaxR = 48 + 22;

  const spot = (a: AssetDef): [number, number] | null => {
    for (let i = 0; i < 80; i++) {
      const ang = rnd() * 6.283, rMin = a.rMin || 7, r = rMin + Math.sqrt(rnd()) * ((a.rMax || defaultMaxR) - rMin);
      let x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      const prev = pts.get(a);
      if (a.clump && prev && prev.length && rnd() < a.clump) {
        const q = prev[Math.floor(rnd() * prev.length)], b = rnd() * 6.283, d = 0.6 + rnd() * 1.8;
        x = q[0] + Math.cos(b) * d; z = q[1] + Math.sin(b) * d;
      }
      if (Math.hypot(x, z) < 6) continue;
      if (!ctx.terrain.terrainOK(x, z)) continue;
      if (!a.free && !homes.every((h) => Math.hypot(x - h.x, z - h.z) > h.r + (a.keep || 1))) continue;
      if (hasWater) {
        const d = ctx.water.distTo(x, z);
        if (a.band) { if (d < a.band[0] || d > a.band[1]) continue; } else if (d < (a.water == null ? 0.5 : a.water)) continue;
      }
      if (a.clump) { if (!prev) pts.set(a, [[x, z]]); else prev.push([x, z]); }
      return [x, z];
    }
    return null;
  };

  const baked = await Promise.all(list.map((a) => loadBaked(ctx, a.file)));
  const sys = instanceSystem(ctx);
  const mats: Material[] = [];
  ctx.onDispose(() => { for (const m of mats) m.dispose(false, false); });

  ctx.terrain.whenReady(() => {
    list.forEach((a, ai) => {
      const g = baked[ai];
      if (!g) return;
      const sizeY = g.max[1] - g.min[1], sx = g.max[0] - g.min[0], sz = g.max[2] - g.min[2];
      const cx = (g.min[0] + g.max[0]) / 2, cz = (g.min[2] + g.max[2]) / 2, base = Math.max(sx, sz) || 1;
      const isFern = /fern/.test(a.file);
      const want = Math.max(1, Math.round(a.n * k));
            if (EXCLUDE_PEBBLE.has(a.file)) { /* skip pebble.glb: causa rayas negras en el suelo */ return; }
      const m = new Float32Array(want * 16);
      let n = 0;
      for (let i = 0; i < want; i++) {
        const q = spot(a);
        if (!q) continue;
        const w = a.size[0] + rnd() * (a.size[1] - a.size[0]), kk = w / base, sy = kk * (a.squash || 1) * (0.85 + rnd() * 0.3);
        const tilt = a.tilt || 0;
        const rx = (rnd() - 0.5) * tilt, ry = rnd() * 6.283, rz = (rnd() - 0.5) * tilt;
        composeMatrix(m, n * 16, q[0], ctx.terrain.groundY(q[0], q[1]) - (a.sink || 0) * sizeY * sy, q[1], rx, ry, rz, "XYZ", kk, sy, kk);
        n++;
      }
      if (!n) return;
      const parts: PartDef[] = g.parts.map((p, pi) => {
        const { mat, cutout } = convertMaterial(ctx, p.src, `env_${ai}_${pi}`, { tint: a.tint, bright: a.bright, wind: isFern });
        mat.freeze();
        mats.push(mat);
        const vd = shifted(p.vd, -cx, -g.min[1], -cz);
        return { vd, material: mat, lo: cutout || isFern ? null : simplifyVD(vd, 0.22) };
      });
      sys.add(`env${ai}`, parts, m.subarray(0, n * 16), null, { cell: 30, lodDist: 26 + (a.size ? a.size[1] * 5 : 8) });
    });
  });
}
