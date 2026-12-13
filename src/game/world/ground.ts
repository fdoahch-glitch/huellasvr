import { Color3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { addCloudShadow, cloudShadowEnabled } from "./terrain";
import { buildMesh, canvasTexture, linear, litMaterial, mulberry32, newCanvas } from "./util";

type Ground = { vc?: boolean; plain?: boolean; gray?: boolean; colors?: Record<string, string>; mudRange?: number; mudStrength?: number };

/** Suelo de respaldo cuando el mundo no tiene terreno de maqueta (plano con vertex colors o disco). */
export function setupGround(ctx: GameContext): void {
  const world = ctx.world;
  if (world.terrain) return;
  const G = ((world as { ground?: Ground }).ground || {}) as Ground, rnd = mulberry32(3);
  const { c, g } = newCanvas(256, 256);
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  let colors3: number[] | undefined, repeat = 70;
  const arc = (x: number, y: number, r: number): void => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

  if (G.vc) {
    repeat = 90;
    g.fillStyle = "#efefef"; g.fillRect(0, 0, 256, 256);
    if (G.plain) {
      for (let i = 0; i < 1800; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.05 + rnd() * 0.07})` : `rgba(60,40,20,${0.05 + rnd() * 0.07})`; arc(rnd() * 256, rnd() * 256, 1 + rnd() * 3); }
    } else if (G.gray) {
      for (let i = 0; i < 900; i++) { const v = (90 + rnd() * 110) | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 8},.28)`; arc(rnd() * 256, rnd() * 256, 1 + rnd() * 3.5); }
      for (let i = 0; i < 420; i++) {
        const v = (70 + rnd() * 120) | 0, x = rnd() * 256, y = rnd() * 256;
        g.fillStyle = `rgba(${v},${v - 2},${v - 6},.7)`; g.beginPath(); g.ellipse(x, y, 1.4 + rnd() * 2.6, 1 + rnd() * 1.8, rnd() * 3, 0, 7); g.fill();
        g.strokeStyle = "rgba(40,38,34,.25)"; g.lineWidth = 0.6; g.stroke();
      }
    } else {
      for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${(60 + rnd() * 80) | 0},${(80 + rnd() * 60) | 0},${(40 + rnd() * 50) | 0},.16)`; arc(rnd() * 256, rnd() * 256, 2 + rnd() * 5); }
      for (let i = 0; i < 1100; i++) {
        g.strokeStyle = `rgba(${(30 + rnd() * 50) | 0},${(70 + rnd() * 70) | 0},30,.35)`; g.lineWidth = 1;
        const x = rnd() * 256, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 6, y - 4 - rnd() * 7); g.stroke();
      }
    }
    // PlaneGeometry(440, 440, 220, 220) rotada a horizontal
    const S = 440, N = 220, cols: number[] = [];
    const GC = G.colors || {}, A = linear(GC.A || "#93c95b"), B = linear(GC.B || "#68a845"), Y = linear(GC.Y || "#b9cc6a"), M = linear(GC.M || "#9a8a5c");
    const mr = G.mudRange || 5, ms = G.mudStrength || 0.4;
    for (let iy = 0; iy <= N; iy++) for (let ix = 0; ix <= N; ix++) {
      const x = -S / 2 + (ix * S) / N, z = -S / 2 + (iy * S) / N;
      pos.push(x, 0, z); uv.push(ix / N, 1 - iy / N);
      const n = 0.5 + (0.5 * (Math.sin(x * 0.043 + 1.3) * Math.cos(z * 0.051) + Math.sin((x + z) * 0.09) * 0.6 + Math.sin(x * 0.17 - z * 0.13) * 0.3)) / 1.9;
      let t = Color3.Lerp(A, B, n);
      const y2 = 0.5 + 0.5 * Math.sin(x * 0.07 - z * 0.05 + 2);
      t = Color3.Lerp(t, Y, Math.max(0, y2 - 0.55) * 1.4);
      const dw = ctx.water.distTo(x, z);
      if (dw < mr) t = Color3.Lerp(t, M, Math.max(0, 1 - Math.max(dw, 0) / mr) * ms);
      const j = 0.93 + 0.14 * rnd();
      cols.push(t.r * j, t.g * j, t.b * j);
    }
    for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
      const a = ix + (N + 1) * iy, b = ix + (N + 1) * (iy + 1), cc = ix + 1 + (N + 1) * (iy + 1), d = ix + 1 + (N + 1) * iy;
      idx.push(a, b, d, b, cc, d);
    }
    colors3 = cols;
  } else {
    g.fillStyle = "#76a05c"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `hsla(${88 + rnd() * 22},${30 + rnd() * 15}%,${36 + rnd() * 16}%,.35)`; arc(rnd() * 256, rnd() * 256, 2 + rnd() * 5); }
    for (let i = 0; i < 900; i++) {
      g.strokeStyle = `hsla(${80 + rnd() * 30},40%,${30 + rnd() * 25}%,.45)`; g.lineWidth = 1;
      const x = rnd() * 256, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, y - 3 - rnd() * 5); g.stroke();
    }
    for (let i = 0; i < 90; i++) { g.fillStyle = `hsla(35,25%,${40 + rnd() * 20}%,.35)`; arc(rnd() * 256, rnd() * 256, 1 + rnd() * 2.5); }
    const R = 160, SEG = 48;
    pos.push(0, 0, 0); uv.push(0.5, 0.5);
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      pos.push(Math.cos(a) * R, 0, -Math.sin(a) * R); uv.push((Math.cos(a) + 1) / 2, (Math.sin(a) + 1) / 2);
      if (i < SEG) idx.push(0, i + 2, i + 1);
    }
  }

  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const mesh = buildMesh("ground", ctx.scene, pos, idx, { normals, colors3 });
  mesh.setVerticesData("uv", new Float32Array(uv));
  const tex = canvasTexture(ctx.scene, c, { repeat: true, aniso: 4 });
  tex.uScale = repeat; tex.vScale = repeat;
  const mat = litMaterial("groundMat", ctx.scene, Color3.White());
  mat.albedoTexture = tex;
  if (cloudShadowEnabled(ctx)) addCloudShadow(mat);
  mesh.material = mat;
  mesh.freezeWorldMatrix();
  ctx.onDispose(() => { mesh.dispose(false, true); tex.dispose(); });
}
