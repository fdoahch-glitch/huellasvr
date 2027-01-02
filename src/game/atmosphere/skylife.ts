import type { Mesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { cieloDe } from "../world/cielos";
import { atmosState, canvasTexture, domeBand, makeCanvas, mulberry32, unlitMaterial } from "./state";

/** Nubes que se mueven (capa pintada + dos capas con volumen). Pterosaurios: desactivados como en el original (n = 0). */
export async function setupSkyLife(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const st = atmosState(ctx);
  // El cielo fotográfico ya trae sus nubes; con lluvia, los nubarrones los pone weather.ts.
  if (cieloDe(ctx)) { ctx.onFrame((_dt, t) => { ctx.env.wind = t; }); return; }
  const rnd = mulberry32(77);
  const timers: number[] = [];

  // capa fina de manchas suaves
  const { c, g } = makeCanvas(2048, 256);
  for (let i = 0; i < 34; i++) {
    const cx = rnd() * 2048, cy = 40 + rnd() * 170, w = 120 + rnd() * 260, h = 12 + rnd() * 26;
    for (const ox of [-2048, 0, 2048]) {
      for (let k = 0; k < 6; k++) {
        const px = cx + ox + (rnd() - 0.5) * w, py = cy + (rnd() - 0.5) * h, r = w * (0.2 + rnd() * 0.25);
        const gr = g.createRadialGradient(px, py, 1, px, py, r);
        gr.addColorStop(0, "rgba(255,255,255,.55)");
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.save();
        g.translate(px, py);
        g.scale(1, (h / w) * 2.2);
        g.translate(-px, -py);
        g.beginPath();
        g.arc(px, py, r, 0, 7);
        g.fill();
        g.restore();
      }
    }
  }
  const addLayer = (mesh: Mesh, op: number, alphaIndex: number): Mesh => {
    mesh.material!.alpha = op;
    mesh.alphaIndex = alphaIndex;
    st.clouds.push({ mesh, base: op });
    return mesh;
  };
  const tex0 = canvasTexture(ctx.scene, "cloudsTex0", c);
  const mat0 = unlitMaterial(ctx, "cloudsMat0", tex0);
  mat0.disableDepthWrite = true;
  const cl = domeBand("clouds0", ctx.scene, ctx.world.sky3d ? 326 : 262, 0.12, 0.46, 48, 16);
  cl.material = mat0;
  addLayer(cl, 0.5, -5);
  const layers: Mesh[] = [cl];

  // dos capas con volumen (luz arriba, sombra abajo) que avanzan a distinta velocidad
  const mkClouds = (seed: number, cover: number, gx: number, rad: number, op: number, th0: number, th1: number): Mesh => {
    const W = 512, H = 128;
    const { c: c2, g: x2 } = makeCanvas(W, H);
    const im = x2.createImageData(W, H);
    const r2 = mulberry32(seed);
    const lat: number[][] = [];
    const GX = gx, GY = 6;
    for (let o = 0; o < 5; o++) {
      const L: number[] = [];
      for (let i = 0; i < (GX << o) * ((GY << o) + 1); i++) L.push(r2());
      lat.push(L);
    }
    const nz = (u: number, v: number, o: number): number => {
      const nx = GX << o, ny = GY << o, X = u * nx, Y = v * ny, xi = Math.floor(X), yi = Math.min(ny - 1, Math.floor(Y));
      const fx = X - xi, fy = Y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), L = lat[o];
      const gg = (i: number, j: number): number => L[j * nx + (((i % nx) + nx) % nx)];
      return (gg(xi, yi) * (1 - sx) + gg(xi + 1, yi) * sx) * (1 - sy) + (gg(xi, yi + 1) * (1 - sx) + gg(xi + 1, yi + 1) * sx) * sy;
    };
    const fb = (u: number, v: number): number => {
      let a = 0, amp = 0.55, tot = 0;
      for (let o = 0; o < 5; o++) { a += nz(u, v, o) * amp; tot += amp; amp *= 0.5; }
      return a / tot;
    };
    for (let j = 0; j < H; j++) {
      const v = j / H, edge = Math.sin(Math.min(1, v * 1.05) * Math.PI) ** 0.7;
      for (let i = 0; i < W; i++) {
        const u = i / W, d = fb(u, v) * edge, dl = fb(u, Math.max(0, v - 0.04)) * edge;
        const a = Math.min(1, Math.max(0, (d - cover) / 0.16));
        const lit = Math.min(1, Math.max(0, 0.55 + (d - dl) * -14 + (v < 0.5 ? 0.1 : -0.1)));
        const k = (j * W + i) * 4;
        im.data[k] = 150 + 105 * lit;
        im.data[k + 1] = 162 + 93 * lit;
        im.data[k + 2] = 186 + 69 * lit;
        im.data[k + 3] = a * 255;
      }
    }
    x2.putImageData(im, 0, 0);
    const t2 = canvasTexture(ctx.scene, `cloudsTex${seed}`, c2);
    t2.anisotropicFilteringLevel = 4;
    const m = unlitMaterial(ctx, `cloudsMat${seed}`, t2);
    m.disableDepthWrite = true;
    const mesh = domeBand(`clouds${seed}`, ctx.scene, rad, th0, th1, 64, 20);
    mesh.material = m;
    layers.push(mesh);
    return addLayer(mesh, op, -4);
  };
  const cv = ({ clear: 0.56, warm: 0.5, haze: 0.4, sunset: 0.44, day: 0.46 } as Record<string, number>)[ctx.world.sky ?? ""] ?? 0.46;
  let c1: Mesh | null = null, c2: Mesh | null = null;
  timers.push(window.setTimeout(() => {
    c1 = mkClouds(31, cv, 5, 322, 0.85, 0.16, 0.47);
    timers.push(window.setTimeout(() => { c2 = mkClouds(77, cv + 0.05, 8, 316, 0.6, 0.1, 0.42); }, 600));
  }, 2500));

  ctx.onFrame((dt, t) => {
    cl.rotation.y += dt * 0.004;
    if (c1) c1.rotation.y += dt * 0.012;
    if (c2) c2.rotation.y -= dt * 0.007;
    ctx.env.wind = t;
  });

  ctx.onDispose(() => {
    for (const id of timers) clearTimeout(id);
    for (const m of layers) {
      m.material?.getActiveTextures().forEach((tx) => tx.dispose());
      m.material?.dispose();
      m.dispose();
    }
    st.clouds.length = 0;
  });
}
