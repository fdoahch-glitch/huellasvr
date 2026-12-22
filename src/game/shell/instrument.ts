import { SceneInstrumentation } from "@babylonjs/core";
import type { GameContext } from "../context";

/** Medidor por cuadro: llamadas de dibujo (por cuadro, no acumuladas) y cuadros largos, sin tocar miembros privados del motor. */
export interface Medidor {
  llamadas(): number;
  /** Cuadros que pasaron de 20, 33 y 50 ms desde que se creó (o desde reiniciar). */
  largos(): { mayor20: number; mayor33: number; mayor50: number; total: number };
  reiniciar(): void;
}

const medidores = new WeakMap<object, Medidor>();

export function medidorDe(ctx: GameContext): Medidor {
  const previo = medidores.get(ctx.scene);
  if (previo) return previo;
  const inst = new SceneInstrumentation(ctx.scene);
  inst.captureFrameTime = false;
  let c = { mayor20: 0, mayor33: 0, mayor50: 0, total: 0 };
  let ultimo = performance.now();
  let llam = 0;
  const obs = ctx.scene.onAfterRenderObservable.add(() => {
    const t = performance.now();
    const dt = t - ultimo;
    ultimo = t;
    llam = inst.drawCallsCounter.current;
    if (dt > 500) return;   // pausas (pestaña oculta, carga) no cuentan
    c.total++;
    if (dt > 20) c.mayor20++;
    if (dt > 33) c.mayor33++;
    if (dt > 50) c.mayor50++;
  });
  ctx.onDispose(() => { ctx.scene.onAfterRenderObservable.remove(obs); inst.dispose(); medidores.delete(ctx.scene); });
  const m: Medidor = {
    llamadas: () => llam,
    largos: () => ({ ...c }),
    reiniciar: () => { c = { mayor20: 0, mayor33: 0, mayor50: 0, total: 0 }; }
  };
  medidores.set(ctx.scene, m);
  return m;
}
