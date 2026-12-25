import { Mesh, PBRMaterial, Texture, TransformNode, Vector3 } from "@babylonjs/core";
import type { Color3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { buildMesh, canvasTexture, linear, mulberry32, newCanvas, polyOffset, unlitMaterial, litMaterial, usaMundoBlender } from "./util";
import { hyp } from "./hyp";

interface WRiver { pts: Vector3[]; w: number }
interface WLagoon { x: number; z: number; rx: number; rz: number; rot?: number; y?: number; y0?: number }
interface WBar { x: number; z: number; rx: number; rz: number; rot?: number }
export interface WaterData { rivers: WRiver[]; lagoons: WLagoon[]; bars: WBar[] }

/** CatmullRomCurve3 (tension 0.5) de three.js muestreada a pasos de igual longitud de arco (getSpacedPoints). */
function spacedCatmull(ctrl: Vector3[], divisions: number): Vector3[] {
  const l = ctrl.length;
  const at = (u: number): Vector3 => {
    const p = (l - 1) * u;
    let i = Math.floor(p), w = p - i;
    if (w === 0 && i === l - 1) { i = l - 2; w = 1; }
    const p1 = ctrl[i], p2 = ctrl[i + 1];
    const p0 = i > 0 ? ctrl[i - 1] : p1.scale(2).subtract(p2);
    const p3 = i + 2 < l ? ctrl[i + 2] : p2.scale(2).subtract(p1);
    const f = (a: number, b: number, c: number, d: number): number => {
      const t0 = 0.5 * (c - a), t1 = 0.5 * (d - b);
      return b + t0 * w + (-3 * b + 3 * c - 2 * t0 - t1) * w * w + (2 * b - 2 * c + t0 + t1) * w * w * w;
    };
    return new Vector3(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z));
  };
  const D = 200, arc = [0];
  let prev = at(0), sum = 0;
  for (let i = 1; i <= D; i++) { const p = at(i / D); sum += Vector3.Distance(p, prev); arc.push(sum); prev = p; }
  const mapU = (target: number): number => {
    let lo = 0, hi = D;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arc[m] < target) lo = m + 1; else hi = m; }
    let i = lo;
    if (arc[i] > target) i--;
    if (i < 0) i = 0;
    if (i >= D) return 1;
    const lenA = arc[i], lenB = arc[i + 1] - lenA;
    return (i + (lenB === 0 ? 0 : (target - lenA) / lenB)) / D;
  };
  const out: Vector3[] = [], n = divisions;
  for (let k = 0; k <= n; k++) out.push(at(mapU((k / n) * sum)));
  return out;
}

let cache = new WeakMap<GameContext, WaterData>();

/** Datos compartidos de agua (ríos como polilíneas, lagunas, bancos). Se calculan una vez por contexto. */
export function waterData(ctx: GameContext): WaterData {
  let d = cache.get(ctx);
  if (d) return d;
  const w = ctx.world;
  const rivers = (w.rivers || []).map((r) => {
    const ctrl = r.pts.map((p) => new Vector3(p[0], 0, p[1]));
    let len = 0;
    const coarse = spacedCatmull(ctrl, 200);
    for (let i = 1; i < coarse.length; i++) len += Vector3.Distance(coarse[i], coarse[i - 1]);
    const n = Math.max(24, Math.round(len / 2));
    return { pts: spacedCatmull(ctrl, n), w: r.w };
  });
  d = { rivers, lagoons: (w.lagoons || []).map((l) => ({ ...l })) as WLagoon[], bars: (w.bars || []) as WBar[] };
  cache.set(ctx, d);
  return d;
}

/** Rellena ctx.water.distTo (distancia al borde del agua más cercano; negativa dentro). */
export function setupWaterData(ctx: GameContext): void {
  const W = waterData(ctx);
  ctx.water.distTo = (x, z) => {
    let best = 1e9;
    for (const r of W.rivers) for (const p of r.pts) { const d = hyp(x - p.x, z - p.z) - r.w * 0.6; if (d < best) best = d; }
    for (const l of W.lagoons) { const d = (hyp((x - l.x) / l.rx, (z - l.z) / l.rz) - 1) * Math.min(l.rx, l.rz); if (d < best) best = d; }
    return best;
  };
  ctx.onDispose(() => { cache = new WeakMap(); });
}

/**
 * Cinta a lo largo de un cauce. Con `yAt` se apoya sobre el terreno: cada sección toma el punto MÁS BAJO entre el eje y las dos orillas
 * (la ladera alta queda cubierta por el suelo y marca la orilla; la baja queda a ras, sin hueco) más `y`, y se suaviza a lo largo.
 */
function ribbon(scene: GameContext["scene"], pts: Vector3[], width: number, y: number, mat: PBRMaterial, seed: number, uScale: number, yAt?: (x: number, z: number) => number): Mesh {
  const n = pts.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const L: [number, number, number, number][] = [], ys: number[] = [];
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    if (i) dist += Vector3.Distance(p, pts[i - 1]);
    let tx = b.x - a.x, tz = b.z - a.z;
    const l = hyp(tx, tz) || 1;
    tx /= l; tz /= l;
    const w = width * (1 + 0.16 * Math.sin(i * 0.45 + seed)) * 0.5;
    L.push([p.x - tz * w, p.z + tx * w, p.x + tz * w, p.z - tx * w]);
    ys.push(yAt ? Math.min(yAt(p.x, p.z), yAt(L[i][0], L[i][1]), yAt(L[i][2], L[i][3])) : 0);
    uv.push(dist / uScale, 0, dist / uScale, 1);
  }
  const ysm = yAt ? ys.map((_, i) => { let s = 0, c = 0; for (let k = -3; k <= 3; k++) { const j = i + k; if (j >= 0 && j < n) { s += ys[j]; c++; } } return s / c; }) : ys;
  for (let i = 0; i < n; i++) {
    const yy = yAt ? ysm[i] + y : y;
    pos.push(L[i][0], yy, L[i][1], L[i][2], yy, L[i][3]);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const m = buildMesh("ribbon", scene, pos, idx);
  m.setVerticesData("uv", new Float32Array(uv));
  m.material = mat;
  return m;
}

/** Disco (CircleGeometry rotada a horizontal) con escala elíptica; si uvScale se escala el UV. */
function disc(scene: GameContext["scene"], seg: number, mat: PBRMaterial, rx: number, rz: number, rot: number, uvScale?: [number, number]): Mesh {
  const pos = [0, 0, 0], uv = [0.5, 0.5], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(c, 0, -s); // rotateX(-90°): (x,y)->(x,0,-y)
    uv.push((c + 1) / 2, (s + 1) / 2);
    if (i < seg) idx.push(0, i + 1, i + 2);
  }
  const m = buildMesh("disc", scene, pos, idx, { normals: new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)) });
  if (uvScale) for (let i = 0; i < uv.length; i += 2) { uv[i] *= uvScale[0]; uv[i + 1] *= uvScale[1]; }
  m.setVerticesData("uv", new Float32Array(uv));
  m.scaling.set(rx, 1, rz);
  m.rotation.y = rot;
  m.material = mat;
  return m;
}

/** Ríos, lagunas y bancos de arena. Espera al terreno (para ajustar la altura de las lagunas). */
export function setupWater(ctx: GameContext): void {
  const world = ctx.world;
  if (!world.rivers && !world.lagoons) return;
  const build = (): void => {
    const scene = ctx.scene, W = waterData(ctx), rnd = mulberry32(9);
    const root = new TransformNode("water", scene);
    const owned: { dispose(): void }[] = [root];
    const forest = !!world.forest;
    // Mundo de Blender: el terreno no es plano, así que los cauces se apoyan en él (yAt) y las barras de arena ya vienen en el GLB.
    const blender = usaMundoBlender(ctx.worldKey) && !!world.terrain;
    const yAt = blender ? (x: number, z: number): number => ctx.terrain.groundY(x, z) : undefined;
    const SCW = forest ? 4 : 1;
    const { c, g } = newCanvas(256 * SCW, 64 * SCW);
    const P: Record<string, string> = Object.assign({ edge: "#c9d2d4", mid: "#a4b6c1", center: "#8fa7b8", sA: "rgba(244,205,208,.55)", sB: "rgba(255,255,255,.35)" }, (world.waterPal || {}) as Record<string, string>);
    const gr = g.createLinearGradient(0, 0, 0, 64 * SCW);
    gr.addColorStop(0, P.edge); gr.addColorStop(0.22, P.mid); gr.addColorStop(0.5, P.center); gr.addColorStop(0.78, P.mid); gr.addColorStop(1, P.edge);
    g.fillStyle = gr; g.fillRect(0, 0, 256 * SCW, 64 * SCW);
    for (let i = 0; i < 70 * SCW * SCW; i++) {
      const x = rnd() * 256 * SCW, y = (4 + rnd() * 56) * SCW, l = (14 + rnd() * 60) * SCW;
      g.globalAlpha = blender ? 0.7 : 1;
      g.strokeStyle = rnd() < 0.55 ? P.sA : P.sB; g.lineWidth = (1 + rnd() * 1.6) * (SCW > 1 ? 1.4 : 1);
      for (const ox of [-256 * SCW, 0, 256 * SCW]) { g.beginPath(); g.moveTo(x + ox, y); g.lineTo(x + ox + l, y + (rnd() - 0.5) * 2 * SCW); g.stroke(); }
    }
    g.globalAlpha = 1;
    const tex = canvasTexture(scene, c, { repeat: true, aniso: 8 });
    owned.push(tex);

    const wmat = unlitMaterial("waterMat", scene);
    wmat.albedoTexture = tex; wmat.alpha = 0.94; wmat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    polyOffset(wmat, blender ? -3 : forest ? 0 : -2, blender ? -3 : forest ? -1 : -2);
    // La paleta pasa por el tonemapping y el agua con rayas blancas se lavaba a gris: en mundos de Blender se baja un poco el brillo base.
    const BASE = blender ? 0.62 : 1;
    const bankC: Color3 = linear((world.bankColor as string) || "#b9a67f"), barC: Color3 = linear((world.barColor as string) || "#cdbb94");
    const bmat = litMaterial("bankMat", scene, bankC); polyOffset(bmat, blender ? -2 : -1, blender ? -2 : -1);
    const smat = litMaterial("barMat", scene, barC); polyOffset(smat, -3, -3);
    owned.push(wmat, bmat, smat);
    const add = (m: Mesh): void => { m.parent = root; m.freezeWorldMatrix(); owned.push(m); };

    if (world.terrain) {
      W.lagoons.forEach((l) => {
        if (l.y != null) { l.y0 = l.y; return; }
        let m = -9;
        for (let k = 0; k < 16; k++) m = Math.max(m, ctx.terrain.groundY(l.x + Math.cos((k / 16) * 6.283) * l.rx * 1.2, l.z + Math.sin((k / 16) * 6.283) * l.rz * 1.2));
        l.y0 = m + 0.03;
      });
    }
    const WWm = world.waterW || 1;
    W.rivers.forEach((r, i) => {
      if (!world.noBank) add(ribbon(scene, r.pts, r.w + 3, blender ? 0.07 : 0.03, bmat, i * 1.7, 8, yAt));
      add(ribbon(scene, r.pts, r.w * WWm, blender ? 0.1 : 0.045, wmat, i * 1.7, forest ? 14 : 8, yAt));
    });
    W.lagoons.forEach((l) => {
      const layers: [number, PBRMaterial, number][] = world.noBank ? [[1, wmat, 0.045]] : [[1.18, bmat, 0.03], [1, wmat, 0.045]];
      for (const [k, mat, y] of layers) {
        const m = disc(scene, world.noBank ? 64 : 40, mat, l.rx * k, l.rz * k, l.rot || 0, world.noBank ? [l.rx / 14, l.rz / 14] : undefined);
        m.position.set(l.x, l.y0 !== undefined ? l.y0 + (k === 1 ? 0.015 : 0) : y, l.z);
        add(m);
      }
    });
    if (!blender) W.bars.forEach((b) => { const m = disc(scene, 28, smat, b.rx, b.rz, b.rot || 0); m.position.set(b.x, 0.07, b.z); add(m); });

    // capa de brillo suave que se mueve en sentido contrario
    const { c: c2, g: g2 } = newCanvas(128 * SCW, 64 * SCW), r2 = mulberry32(5);
    for (let i = 0; i < 46 * SCW * SCW; i++) {
      const x = r2() * 128 * SCW, y = (3 + r2() * 58) * SCW, l = (8 + r2() * 30) * SCW;
      g2.strokeStyle = `rgba(255,255,255,${0.35 + r2() * 0.4})`; g2.lineWidth = (1 + r2() * 1.5) * (SCW > 1 ? 1.2 : 1);
      for (const ox of [-128 * SCW, 0, 128 * SCW]) { g2.beginPath(); g2.moveTo(x + ox, y); g2.lineTo(x + ox + l, y + (r2() - 0.5) * 1.5 * SCW); g2.stroke(); }
    }
    const tex2 = canvasTexture(scene, c2, { repeat: true, aniso: 4 });
    const mat2 = unlitMaterial("waterGlow", scene);
    mat2.albedoTexture = tex2; mat2.alpha = forest ? 0.22 : 0.28; mat2.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    mat2.disableDepthWrite = true;
    polyOffset(mat2, blender ? -4 : forest ? 0 : -4, blender ? -4 : forest ? -2 : -4);
    owned.push(tex2, mat2);
    W.rivers.forEach((r, i) => add(ribbon(scene, r.pts, r.w * 0.96 * WWm, blender ? 0.115 : 0.05, mat2, i * 2.3 + 1, 5, yAt)));
    W.lagoons.forEach((l) => {
      const m = disc(scene, 40, mat2, l.rx * 0.97, l.rz * 0.97, l.rot || 0);
      m.position.set(l.x, l.y0 !== undefined ? l.y0 + 0.025 : 0.05, l.z);
      add(m);
    });

    const t1 = tex as Texture, t2 = tex2 as Texture;
    // El agua no recibe luz (material sin iluminación): se oscurece sola con la hora para no brillar de noche.
    const oscuridad: Record<string, number> = { dia: 1, amanecer: 0.8, atardecer: 0.78, noche: 0.3 };
    let k = 1;
    wmat.albedoColor.set(BASE, BASE, BASE);
    ctx.onFrame((dt, t) => {
      const kObj = (oscuridad[ctx.env.mode] ?? 1) * (1 - 0.25 * Math.min(1, ctx.env.rain));
      if (Math.abs(kObj - k) > 0.004) {
        k += (kObj - k) * Math.min(1, dt * 1.5);
        wmat.albedoColor.set(k * BASE, k * BASE, k * BASE);
        mat2.alpha = (forest ? 0.22 : 0.28) * k;
      }
      t1.uOffset -= dt * 0.03;
      t2.uOffset += dt * 0.06;
      t2.vOffset = Math.sin(t * 0.4) * 0.06;
    });
    ctx.onDispose(() => { for (const o of owned) o.dispose(); });
  };
  if (world.terrain) ctx.terrain.whenReady(build); else build();
}
