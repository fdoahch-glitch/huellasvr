import { Color3, Mesh, PBRMaterial, Texture, TransformNode } from "@babylonjs/core";
import type { BaseTexture } from "@babylonjs/core";
import type { GameContext } from "../context";
import { parseSun } from "../createContext";
import { CIELO_V0, cieloDe } from "./cielos";
import { GlslPlugin } from "./plugin";
import { buildMesh, canvasTexture, loadTexture, mulberry32, newCanvas } from "./util";

type Stop = [number, string];

const STOPS: Record<string, Stop[]> = {
  clear: [[0, "#1f5fd0"], [0.22, "#3b86e6"], [0.38, "#7fb4f0"], [0.46, "#cfe2f5"], [0.495, "#f6d8a0"], [0.53, "#f2c27c"], [0.6, "#b8693a"], [1, "#7a3f26"]],
  warm: [[0, "#3f6fc8"], [0.22, "#6f9be0"], [0.36, "#b3b7e2"], [0.45, "#f4b585"], [0.495, "#f9c27a"], [0.53, "#f2b878"], [0.6, "#b8844f"], [1, "#7d5a3c"]],
  haze: [[0, "#b7bfca"], [0.25, "#d2d5d6"], [0.4, "#e8e3d1"], [0.495, "#f3e5c0"], [0.53, "#efe0bd"], [0.6, "#b4a58c"], [1, "#7d7466"]],
  sunset: [[0, "#7b78b4"], [0.22, "#a59ac6"], [0.36, "#cfa7bb"], [0.45, "#f0b39d"], [0.495, "#f8c99a"], [0.53, "#f4cfa6"], [0.6, "#b8957f"], [1, "#7d6a63"]],
  default: [[0, "#3f86c9"], [0.38, "#8fc3e8"], [0.5, "#e6efe6"], [0.56, "#f1dcb0"], [1, "#8aa07a"]]
};

interface Puff { dx: number; dy: number; rx: number; ry: number; c: string }

/** Pinta el degradé del cielo con sus nubes de atardecer (textura equirectangular 1024x512). */
function paintGradient(kind: string): HTMLCanvasElement {
  const W = 1024, H = 512;
  const { c, g } = newCanvas(W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  (STOPS[kind] || STOPS.default).forEach((s) => gr.addColorStop(s[0], s[1]));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const sun = (gxs: number[], y: number, r: number, stops: Stop[], r0: number): void => {
    for (const gx of gxs) {
      const sg = g.createRadialGradient(gx, H * y, r0, gx, H * y, r);
      stops.forEach((s) => sg.addColorStop(s[0], s[1]));
      g.fillStyle = sg; g.fillRect(0, 0, W, H);
    }
  };
  const draw = (cx: number, cy: number, parts: Puff[], shadow: (q: Puff) => string, blur: number, rot = 0): void => {
    for (const ox of [-W, 0, W]) parts.forEach((q) => {
      g.fillStyle = q.c; g.shadowColor = shadow(q); g.shadowBlur = blur;
      g.beginPath(); g.ellipse(cx + ox + q.dx, cy + q.dy, q.rx, q.ry, rot, 0, 7); g.fill();
    });
  };
  if (kind === "clear") {
    const rnd = mulberry32(57);
    sun([W * 0.12, W * 1.12], 0.47, 230, [[0, "rgba(255,252,230,1)"], [0.12, "rgba(255,240,190,.8)"], [0.4, "rgba(255,225,160,.3)"], [1, "rgba(255,220,150,0)"]], 3);
    for (let i = 0; i < 34; i++) {
      const cx = rnd() * W, cy = 28 + rnd() * 170, w = 60 + rnd() * 120, parts: Puff[] = [];
      for (let k = 0; k < 4; k++) parts.push({ dx: (rnd() - 0.5) * w * 1.4, dy: (rnd() - 0.5) * 8, rx: w * (0.3 + rnd() * 0.5), ry: 2.5 + rnd() * 4, c: `rgba(255,255,255,${0.55 + rnd() * 0.3})` });
      draw(cx, cy, parts, () => "rgba(255,255,255,.8)", 6, 0.04);
    }
    g.shadowBlur = 0;
  }
  if (kind === "warm") {
    const rnd = mulberry32(41);
    sun([W * 0.1, W * 1.1], 0.48, 210, [[0, "rgba(255,236,170,.95)"], [0.3, "rgba(255,200,120,.55)"], [1, "rgba(255,190,120,0)"]], 4);
    for (let i = 0; i < 24; i++) {
      const cx = rnd() * W, cy = 35 + rnd() * 165, w = 40 + rnd() * 90, parts: Puff[] = [];
      for (let k = 0; k < 6; k++) parts.push({ dx: (rnd() - 0.5) * w * 1.6, dy: (rnd() - 0.6) * 14, rx: w * (0.25 + rnd() * 0.3), ry: 8 + rnd() * 12, c: rnd() < 0.6 ? "rgba(255,214,172,.9)" : "rgba(255,236,216,.85)" });
      draw(cx, cy, parts, () => "rgba(255,190,140,.8)", 5);
    }
    g.shadowBlur = 0;
  }
  if (kind === "haze") {
    const rnd = mulberry32(33);
    sun([W * 0.6], 0.47, 230, [[0, "rgba(255,243,196,.85)"], [1, "rgba(255,240,190,0)"]], 6);
    for (let i = 0; i < 26; i++) {
      const cx = rnd() * W, cy = 40 + rnd() * 170, w = 90 + rnd() * 200, h = 5 + rnd() * 11, parts: Puff[] = [];
      for (let k = 0; k < 5; k++) parts.push({ dx: (rnd() - 0.5) * w, dy: (rnd() - 0.5) * h, rx: w * (0.3 + rnd() * 0.4), ry: h * (0.5 + rnd() * 0.6), c: `rgba(${(244 + rnd() * 11) | 0},${(240 + rnd() * 14) | 0},${(228 + rnd() * 20) | 0},${0.3 + rnd() * 0.2})` });
      draw(cx, cy, parts, (q) => q.c, 14);
    }
    g.shadowBlur = 0;
  }
  if (kind === "sunset") {
    const rnd = mulberry32(21);
    sun([W * 0.62], 0.49, 190, [[0, "rgba(255,214,150,.9)"], [1, "rgba(255,190,140,0)"]], 6);
    for (let i = 0; i < 30; i++) {
      const cx = rnd() * W, cy = 40 + rnd() * 175, w = 60 + rnd() * 170, h = 10 + rnd() * 20, pink = rnd() < 0.6, parts: Puff[] = [];
      for (let k = 0; k < 6; k++) parts.push({ dx: (rnd() - 0.5) * w * 0.9, dy: (rnd() - 0.5) * h, rx: w * (0.3 + rnd() * 0.4), ry: h * (0.5 + rnd() * 0.6), c: pink ? `rgba(${(222 + rnd() * 20) | 0},${(150 + rnd() * 30) | 0},${(160 + rnd() * 25) | 0},.38)` : `rgba(255,${(222 + rnd() * 20) | 0},${(210 + rnd() * 20) | 0},.3)` });
      draw(cx, cy, parts, (q) => q.c, 16);
    }
    g.shadowBlur = 0;
  }
  return c;
}

/** Esfera interior (a-sky: radio R, 64x32 segmentos, escala -1 1 1), con el mismo mapeo UV equirectangular. */
function domeGeometry(scene: GameContext["scene"], R: number): Mesh {
  const W = 64, Hs = 32, pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  for (let iy = 0; iy <= Hs; iy++) for (let ix = 0; ix <= W; ix++) {
    const u = ix / W, v = iy / Hs, ph = u * Math.PI * 2, th = v * Math.PI;
    const x = R * Math.cos(ph) * Math.sin(th), y = R * Math.cos(th), z = R * Math.sin(ph) * Math.sin(th);
    pos.push(x, y, z); uv.push(u, 1 - v); nor.push(-x / R, -y / R, -z / R);
  }
  for (let iy = 0; iy < Hs; iy++) for (let ix = 0; ix < W; ix++) {
    const a = ix + (W + 1) * iy, b = ix + (W + 1) * (iy + 1), c = ix + 1 + (W + 1) * (iy + 1), d = ix + 1 + (W + 1) * iy;
    if (iy !== 0) idx.push(a, d, b);
    if (iy !== Hs - 1) idx.push(b, d, c);
  }
  const m = buildMesh("skyDome", scene, pos, idx, { normals: new Float32Array(nor) });
  const uvs = new Float32Array(uv);
  m.setVerticesData("uv", uvs);
  return m;
}

/** Cielo: degradé + nubes (o el panorama del mundo) sobre una cúpula. Expone ctx.sky. */
export async function setupSky(ctx: GameContext): Promise<void> {
  const world = ctx.world, scene = ctx.scene;
  const root = new TransformNode("skyRoot", scene);
  const dome = domeGeometry(scene, world.sky3d ? 330 : 280);
  dome.parent = root;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.alwaysSelectAsActiveMesh = true;
  dome.rotation.y = ((world.panoRot || 0) * Math.PI) / 180;

  const mat = new PBRMaterial("skyMat", scene);
  mat.unlit = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  dome.material = mat;

  // Cielo fotográfico: se gira para que su sol quede donde está la luz del mundo, y la imagen cubre solo el hemisferio de arriba.
  const foto = cieloDe(ctx);
  if (foto) {
    const s = parseSun(world.sun.pos);
    dome.rotation.y = foto.u * Math.PI * 2 - Math.atan2(s.z, s.x);
    const uv = dome.getVerticesData("uv")!;
    for (let i = 1; i < uv.length; i += 2) uv[i] = Math.max(0.002, CIELO_V0 + (uv[i] - 0.5) * 2 * (1 - CIELO_V0));
    dome.setVerticesData("uv", uv);
  }

  const kind = world.sky || "default";
  const grad = canvasTexture(scene, paintGradient(kind));
  mat.albedoTexture = grad;
  let pano: Texture | null = null;

  const tint = world.skyTint || [1, 1, 1];
  let cur: [number, number, number] = [1, 1, 1];
  const apply = (): void => { mat.albedoColor = new Color3(cur[0] * tint[0], cur[1] * tint[1], cur[2] * tint[2]); };
  apply();

  // Variante "agua animada": sólo para panoramas planos (no 3D); ondula la zona azul de la mitad inferior.
  if (world.panorama && !world.sky3d) {
    const p = new GlslPlugin(mat, {
      name: "SkyWater",
      uniforms: { uT: "float" },
      fragment: {
        CUSTOM_FRAGMENT_UPDATE_ALPHA: `
          vec3 c0 = texture2D(albedoSampler, vAlbedoUV).rgb;
          float wm = smoothstep(0.0, 0.07, c0.b - c0.r * 1.05) * step(vAlbedoUV.y, 0.5);
          vec2 uvd = vAlbedoUV + vec2(sin(vAlbedoUV.y * 900.0 + uT * 1.6) * 0.0007 + sin(vAlbedoUV.x * 640.0 + uT) * 0.0003, cos(vAlbedoUV.x * 520.0 + uT * 1.3) * 0.0005) * wm;
          vec3 c1 = texture2D(albedoSampler, uvd).rgb;
          c1 += wm * 0.22 * pow(max(0.0, sin(vAlbedoUV.x * 1700.0 + uT * 2.6) * sin(vAlbedoUV.y * 1500.0 - uT * 1.9)), 14.0);
          #ifdef GAMMAALBEDO
          c1 = toLinearSpace(c1);
#endif
          surfaceAlbedo = vAlbedoColor.rgb * c1;`
      }
    });
    ctx.onFrame((_dt, t) => p.set("uT", t));
  }

  ctx.sky = {
    dome,
    setTint(rgb) { cur = rgb; apply(); },
    setStars() { /* las estrellas las dibuja el módulo día/noche */ }
  };

  if (world.panorama) {
    try {
      const t = await loadTexture(scene, ctx.asset(foto?.img ?? world.panorama), { srgb: false, aniso: 4 });
      t.vOffset = foto ? 0 : world.panoShift || 0;
      pano = t;
      mat.albedoTexture = t as BaseTexture;
      grad.dispose();
    } catch (e) {
      console.warn("Panorama no disponible, se usa el degradé:", e);
    }
  }
  ctx.onDispose(() => { dome.dispose(false, true); pano?.dispose(); root.dispose(); });
}
