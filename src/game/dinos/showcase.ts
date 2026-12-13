import { TransformNode } from "@babylonjs/core";
import type { GameContext } from "../context";
import { allDinos } from "../config";
import { Animator, applyClip, instantiate, loadSpecies, measure } from "./models";

export interface ShowcaseOpts { len?: number; yaw?: number; fitW?: number; fitH?: number }

export interface ShowcaseHandle {
  root: TransformNode;
  setExcited(v: boolean): void;
  dispose(): void;
}

/** Dinosaurio de vitrina (portada): anima en el lugar, sin desplazarse. */
export async function setupShowcase(ctx: GameContext, id: string, opts: ShowcaseOpts = {}): Promise<ShowcaseHandle> {
  const len = opts.len ?? 1.4, yaw = opts.yaw ?? 0.55, fitW = opts.fitW ?? 0, fitH = opts.fitH ?? 0;
  const base = allDinos.find((x) => x.id === id);
  const root = new TransformNode(`show:${id}`, ctx.scene);
  let excited = false;
  let disposed = false;
  let model: ReturnType<typeof instantiate> | null = null;
  let anim: Animator | null = null;
  let pivot: TransformNode | null = null;
  let t = 0;
  let next = 2 + Math.random() * 3;

  const go = (n: string): void => { anim?.play(n, 0.3); };

  const off = (): void => { /* se reemplaza al registrar */ };
  let unframe = off;
  const handle: ShowcaseHandle = {
    root,
    setExcited(v) { excited = v; },
    dispose() {
      if (disposed) return;
      disposed = true;
      unframe();
      model?.dispose();
      root.dispose(false, false);
    }
  };
  ctx.onDispose(() => handle.dispose());

  if (!base) { ctx.events.dispatchEvent(new CustomEvent("show-loaded", { detail: { loaded: 0, total: 0 } })); return handle; }

  void (async () => {
    try {
      const file = base.file.replace("models/", "models/lo_");
      const sp = await loadSpecies(ctx, file, len);
      if (disposed) return;
      const m = instantiate(sp, `show:${id}:m`, true);
      model = m;
      const { min, max } = measure(m.root);
      const sx = max.x - min.x, sz = max.z - min.z;
      const s = len / Math.max(sx, sz);
      const piv = new TransformNode(`show:${id}:pivot`, ctx.scene);
      piv.parent = root;
      pivot = piv;
      const holder = new TransformNode(`show:${id}:h`, ctx.scene);
      holder.parent = piv;
      holder.scaling.setAll(s);
      holder.position.set(-((min.x + max.x) / 2) * s, -min.y * s, -((min.z + max.z) / 2) * s);
      m.root.parent = holder;
      piv.rotation.y = (sx > sz ? Math.PI / 2 : 0) + (base.flip ? Math.PI : 0) + yaw;
      anim = new Animator(m.clips);

      if (fitW > 0) {
        // mide el tamaño real durante Walk y Run para que nunca se salga de su casilla
        let mw = 0, mh = 0;
        root.computeWorldMatrix(true);
        const es = root.absoluteScaling.x || 1;
        for (const n of ["Walk", "Run"]) {
          const c = m.clips.get(n);
          if (!c) continue;
          for (let k = 0; k < 8; k++) {
            applyClip(c, (c.duration * k) / 8, 1);
            const b = measure(m.root);
            mw = Math.max(mw, b.max.x - b.min.x);
            mh = Math.max(mh, b.max.y - b.min.y);
          }
        }
        piv.scaling.setAll(Math.min(1, fitW / Math.max(mw / es, 1e-3), fitH / Math.max(mh / es, 1e-3)));
      }
      go("Walk");
      ctx.events.dispatchEvent(new CustomEvent("show-loaded", { detail: { loaded: 1, total: 1 } }));
    } catch (e) {
      console.warn("showcase", id, e);
      ctx.events.dispatchEvent(new CustomEvent("show-loaded", { detail: { loaded: 0, total: 1 } }));
    }
  })();

  const frame = (dt: number, time: number): void => {
    if (!anim || !pivot || disposed) return;
    anim.update(dt);
    t += dt;
    if (excited) {
      go("Run");
      if (anim.cur) anim.cur.timeScale = 0.8;
      pivot.rotation.y += Math.sin(time * 1000 / 300) * 0.002;
      next = t + 2;
      return;
    }
    if (t > next) {
      go(["Walk", "Neck_Look", "Walk", "Idle"][Math.floor(Math.random() * 4)]);
      if (anim.cur) anim.cur.timeScale = 1;
      next = t + 3 + Math.random() * 3;
    }
  };
  ctx.onFrame(frame);
  unframe = (): void => { disposed = true; };
  return handle;
}
