import { Mesh, PBRMaterial, RawTexture, Texture, TransformNode, Vector3 } from "@babylonjs/core";
import type { Color3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { buildMesh, canvasTexture, linear, mulberry32, newCanvas, polyOffset, unlitMaterial, litMaterial, usaMundoBlender } from "./util";
import { hyp } from "./hyp";
import { GlslPlugin } from "./plugin";
import { cieloDe } from "./cielos";
import { parseSun } from "../createContext";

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

    // Una sola capa: la ondulación, el reflejo del cielo y el brillo del sol se calculan en el mismo material (antes se dibujaba otra
    // superficie transparente encima, o sea el doble de relleno). El reflejo lee la copia chica del cielo del mundo: no se dibuja la escena dos veces.
    const agua = aguaViva(ctx, wmat, forest ? 0.9 : 1, owned);

    const t1 = tex as Texture;
    // El agua no recibe luz (material sin iluminación): se oscurece sola con la hora para no brillar de noche.
    const oscuridad: Record<string, number> = { dia: 1, amanecer: 0.8, atardecer: 0.78, noche: 0.3 };
    let k = 1;
    wmat.albedoColor.set(BASE, BASE, BASE);
    ctx.onFrame((dt, t) => {
      const kObj = (oscuridad[ctx.env.mode] ?? 1) * (1 - 0.25 * Math.min(1, ctx.env.rain));
      if (Math.abs(kObj - k) > 0.004) {
        k += (kObj - k) * Math.min(1, dt * 1.5);
        wmat.albedoColor.set(k * BASE, k * BASE, k * BASE);
      }
      t1.uOffset -= dt * 0.03;
      agua.set("uAgua", t, k, 1 + 1.6 * Math.min(1, ctx.env.rain), agua.textures.get("sCielo") ? 1 : 0);
    });
    ctx.onDispose(() => { for (const o of owned) o.dispose(); });
  };
  if (world.terrain) ctx.terrain.whenReady(build); else build();
}

/** Mapa de ondas repetible (256×256): RG = pendiente. Suma de olas con frecuencias enteras, así calza en los bordes. */
function mapaOndas(scene: GameContext["scene"]): Texture {
  const T = 256, px = new Uint8Array(T * T * 4), rnd = mulberry32(41), olas: [number, number, number, number][] = [];
  for (let i = 0; i < 26; i++) { const k = 2 + Math.floor(rnd() * 17), a = rnd() * 6.283; olas.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), rnd() * 6.283, 1 / (1 + k * 0.35)]); }
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    let gx = 0, gy = 0;
    for (const [kx, ky, f, am] of olas) { const c = Math.cos(((kx * x + ky * y) / T) * 6.28318 + f) * am, l = Math.hypot(kx, ky) || 1; gx += (c * kx) / l; gy += (c * ky) / l; }
    const o = (y * T + x) * 4;
    px[o] = Math.max(0, Math.min(255, 128 + gx * 34)); px[o + 1] = Math.max(0, Math.min(255, 128 + gy * 34)); px[o + 2] = 255; px[o + 3] = 255;
  }
  const t = RawTexture.CreateRGBATexture(px, T, T, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  return t;
}

function aguaViva(ctx: GameContext, mat: PBRMaterial, fuerza: number, owned: { dispose(): void }[]): GlslPlugin {
  const ondas = mapaOndas(ctx.scene), foto = cieloDe(ctx), s = parseSun(ctx.world.sun.pos).normalize();
  owned.push(ondas);
  const p = new GlslPlugin(mat, {
    name: "AguaViva",
    uniforms: { uAgua: "vec4", uSolAgua: "vec4" },
    samplers: ["sOndas", "sCielo"],
    fragment: {
      CUSTOM_FRAGMENT_DEFINITIONS: "uniform sampler2D sOndas;\nuniform sampler2D sCielo;",
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        vec3 aV = vEyePosition.xyz - vPositionW;
        float aD = length(aV); aV /= aD;
        vec2 aO = texture2D(sOndas, vPositionW.xz * 0.21 + uAgua.x * vec2(0.021, 0.012)).rg + texture2D(sOndas, vPositionW.zx * 0.083 - uAgua.x * vec2(0.009, 0.014)).rg - 1.0;
        vec3 aN = normalize(vec3(aO.x * 0.16 * uAgua.z, 1.0, aO.y * 0.16 * uAgua.z));
        float aC = max(dot(aN, aV), 0.0), aF = 0.03 + 0.97 * pow(1.0 - aC, 5.0);
        vec3 aR = reflect(-aV, aN); aR.y = abs(aR.y) * 0.85 + 0.14;   // mira un poco más arriba del horizonte: lo más blanco del cielo no cubre todo el río
        vec3 aCielo = toLinearSpace(texture2DLodEXT(sCielo, vec2(fract((atan(aR.z, aR.x) + uSolAgua.w) * 0.159155), 0.5 + asin(min(aR.y, 1.0)) * 0.318310), 0.0).rgb) * uAgua.y * (0.5 + aO.y * 0.3);
        surfaceAlbedo = mix(surfaceAlbedo * (0.82 + aO.x * 0.5), aCielo, clamp(aF * uAgua.w * ${fuerza.toFixed(2)}, 0.0, 0.74));
        float aB = max(dot(aR, uSolAgua.xyz), 0.0);
        surfaceAlbedo += vec3(1.0, 0.94, 0.82) * pow(aB, 220.0) * 1.6 * uAgua.y * uAgua.w;
        alpha = mix(alpha, 1.0, aF);`
    }
  });
  p.textures.set("sOndas", ondas);
  p.set("uAgua", 0, 1, 1, 0);
  p.set("uSolAgua", s.x, s.y, s.z, foto ? foto.u * Math.PI * 2 - Math.atan2(s.z, s.x) : 0);
  const cielo = new Texture(ctx.asset(foto?.env ?? ctx.world.panorama ?? ""), ctx.scene, { noMipmap: true, invertY: true, samplingMode: Texture.BILINEAR_SAMPLINGMODE });
  cielo.wrapU = Texture.WRAP_ADDRESSMODE; cielo.wrapV = Texture.CLAMP_ADDRESSMODE;
  owned.push(cielo);
  p.textures.set("sCielo", cielo);
  return p;
}
