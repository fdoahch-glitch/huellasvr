import type { GameContext } from "../context";
import { getState } from "./state";

/** perf: resolución con tope y, en calidad media/baja, quita dinosaurios de a poco si va lento. */
export async function setupPerf(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const minKeep = 10;
  const dbg = new URLSearchParams(location.search).get("debug");
  let acc = 0, n = 0, pt = 0, elapsed = 0;

  st.fixPR();
  const onResize = (): void => { window.setTimeout(() => st.fixPR(), 80); window.setTimeout(() => st.fixPR(), 600); };
  window.addEventListener("resize", onResize);

  let box: HTMLDivElement | null = null;
  if (dbg) {
    box = document.createElement("div");
    box.style.cssText = "position:fixed;left:6px;bottom:6px;z-index:99;background:#000a;color:#fff;font:12px monospace;padding:4px 6px;border-radius:6px";
    document.body.appendChild(box);
  }

  ctx.onFrame((dt) => {
    elapsed += dt;
    if (elapsed - pt > 0.7) { pt = elapsed; st.fixPR(); }
    if (!ctx.dinos.length || dt > 0.5) return;
    acc += dt; n++;
    if (acc < 4) return;
    const fps = n / acc;
    acc = 0; n = 0;
    if (box) box.textContent = `${ctx.engine.name} · ${fps.toFixed(0)} fps · ${ctx.dinos.length} dinos · ${ctx.scene.getActiveMeshes().length} mallas · escala ${ctx.engine.getHardwareScalingLevel().toFixed(2)}`;
    if (ctx.quality.name === "alta") return;   // en calidad alta nunca se quitan dinosaurios ni resolución
    if (fps < 24) {
      if (ctx.dinos.length > minKeep) {
        for (const d of ctx.dinos.splice(-3, 3)) d.root.dispose();
      } else if (ctx.engine.getHardwareScalingLevel() < 1) ctx.engine.setHardwareScalingLevel(1);
    }
  });

  ctx.onDispose(() => {
    window.removeEventListener("resize", onResize);
    box?.remove();
  });
}
