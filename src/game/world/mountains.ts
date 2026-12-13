import { Color3, Sprite, SpriteManager, Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { GlslPlugin } from "./plugin";
import { buildMesh, canvasTexture, computeNormals, linear, litMaterial, newCanvas } from "./util";

interface Band extends Array<number> { 0: number; 1: number; 2: number }
interface Volc { ang: number; d: number; h: number; rad: number; smoke: number; col: string }
interface Mtn {
  bands: Band[]; strata?: string[]; forest: string; forestH: number; forestF?: number; rock: string; rock2?: string;
  snow: number; haze: string; seed: number; open?: { ang: number; w: number; k: number[] }; volcano?: Volc;
}

/** Tabla MTN del original, indexada por world.forest. */
export const MTN: Record<string, Mtn> = {
  atacamatitan: { bands: [[150, 205, 26], [205, 262, 58], [258, 318, 100]], strata: ["#b5654a", "#c98a5c", "#9c5a5a", "#d9b48a", "#8e4f45", "#c47a52", "#a86a58"], forest: "#7a7040", forestH: 5, rock: "#8a6a5a", snow: 0, haze: "#e6d6c2", seed: 11 },
  arackar: { bands: [[150, 205, 22], [205, 262, 44], [258, 318, 74]], strata: ["#dccdb2", "#c6ae8c", "#e8dec8", "#8c7d6c", "#bfa07c", "#5e5650", "#d2c0a0"], forest: "#6c8048", forestH: 10, rock: "#7a7068", snow: 0, haze: "#ecd4b2", seed: 23,
    volcano: { ang: -1.95, d: 245, h: 125, rad: 120, smoke: 0.35, col: "#4c4440" } },
  gonkoken: { bands: [[150, 205, 16], [205, 262, 30], [258, 318, 48]], forest: "#45603a", forestH: 999, forestF: 0.8, rock: "#7a7a70", rock2: "#646a66", snow: 0, haze: "#c9d3d4", open: { ang: -Math.PI / 2, w: 1.0, k: [1, 1, 1] }, seed: 37 },
  stegouros: { bands: [[150, 205, 28], [205, 262, 40], [258, 318, 58]], forest: "#3f5a34", forestH: 999, forestF: 0.92, rock: "#6a6c60", rock2: "#5a5e56", snow: 0, haze: "#bccab8", seed: 53 },
  aysen: { bands: [[150, 205, 22], [205, 262, 52], [258, 318, 96]], forest: "#6a6e5e", forestH: 999, forestF: 0.3, rock: "#4e4f52", rock2: "#3e4044", snow: 0, haze: "#b4babc", open: { ang: -Math.PI / 2, w: 0.5, k: [1, 0.6, 0] }, seed: 41,
    volcano: { ang: -1.15, d: 250, h: 150, rad: 125, smoke: 1, col: "#3a3634" } }
};

const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Montañas 3D alrededor del mundo, con bruma y grano en el shader, y humo del volcán. */
export function setupMountains(ctx: GameContext): void {
  const M = MTN[ctx.world.forest as string];
  if (!M) return;
  const scene = ctx.scene;
  const hash = (x: number, y: number): number => { const s = Math.sin(x * 127.1 + y * 311.7 + M.seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x: number, y: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
  };
  const ridged = (x: number, y: number, o: number): number => {
    let s = 0, a = 0.5, f = 1, w = 1;
    for (let i = 0; i < o; i++) { let n = 1 - Math.abs(vn(x * f, y * f) * 2 - 1); n *= n; s += n * a * w; w = Math.min(1, n * 2); f *= 2.03; a *= 0.5; }
    return s;
  };
  const fbm = (x: number, y: number, o: number): number => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += vn(x * f, y * f) * a; f *= 2.1; a *= 0.5; } return s; };

  const hi = ctx.quality.k >= 0.6;
  const NA = hi ? 520 : 300, NR = hi ? 64 : 40, R0 = 136, R1 = 320;
  const pos = new Float32Array((NA + 1) * NR * 3), col: number[] = new Array((NA + 1) * NR * 3), H = new Float32Array((NA + 1) * NR);
  let maxH = 0;
  for (let j = 0; j < NR; j++) {
    const tr = j / (NR - 1), r = R0 + (R1 - R0) * Math.pow(tr, 0.85);
    for (let i = 0; i <= NA; i++) {
      const th = (i / NA) * Math.PI * 2, x = Math.cos(th) * r, z = Math.sin(th) * r, k = j * (NA + 1) + i;
      let h = -12 + 14 * ss(R0, 150, r);
      M.bands.forEach((b, bi) => {
        const mid = (b[0] + b[1]) / 2, half = (b[1] - b[0]) / 2, prof = Math.max(0, 1 - Math.pow((r - mid) / (half * 1.25), 2));
        const sc = 0.009 + bi * 0.0015, n = ridged(x * sc + bi * 17, z * sc - bi * 9, 5), big = fbm(x * 0.004 + bi * 3, z * 0.004, 2);
        let amp = b[2] * (0.55 + 1.0 * big) * n * prof * 1.55;
        if (M.open) { const d = Math.atan2(Math.sin(th - M.open.ang), Math.cos(th - M.open.ang)); amp *= 1 - M.open.k[bi] * Math.exp(-Math.pow(d / M.open.w, 2)); }
        h = Math.max(h, h * 0.4 + amp);
      });
      h = h > 0 ? 118 * Math.tanh(h / 118) : h;
      if (M.volcano) {
        const V = M.volcano, vx = Math.cos(V.ang) * V.d, vz = Math.sin(V.ang) * V.d, dd = Math.hypot(x - vx, z - vz);
        if (dd < V.rad) {
          let c = V.h * Math.pow(1 - dd / V.rad, 1.2) * (0.92 + 0.16 * fbm(x * 0.05, z * 0.05, 2));
          if (dd < V.rad * 0.09) c -= (V.rad * 0.09 - dd) * 0.8;
          h = Math.max(h, c);
        }
      }
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; H[k] = h; maxH = Math.max(maxH, h);
    }
  }
  const idx = new Uint32Array((NR - 1) * NA * 6);
  let q = 0;
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) {
    const a = j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
  }
  const nrm = computeNormals(pos, idx);
  const cS = M.strata ? M.strata.map(linear) : null;
  const cF = linear(M.forest), cR = linear(M.rock), cR2 = linear(M.rock2 || M.rock), cSn = linear("#f4f6f8");
  for (let k = 0; k < H.length; k++) {
    const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2], ny = nrm[k * 3 + 1], hn = y / maxH, slope = 1 - ny, n1 = fbm(x * 0.05, z * 0.05, 3), n2 = vn(x * 0.3, z * 0.3);
    let C: Color3;
    if (cS) {
      const si = Math.floor(y * 0.22 + n1 * 3.2 + x * 0.004) % cS.length;
      C = Color3.Lerp(cS[(si + cS.length) % cS.length], cR, slope * 0.5);
      const fz = (1 - ss(M.forestH * 0.5, M.forestH, y + n1 * 8)) * (1 - ss(0.35, 0.7, slope));
      C = Color3.Lerp(C, cF, fz * 0.85);
    } else {
      C = Color3.Lerp(cF, Color3.Lerp(cR, cR2, n2), ss((M.forestF ?? 0) - 0.1, (M.forestF ?? 0) + 0.12, hn + (n1 - 0.5) * 0.25 + slope * 0.25));
      if (M.snow) C = Color3.Lerp(C, cSn, ss(M.snow, M.snow + 0.08, hn + (n1 - 0.5) * 0.18) * (1 - ss(0.45, 0.75, slope)));
    }
    if (M.volcano) {
      const V = M.volcano, dd = Math.hypot(x - Math.cos(V.ang) * V.d, z - Math.sin(V.ang) * V.d), vw = 1 - ss(V.rad * 0.45, V.rad * 0.95, dd);
      if (vw > 0) C = Color3.Lerp(C, linear(V.col), vw * 0.9);
    }
    const sh = 0.85 + 0.3 * n2;
    col[k * 3] = C.r * sh; col[k * 3 + 1] = C.g * sh; col[k * 3 + 2] = C.b * sh;
  }

  const mesh = buildMesh("mountains", scene, pos, idx, { normals: nrm, colors3: col });
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.freezeWorldMatrix();
  const mat = litMaterial("mountainMat", scene, Color3.White());
  mat.fogEnabled = false;
  mesh.material = mat;

  const plugin = new GlslPlugin(mat, {
    name: "HpMountain",
    uniforms: { uHaze: "vec3" },
    fragment: {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        float gr = vn2(vPositionW.xz * 0.9 + vPositionW.y * 0.4) * 0.5 + vn2(vPositionW.xz * 3.1 - vPositionW.y) * 0.3 + vn2(vPositionW.xz * 0.15) * 0.2;
        finalColor.rgb *= 0.82 + 0.36 * gr;
        float hzd = length(vPositionW.xz - vEyePosition.xz);
        float hz = 0.10 + 0.42 * smoothstep(150.0, 330.0, hzd);
        hz *= 1.0 - 0.3 * smoothstep(30.0, 200.0, vPositionW.y);
        finalColor.rgb = mix(finalColor.rgb, uHaze, hz);`
    }
  });
  const hazeC = linear(M.haze);
  const updHaze = (): void => {
    const f = Color3.Lerp(scene.fogColor, hazeC, ctx.env.mode === "dia" ? 0.55 : 0.15);
    plugin.set("uHaze", f.r, f.g, f.b);
  };
  updHaze();

  let sprites: Sprite[] = [];
  const owned: { dispose(): void }[] = [mesh, mat];
  let top: Vector3 | null = null;
  if (M.volcano && M.volcano.smoke) {
    const V = M.volcano;
    const { c, g } = newCanvas(64, 64);
    const rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    rg.addColorStop(0, "rgba(120,116,112,.9)"); rg.addColorStop(0.6, "rgba(110,106,104,.45)"); rg.addColorStop(1, "rgba(100,100,100,0)");
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const tex = canvasTexture(scene, c, { mipmaps: false });
    const mgr = new SpriteManager("mtnSmoke", "", 18, 64, scene);
    mgr.texture = tex; mgr.fogEnabled = false; mgr.disableDepthWrite = true;
    owned.push(mgr, tex);
    top = new Vector3(Math.cos(V.ang) * V.d, V.h * 0.82, Math.sin(V.ang) * V.d);
    sprites = Array.from({ length: 18 }, (_, i) => { const s = new Sprite("smoke", mgr); s.isPickable = false; s.color.a = 0; (s as Sprite & { _t: number })._t = i / 18; return s; });
  }

  let acc = 0;
  ctx.onFrame((dt) => {
    acc += dt;
    if (acc < 0.033) return; // humo y bruma a 30 Hz
    const d = acc; acc = 0;
    if (top && M.volcano) {
      const V = M.volcano;
      sprites.forEach((sp, i) => {
        const s = sp as Sprite & { _t: number };
        s._t = (s._t + d / 40) % 1;
        const t = s._t;
        sp.position.set(top!.x + t * 70 + Math.sin(i) * 6, top!.y + t * 110 * V.smoke + 6, top!.z + Math.cos(i * 1.7) * 6);
        const sc = (18 + t * 70) * (0.6 + 0.4 * V.smoke);
        sp.width = sc; sp.height = sc;
        sp.color.a = Math.min(1, t * 6) * (1 - t) * 0.75 * V.smoke;
      });
    }
    updHaze();
  });
  ctx.onDispose(() => { for (const o of owned) o.dispose(); });
}
