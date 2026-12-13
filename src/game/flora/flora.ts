import { Color3, StandardMaterial, type Material, type VertexData } from "@babylonjs/core";
import type { GameContext } from "../context";
import { buildDinoList, realMode } from "../config";
import {
  composeMatrix, cylinderVD, flatShade, hexToRgb, icoVD, instanceSystem, mulberry32, offsetHSL, translateVD,
  type EulerOrder
} from "./instancing";

interface Mk { vd: VertexData; color: [number, number, number]; mats: number[]; cols: number[]; n: number }

const WORLD_RADIUS = 48;

/** 'flora' del original: araucarias, coníferas, palmas, helechos, arbustos, pasto y rocas hechos con primitivas instanciadas. */
export async function setupFloraProcedural(ctx: GameContext): Promise<void> {
  const W = ctx.world;
  const F = ((W as unknown as { flora?: Record<string, number> }).flora) ?? {};
  if (!Object.values(F).some((v) => typeof v === "number" && v > 0)) return;
  const rockColor = (W as unknown as { rockColor?: string }).rockColor;
  ctx.terrain.whenReady(() => build(ctx, F, rockColor));
}

function build(ctx: GameContext, F: Record<string, number>, rockColor: string | undefined): void {
  const W = ctx.world, rnd = mulberry32(11), hasWater = !!(W.rivers || W.lagoons);
  const homesList = buildDinoList(W, ctx.quality, realMode()).map((d) => ({ x: d.x, z: d.z, r: d.roam + d.length * 0.6 + 3 }));
  const ok = (x: number, z: number, extra: number, wm: number): boolean => {
    if (Math.hypot(x, z) < 6 + extra) return false;
    if (!homesList.every((h) => Math.hypot(x - h.x, z - h.z) > h.r + extra)) return false;
    return !hasWater || ctx.water.distTo(x, z) > wm;
  };
  const pick = (maxR: number, extra: number, wm: number): [number, number] | null => {
    for (let i = 0; i < 60; i++) {
      const a = rnd() * 6.283, r = 7 + Math.sqrt(rnd()) * maxR, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (ok(x, z, extra, wm)) return [x, z];
    }
    return null;
  };
  const gy = (x: number, z: number): number => ctx.terrain.groundY(x, z);

  const all: Mk[] = [];
  const mk = (vd: VertexData, color: string): Mk => { const m: Mk = { vd, color: hexToRgb(color), mats: [], cols: [], n: 0 }; all.push(m); return m; };
  const put = (m: Mk, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry?: number, tilt?: number, jit?: number, order?: EulerOrder): void => {
    const t = tilt || 0, base = m.mats.length, ord: EulerOrder = order || "XYZ";
    for (let i = 0; i < 16; i++) m.mats.push(0);
    composeMatrix(m.mats, base, x, y + gy(x, z), z, t, ry || 0, ord === "YXZ" ? 0 : t * 0.5, ord, sx, sy, sz);
    const j = jit || 0.04;
    const c = offsetHSL(m.color, (rnd() - 0.5) * j, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.1);
    m.cols.push(c[0], c[1], c[2], 1);
    m.n++;
  };

  const sh = (vd: VertexData): VertexData => flatShade(vd);
  const trunkG = sh(translateVD(cylinderVD(0.22, 0.4, 1, 6), 0, 0.5, 0));
  const slimG = sh(translateVD(cylinderVD(0.1, 0.18, 1, 6), 0, 0.5, 0));
  const canG = sh(translateVD(cylinderVD(0, 1, 1, 8), 0, 0.5, 0));
  const frondG = sh(translateVD(cylinderVD(0, 0.25, 1, 4), 0, 0.5, 0));
  const blobG = icoVD(1, 1);
  const rockG = icoVD(1, 0);
  const frond = (m: Mk, x: number, y: number, z: number, n: number, len: number, tMin: number, tMax: number, wid: number): void => {
    const o = rnd() * 6.283;
    for (let k = 0; k < n; k++) put(m, x, y, z, wid, len * (0.8 + rnd() * 0.4), wid * 0.2, o + (k / n) * 6.283 + (rnd() - 0.5) * 0.4, tMin + rnd() * (tMax - tMin), 0.05, "YXZ");
  };
  const R = WORLD_RADIUS;

  // araucarias
  const NA = F.araucaria || 0, aT = mk(trunkG, "#6b4a30"), aC1 = mk(canG, "#2f6b3a"), aC2 = mk(canG, "#3d7d45");
  for (let i = 0; i < NA; i++) {
    const q = pick(R + 28, 2, 4); if (!q) continue;
    const h = 8 + rnd() * 8, ry = rnd() * 6;
    put(aT, q[0], 0, q[1], 1, h, 1, ry);
    put(aC1, q[0], h * 0.72, q[1], h * 0.42, h * 0.22, h * 0.42, ry, 0, 0.05);
    put(aC2, q[0], h * 0.9, q[1], h * 0.28, h * 0.16, h * 0.28, ry, 0, 0.05);
  }
  // coníferas oscuras
  const NC = F.conifer || 0, cT = mk(slimG, "#5a4030"), cA = mk(canG, "#1e5a36"), cB = mk(canG, "#25683d"), cC = mk(canG, "#2c7544");
  for (let i = 0; i < NC; i++) {
    const q = pick(R + 30, 2, 3); if (!q) continue;
    const h = 6 + rnd() * 6, r = 1.5 + rnd() * 0.8, ry = rnd() * 6;
    put(cT, q[0], 0, q[1], 1, h * 0.4, 1, ry);
    put(cA, q[0], h * 0.12, q[1], r, h * 0.5, r, ry);
    put(cB, q[0], h * 0.38, q[1], r * 0.78, h * 0.42, r * 0.78, ry);
    put(cC, q[0], h * 0.62, q[1], r * 0.55, h * 0.38, r * 0.55, ry);
  }
  // palmas
  const NP = F.palm || 0, pT = mk(slimG, "#8a6e4a"), pF = mk(frondG, "#3f8b3d");
  for (let i = 0; i < NP; i++) {
    const q = pick(R + 25, 2, 1.5); if (!q) continue;
    const h = 3.5 + rnd() * 4.5;
    put(pT, q[0], 0, q[1], 1, h, 1, rnd() * 6);
    frond(pF, q[0], h, q[1], 8, 2.6 + rnd() * 1.2, 0.9, 1.5, 1.7);
  }
  // helechos
  const NF = F.fern || 0, fM = mk(frondG, "#4f9a45");
  for (let i = 0; i < NF; i++) { const q = pick(R + 22, 1, 0.4); if (!q) continue; frond(fM, q[0], 0, q[1], 7, 1 + rnd() * 0.9, 0.55, 1.15, 0.9); }
  // arbustos
  const NS = F.shrub || 0, sM = mk(blobG, "#4f8b3a");
  for (let i = 0; i < NS; i++) { const q = pick(R + 25, 1, 1); if (!q) continue; const s = 0.7 + rnd() * 1.2; put(sM, q[0], s * 0.45, q[1], s * 1.2, s * 0.8, s, rnd() * 6, 0, 0.06); }
  // pasto
  const NG = F.grass || 0, gM = mk(frondG, "#86b54f");
  for (let i = 0; i < NG; i++) { const q = pick(R + 22, 0.5, 0.2); if (!q) continue; frond(gM, q[0], 0, q[1], 5, 0.55 + rnd() * 0.5, 0.1, 0.4, 0.5); }
  // pinos altos y delgados
  const NPI = F.pine || 0, piT = mk(slimG, "#6a5440"), piA = mk(canG, "#4a7a45"), piB = mk(canG, "#58874b"), piC = mk(canG, "#4f7f46");
  for (let i = 0; i < NPI; i++) {
    const q = pick(R + 30, 2, 3); if (!q) continue;
    const h = 11 + rnd() * 8, ry = rnd() * 6, r = 1.1 + rnd() * 0.6;
    put(piT, q[0], 0, q[1], 1.2, h, 1.2, ry);
    put(piA, q[0], h * 0.45, q[1], r * 1.2, h * 0.3, r * 1.2, ry);
    put(piB, q[0], h * 0.64, q[1], r, h * 0.26, r, ry);
    put(piC, q[0], h * 0.82, q[1], r * 0.7, h * 0.22, r * 0.7, ry);
  }
  // cicas
  const NCY = F.cycad || 0, cyT = mk(trunkG, "#6e5d4b"), cyF = mk(frondG, "#4f8a3e");
  for (let i = 0; i < NCY; i++) {
    const q = pick(R + 24, 1.5, 1); if (!q) continue;
    const h = 0.7 + rnd() * 1.1;
    put(cyT, q[0], 0, q[1], 1.6, h, 1.6, rnd() * 6);
    frond(cyF, q[0], h, q[1], 11, 1.9 + rnd() * 0.9, 0.55, 1.25, 1.1);
  }
  // colas de caballo
  const NHO = F.horsetail || 0, hoM = mk(slimG, "#86a85a");
  for (let i = 0; i < NHO; i++) {
    const q = pick(R + 22, 0.5, 0.5); if (!q) continue;
    for (let k = 0; k < 6; k++) put(hoM, q[0] + (rnd() - 0.5) * 0.7, 0, q[1] + (rnd() - 0.5) * 0.7, 0.35, 1.1 + rnd() * 1.1, 0.35, rnd() * 6);
  }
  // troncos caídos
  const NL = F.log || 0, lgM = mk(trunkG, "#6b5440");
  for (let i = 0; i < NL; i++) {
    const q = pick(R + 22, 1, 0.3); if (!q) continue;
    const len = 3 + rnd() * 5, th = 0.5 + rnd() * 0.5, ry = rnd() * 6.28, b = lgM.n * 16;
    for (let k = 0; k < 16; k++) lgM.mats.push(0);
    composeMatrix(lgM.mats, b, q[0], th * 0.4 + gy(q[0], q[1]), q[1], 0, ry, Math.PI / 2, "YXZ", th, len, th);
    const c = offsetHSL(lgM.color, 0, 0, (rnd() - 0.5) * 0.08);
    lgM.cols.push(c[0], c[1], c[2], 1); lgM.n++;
  }
  // árboles con flores rosadas
  const NBL = F.blossom || 0, blT = mk(slimG, "#6a4a38"), blC = mk(blobG, "#d56fb2");
  for (let i = 0; i < NBL; i++) {
    const q = pick(R + 22, 2, 2); if (!q) continue;
    const h = 2.5 + rnd() * 1.8;
    put(blT, q[0], 0, q[1], 1.5, h, 1.5, rnd() * 6);
    for (let k = 0; k < 3; k++) {
      const r = 1.1 + rnd() * 0.8;
      put(blC, q[0] + (rnd() - 0.5) * 1.6, h + (rnd() - 0.3) * 0.9, q[1] + (rnd() - 0.5) * 1.6, r * 1.3, r * 0.85, r * 1.3, rnd() * 6, 0, 0.05);
    }
  }
  // flores rosadas a ras de suelo
  const NFL = F.flowers || 0, flM = mk(blobG, "#c8409a");
  for (let i = 0; i < NFL; i++) {
    const q = pick(R + 18, 0.5, 0.6); if (!q) continue;
    for (let k = 0; k < 6; k++) put(flM, q[0] + (rnd() - 0.5) * 0.8, 0.45 + rnd() * 0.35, q[1] + (rnd() - 0.5) * 0.8, 0.16, 0.16, 0.16, 0, 0, 0.07);
  }
  // pasto alto junto al agua
  const NRE = F.reed || 0, reM = mk(frondG, "#78bf3a");
  for (let i = 0; i < NRE; i++) {
    let q: [number, number] | null = null;
    for (let t = 0; t < 80 && !q; t++) {
      const a = rnd() * 6.283, r = 7 + Math.sqrt(rnd()) * (R + 20), x = Math.cos(a) * r, z = Math.sin(a) * r, d = ctx.water.distTo(x, z);
      if (d > 0.3 && d < 3 && ok(x, z, 0.5, 0.3)) q = [x, z];
    }
    if (!q) continue;
    frond(reM, q[0], 0, q[1], 7, 1 + rnd() * 0.9, 0.05, 0.32, 0.34);
  }
  // piedras en el agua poco profunda
  const NWR = F.waterRock || 0, wrM = mk(rockG, "#8a7a6a"), LG = W.lagoons || [];
  for (let i = 0; i < NWR && LG.length; i++) {
    const l = LG[Math.floor(rnd() * LG.length)], a = rnd() * 6.283, rr = Math.sqrt(rnd()) * 0.9, sz = 0.25 + rnd() * 0.6;
    put(wrM, l.x + Math.cos(a) * rr * l.rx, sz * 0.12, l.z + Math.sin(a) * rr * l.rz, sz * 1.3, sz * 0.6, sz, rnd() * 6, 0, 0.03);
  }
  const NRR = F.riverRock || 0, rrM = mk(rockG, "#a7774f"), RV = W.rivers || [];
  for (let i = 0; i < NRR && RV.length; i++) {
    const r = RV[Math.floor(rnd() * RV.length)], k = Math.floor(rnd() * r.pts.length), p = r.pts[k];
    const a = r.pts[Math.max(0, k - 1)], b = r.pts[Math.min(r.pts.length - 1, k + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const off = (rnd() - 0.5) * r.w * 0.8, sz = 0.12 + rnd() * 0.3;
    put(rrM, p[0] - tz * off, sz * 0.1, p[1] + tx * off, sz * 1.3, sz * 0.6, sz, rnd() * 6, 0, 0.05);
  }
  // rocas
  const NR = F.rock || 0, rM = mk(rockG, rockColor || "#8c8a82");
  for (let i = 0; i < NR; i++) {
    const q = pick(R + 25, 1, 0.3); if (!q) continue;
    const s = (0.4 + rnd() * 1.2) * (F.rockScale || 1);
    put(rM, q[0], s * 0.3, q[1], s * 1.3, s * 0.8, s, rnd() * 6, 0, 0.02);
  }

  const mat: StandardMaterial = new StandardMaterial("floraMat", ctx.scene);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.specularColor = Color3.Black();
  mat.freeze();
  const sys = instanceSystem(ctx), mats: Material[] = [mat];
  all.forEach((m, i) => {
    if (!m.n) return;
    sys.add(`flora${i}`, [{ vd: m.vd, material: mat }], Float32Array.from(m.mats), Float32Array.from(m.cols), { cell: 44 });
  });
  ctx.onDispose(() => { for (const m of mats) m.dispose(false, false); });
}
