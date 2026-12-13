import { Color3, PBRMaterial, Sprite, SpriteManager, TransformNode } from "@babylonjs/core";
import type { GameContext } from "../context";
import { buildMesh, canvasTexture, linear, newCanvas, unlitMaterial } from "./util";

interface HillCfg { r: number; min: number; max: number; seed: number; color: string; crest?: string }
interface VolcanoCfg { x: number; z: number; r: number; h: number; color: string; top: string }

function colorMat(ctx: GameContext, name: string): PBRMaterial {
  const m = unlitMaterial(name, ctx.scene);
  m.albedoColor = Color3.White();
  return m;
}

/** Cerros lejanos (anillos de silueta con vertex colors) y volcán lejano con humo. */
export function setupHills(ctx: GameContext): void {
  const world = ctx.world as { hills?: HillCfg[]; volcano?: VolcanoCfg };
  const scene = ctx.scene, root = new TransformNode("hills", scene);
  const owned: { dispose(): void }[] = [root];

  if (world.hills) {
    const mat = colorMat(ctx, "hillsMat");
    owned.push(mat);
    world.hills.forEach((h, hi) => {
      const N = 180, pos: number[] = [], col: number[] = [], idx: number[] = [];
      const base = linear(h.color), crest = Color3.Lerp(base, linear(h.crest || "#f0b9a8"), 0.28), low = Color3.Lerp(base, linear("#4f6a45"), 0.55);
      for (let i = 0; i <= N; i++) {
        const th = (i / N) * Math.PI * 2;
        const f = 0.5 + 0.5 * (0.55 * Math.sin(th * 3 + h.seed) + 0.3 * Math.sin(th * 7 + h.seed * 2.1) + 0.15 * Math.sin(th * 17 + h.seed * 3.7));
        const ht = h.min + (h.max - h.min) * f, cs = Math.cos(th), sn = Math.sin(th);
        pos.push(cs * (h.r - 38), -1, sn * (h.r - 38), cs * h.r, ht, sn * h.r, cs * (h.r + 30), -3, sn * (h.r + 30));
        for (const cc of [low, crest, low]) col.push(cc.r, cc.g, cc.b);
        if (i < N) { const k = i * 3; idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4); }
      }
      const m = buildMesh("hill" + hi, scene, pos, idx, { normals: null, colors3: col });
      m.material = mat; m.parent = root; m.alwaysSelectAsActiveMesh = true; m.freezeWorldMatrix();
      owned.push(m);
    });
  }

  const V = world.volcano;
  if (V) {
    const R = V.r, H = V.h, RS = 28, HS = 3;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const base = linear(V.color), top = linear(V.top), low = Color3.Lerp(base, linear("#5f6f48"), 0.6);
    for (let y = 0; y <= HS; y++) {
      const v = y / HS, rad = v * R, py = -v * H + H / 2;
      for (let x = 0; x <= RS; x++) {
        const th = (x / RS) * Math.PI * 2;
        const k = (py + H / 2) / H;
        const c = k < 0.28 ? Color3.Lerp(low, base, k / 0.28) : Color3.Lerp(base, top, (k - 0.28) / 0.72);
        pos.push(rad * Math.sin(th), k > 0.97 ? py - 1.2 : py, rad * Math.cos(th));
        col.push(c.r, c.g, c.b);
      }
    }
    for (let y = 0; y < HS; y++) for (let x = 0; x < RS; x++) {
      const a = x + (RS + 1) * y, b = x + (RS + 1) * (y + 1), c = x + 1 + (RS + 1) * (y + 1), d = x + 1 + (RS + 1) * y;
      if (y !== 0) idx.push(a, b, d);
      idx.push(b, c, d);
    }
    const cone = buildMesh("volcano", scene, pos, idx, { normals: null, colors3: col });
    const mat = colorMat(ctx, "volcanoMat");
    cone.material = mat; cone.parent = root; cone.position.set(V.x, H / 2 - 2, V.z);
    cone.alwaysSelectAsActiveMesh = true; cone.freezeWorldMatrix();
    owned.push(cone, mat);

    const { c, g } = newCanvas(128, 128);
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(236,228,214,.95)"); gr.addColorStop(0.55, "rgba(226,218,204,.55)"); gr.addColorStop(1, "rgba(220,212,198,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = canvasTexture(scene, c, { mipmaps: false });
    const mgr = new SpriteManager("volcanoSmoke", "", 16, 128, scene);
    mgr.texture = tex;
    mgr.fogEnabled = true;
    mgr.disableDepthWrite = true;
    owned.push(mgr, tex);
    const puffs: Sprite[] = [], ph: number[] = [];
    for (let i = 0; i < 16; i++) { const s = new Sprite("puff", mgr); s.isPickable = false; puffs.push(s); ph.push(i / 16); }
    ctx.onFrame((_dt, t) => {
      puffs.forEach((sp, i) => {
        const k = (t * 0.03 + ph[i]) % 1, sc = 8 + k * 30;
        sp.position.set(V.x + k * 34 + Math.sin(k * 6 + ph[i] * 9) * 3, V.h - 3 + k * 52, V.z);
        sp.width = sc; sp.height = sc;
        sp.color.a = 0.7 * Math.min(1, k * 8) * (1 - k);
      });
    });
  }
  ctx.onDispose(() => { for (const o of owned) o.dispose(); });
}
