import { Color3, Geometry, Material, Mesh, StandardMaterial, Texture, type VertexData } from "@babylonjs/core";
import type { GameContext } from "../context";
import { convertMaterial, loadBaked } from "./assets";
import {
  ChunkedSet, addWind, composeMatrix, cylinderVD, icoVD, instanceSystem, mergeVD, mulberry32, planeVD,
  rotateXVD, rotateYVD, scaleVD, toGamma, translateVD, windSway
} from "./instancing";

interface PlaceOpts { rMin: number; rMax: number; water?: number; wMax?: number; keepHerd?: number }
interface InstRes { mats: Float32Array; cols: Float32Array; n: number }
interface InstFn { sx: number; sy: number; c: [number, number, number]; sink?: number }

interface LodSet {
  url: string;
  sets: (ChunkedSet | null)[];
  orig: Float32Array[];
  list: [number, number, number][];
  cap: number;
  D: number;
  real: Mesh | null;
  realBuf: Float32Array | null;
  cur: number[];
  key: string | undefined;
}

/** 'forest3d' del original: bosque 3D (araucarias, helechos, Nothofagus, arbustos y pasto) con texturas de la propia foto. */
export async function setupForest3d(ctx: GameContext): Promise<void> {
  if (!ctx.world.forest) return;
  ctx.terrain.whenReady(() => build(ctx));
}

function build(ctx: GameContext): void {
  const W = ctx.world, scene = ctx.scene, QK = ctx.quality.k;
  const FT = W.forestTex || "pat";
  const FN: Record<string, number> = Object.assign({ adult: 110, young: 260, fern: 220, grass: 2600 }, W.forestN || {});
  const rnd = mulberry32(2024), sys = instanceSystem(ctx);
  const disposables: { dispose: () => void }[] = [];

  const tx = (u: string, rep?: [number, number], clamp = false, alpha = false): Texture => {
    const t = new Texture(ctx.asset(u), scene, false, true);
    t.wrapU = t.wrapV = clamp ? Texture.CLAMP_ADDRESSMODE : Texture.MIRROR_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    t.hasAlpha = alpha;
    if (rep) { t.uScale = rep[0]; t.vScale = rep[1]; }
    disposables.push(t);
    return t;
  };
  const lambert = (name: string, tex: Texture, hex: string, o: { double?: boolean; cutoff?: number; sway?: number } = {}): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.diffuseTexture = tex;
    m.diffuseColor = Color3.FromHexString(hex);
    m.specularColor = Color3.Black();
    if (o.double) { m.backFaceCulling = false; m.twoSidedLighting = true; }
    if (o.cutoff) { m.transparencyMode = Material.MATERIAL_ALPHATEST; m.alphaCutOff = o.cutoff; }
    if (o.sway) addWind(ctx, m, windSway(o.sway));
    m.freeze();
    disposables.push(m);
    return m;
  };

  const hc = W.herd?.center ?? { x: 0, z: -10 };
  const place = (n: number, o: PlaceOpts): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (let t = 0; t < n * 14 && out.length < n; t++) {
      const a = rnd() * 6.283, r = o.rMin + Math.sqrt(rnd()) * (o.rMax - o.rMin), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!ctx.terrain.terrainOK(x, z)) continue;
      const wd = ctx.water.distTo(x, z);
      if (wd < (o.water == null ? 3 : o.water)) continue;
      if (o.wMax && wd > o.wMax && rnd() > 0.25) continue;
      if (o.keepHerd && Math.hypot(x - hc.x, z - hc.z) < o.keepHerd) continue;
      out.push([x, ctx.terrain.groundY(x, z), z]);
    }
    return out;
  };
  const mkInst = (list: [number, number, number][], fn: (i: number) => InstFn): InstRes => {
    const mats = new Float32Array(list.length * 16), cols = new Float32Array(list.length * 4);
    list.forEach((p, i) => {
      const r = fn(i), ry = rnd() * 6.283;
      composeMatrix(mats, i * 16, p[0], p[1] - (r.sink || 0), p[2], 0, ry, 0, "XYZ", r.sx, r.sy, r.sx);
      cols[i * 4] = toGamma(r.c[0]); cols[i * 4 + 1] = toGamma(r.c[1]); cols[i * 4 + 2] = toGamma(r.c[2]); cols[i * 4 + 3] = 1;
    });
    return { mats, cols, n: list.length };
  };
  const add = (name: string, vd: VertexData, mat: Material, r: InstRes, track = false): ChunkedSet | null => {
    if (!r.n) return null;
    return sys.add(name, [{ vd, material: mat }], r.mats, r.cols, { cell: 44, track });
  };
  const tint = (): [number, number, number] => { const k = 0.82 + rnd() * 0.3; return [k, k * (0.96 + rnd() * 0.08), k * 0.9]; };
  const uv3 = (vd: VertexData): VertexData => { const u = vd.uvs as number[] | Float32Array; for (let k = 0; k < u.length; k += 2) u[k] *= 3; return vd; };

  const bark = lambert("fbark", tx(`img/${FT}_bark.jpg`, [1, 1]), "#d0c8bc");
  const leaf = lambert("fleaf", tx(`img/${FT}_leaf.jpg`), "#ffffff", { double: true, sway: 0.012 });

  // araucaria adulta: tronco alto y copa en sombrilla (unidad = alto del árbol)
  const trunk = translateVD(cylinderVD(0.014, 0.026, 1, 8, 4, false), 0, 0.5, 0);
  const tiers: VertexData[] = [];
  for (let i = 0; i < 5; i++) { const R = 0.17 - i * 0.022, y = 0.74 + i * 0.045; tiers.push(translateVD(uv3(cylinderVD(0, R, 0.05, 11, 1, false)), 0, y, 0)); }
  tiers.push(translateVD(cylinderVD(0, 0.05, 0.14, 8, 1, false), 0, 0.95, 0));
  const crown = mergeVD(tiers);
  const ad = place(Math.round(FN.adult * QK), { rMin: W.walk ? (W.ringMin || 46) : 20, rMax: 130, water: 7, keepHerd: 16 });
  const adR = ad.map(() => 16 + rnd() * 16);
  const adT = mkInst(ad, (i) => ({ sx: adR[i], sy: adR[i], c: [1, 1, 1], sink: 0.2 }));
  const adC = mkInst(ad, (i) => ({ sx: adR[i], sy: adR[i], c: tint(), sink: 0.2 }));

  // araucaria joven: cono de ramas hasta el suelo
  const cones: VertexData[] = [];
  for (let i = 0; i < 7; i++) { const R = 0.30 - i * 0.036, y = 0.12 + i * 0.12; cones.push(translateVD(uv3(cylinderVD(0, R, 0.13, 10, 1, false)), 0, y, 0)); }
  const yg = mergeVD(cones), yt = translateVD(cylinderVD(0.02, 0.035, 0.5, 6, 1, false), 0, 0.25, 0);
  const yo = place(Math.round(FN.young * QK), { rMin: W.walk ? (W.ringMin ? W.ringMin - 2 : 40) : 10, rMax: 130, water: 5, keepHerd: 12 });
  const yR = yo.map(() => 5 + rnd() * 8);
  const yoT = mkInst(yo, (i) => ({ sx: yR[i], sy: yR[i], c: [1, 1, 1] }));
  const yoC = mkInst(yo, (i) => ({ sx: yR[i], sy: yR[i], c: tint() }));

  // helecho arborescente
  const ft = translateVD(cylinderVD(0.07, 0.11, 1, 7, 2, false), 0, 0.5, 0);
  const fr: VertexData[] = [];
  for (let k = 0; k < 10; k++) {
    const g = translateVD(planeVD(0.62, 1.5, 1, 6), 0, 0.75, 0), p = g.positions as number[] | Float32Array;
    for (let i = 0; i < p.length; i += 3) { const x = p[i], l = p[i + 1]; p[i + 1] = l * 0.55 - l * l * 0.28; p[i + 2] = l * 0.95 + Math.abs(x) * 0.15; }
    rotateXVD(g, -0.25 - (k % 3) * 0.16); rotateYVD(g, (k / 10) * 6.283 + (k % 2) * 0.3);
    fr.push(translateVD(g, 0, 1, 0));
  }
  const fg = mergeVD(fr);
  const fm = lambert("ffrond", tx(`img/${FT}_frond.png`, undefined, true, true), "#ffffff", { double: true, cutoff: 0.4, sway: 0.03 });
  const fo = place(Math.round(FN.fern * QK), { rMin: 7, rMax: 120, water: 3.5, wMax: 45, keepHerd: 6 });
  const fS = fo.map(() => 1.1 + rnd() * 2.4);
  const feT = mkInst(fo, (i) => ({ sx: fS[i], sy: fS[i], c: [0.8, 0.75, 0.7] }));
  const feF = mkInst(fo, (i) => ({ sx: fS[i], sy: fS[i], c: tint() }));

  // Nothofagus (hoja ancha pequeña) y arbustos bajos
  if (FN.noth) {
    const nt0 = translateVD(cylinderVD(0.018, 0.034, 0.8, 6, 2, false), 0, 0.4, 0);
    const bl = ([[0, 0.80, 0, 0.24], [0.17, 0.68, 0.06, 0.19], [-0.15, 0.70, -0.08, 0.2], [0.03, 0.93, 0.11, 0.16], [-0.06, 0.62, 0.15, 0.15]] as number[][])
      .map((b) => translateVD(scaleVD(icoVD(b[3], 1), 1, 0.72, 1), b[0], b[1], b[2]));
    const ntc = mergeVD(bl), ntm = lambert("fnoth", tx(`img/${FT}_leaf.jpg`, [2, 2]), "#b4d890", { sway: 0.01 });
    const nt = place(Math.round(FN.noth * QK), { rMin: W.walk ? (W.ringMin ? W.ringMin - 6 : 26) : 14, rMax: 125, water: 4, keepHerd: 12 });
    const nR = nt.map(() => 7 + rnd() * 7);
    add("noth_t", nt0, bark, mkInst(nt, (i) => ({ sx: nR[i], sy: nR[i], c: [0.9, 0.85, 0.8], sink: 0.15 })));
    add("noth_c", ntc, ntm, mkInst(nt, (i) => { const k = 0.8 + rnd() * 0.35; return { sx: nR[i], sy: nR[i], c: [k * (0.9 + rnd() * 0.15), k, k * 0.85], sink: 0.15 }; }));
  }
  if (FN.shrub) {
    const sb = ([[0, 0.32, 0, 0.34], [0.3, 0.24, 0.1, 0.26], [-0.26, 0.22, -0.12, 0.25], [0.05, 0.2, 0.3, 0.22]] as number[][])
      .map((b) => translateVD(scaleVD(icoVD(b[3], 1), 1, 0.75, 1), b[0], b[1], b[2]));
    const sg = mergeVD(sb), sm = lambert("fshrub", tx(`img/${FT}_leaf.jpg`, [4, 4]), "#ffffff", { sway: 0.02 });
    const sl = place(Math.round(FN.shrub * QK), { rMin: 4, rMax: 70, water: 2.5, keepHerd: 5 });
    const sS = sl.map(() => 0.4 + rnd() * 0.7), sc0 = W.shrubColor || [0.7, 0.75, 0.45];
    add("shrub", sg, sm, mkInst(sl, (i) => { const k = 0.75 + rnd() * 0.4; return { sx: sS[i], sy: sS[i] * (0.8 + rnd() * 0.5), c: [sc0[0] * k, sc0[1] * k, sc0[2] * k], sink: 0.05 }; }));
  }
  // pasto: tarjetas cruzadas
  const gq: VertexData[] = [];
  for (let k = 0; k < 3; k++) gq.push(rotateYVD(translateVD(planeVD(1, 0.8, 1, 1), 0, 0.4, 0), k * 1.047));
  const gm = lambert("fgrass", tx(`img/${FT}_grass.png`, undefined, true, true), "#ffffff", { double: true, cutoff: 0.35, sway: 0.05 });
  const gl = place(Math.round((W.walk ? 0 : FN.grass) * QK), { rMin: 2, rMax: 60, water: 1.2 });
  const gS = gl.map(() => 0.35 + rnd() * 0.6);
  add("grass", mergeVD(gq), gm, mkInst(gl, (i) => ({ sx: gS[i], sy: gS[i], c: [0.9 + rnd() * 0.25, 1, 0.85 + rnd() * 0.2] })));

  // tus modelos reales para los más cercanos al jugador; los lejanos siguen livianos
  const cap = (k: number): number => Math.max(2, Math.round(k * QK));
  const defs: { url: string; res: InstRes[]; geos: VertexData[]; mats: Material[]; list: [number, number, number][]; cap: number; D: number }[] = [
    { url: "models/veg/real_araucaria_a.glb", res: [adT, adC], geos: [trunk, crown], mats: [bark, leaf], list: ad, cap: cap(6), D: 80 },
    { url: "models/veg/real_araucaria_j.glb", res: [yoT, yoC], geos: [yt, yg], mats: [bark, leaf], list: yo, cap: cap(8), D: 50 },
    { url: "models/veg/real_fern.glb", res: [feT, feF], geos: [ft, fg], mats: [bark, fm], list: fo, cap: cap(14), D: 32 }
  ];
  const lod: LodSet[] = defs.map((d) => ({
    url: d.url,
    sets: d.res.map((r, k) => add(`lod_${d.url.split("/").pop()}_${k}`, d.geos[k], d.mats[k], r, true)),
    orig: d.res.map((r) => r.mats.slice()),
    list: d.list, cap: d.cap, D: d.D, real: null, realBuf: null, cur: [], key: undefined
  }));
  let disposed = false;
  lod.forEach((S) => {
    if (!S.list.length) return;
    void loadBaked(ctx, S.url).then((g) => {
      if (disposed || !g) return;
      const p = g.parts[0];
      const { mat } = convertMaterial(ctx, p.src, `real_${S.url}`, { double: true });
      mat.freeze();
      const geo = new Geometry(`real_${S.url}`, scene, p.vd), mesh = new Mesh(`real_${S.url}`, scene);
      geo.applyToMesh(mesh);
      mesh.material = mat;
      mesh.isPickable = false;
      S.realBuf = new Float32Array(S.cap * 16);
      mesh.thinInstanceSetBuffer("matrix", S.realBuf, 16, false);
      mesh.thinInstanceCount = 0;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.doNotSyncBoundingInfo = true;
      S.real = mesh;
      disposables.push(mesh, geo, mat);
    });
  });

  const ZERO = new Float32Array(16);
  ZERO[15] = 1;
  let acc = 1;
  ctx.onFrame((dt) => {
    acc += dt;
    if (acc < 0.35) return;
    acc = 0;
    const pp = ctx.playerPosition(), cx = pp.x, cz = pp.z;
    for (const S of lod) {
      const real = S.real, buf = S.realBuf;
      if (!real || !buf) continue;
      const near: [number, number][] = [];
      for (let i = 0; i < S.list.length; i++) {
        const dx = S.list[i][0] - cx, dz = S.list[i][2] - cz, d = dx * dx + dz * dz;
        if (d < S.D * S.D) near.push([d, i]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const sel = near.slice(0, S.cap).map((a) => a[1]), key = sel.join(",");
      if (key === S.key) continue;
      S.key = key;
      for (const i of S.cur) S.sets.forEach((set, k) => set?.setMatrix(i, S.orig[k], i * 16));
      sel.forEach((i, n) => {
        buf.set(S.orig[0].subarray(i * 16, i * 16 + 16), n * 16);
        S.sets.forEach((set) => set?.setMatrix(i, ZERO, 0));
      });
      S.cur = sel;
      real.thinInstanceCount = sel.length;
      real.thinInstanceBufferUpdated("matrix");
      S.sets.forEach((set) => set?.flush());
    }
  });
  ctx.onDispose(() => { disposed = true; for (const d of disposables) d.dispose(); });
}
