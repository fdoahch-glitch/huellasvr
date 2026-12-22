import type { GameContext } from "../context";
import { getState, isVisorActive } from "./state";
import { adapt } from "./stereo";
import { perfState } from "../shell/perfReport";
import { fpsMaximo } from "../shell/ajustes";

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

  // Resolución dinámica: si tras cargar no se sostienen los cuadros por segundo, baja los píxeles de a poco (mínimo 720p).
  // Y vuelve a subirlos (de a poco) si el equipo sostiene los cuadros con margen durante varias mediciones seguidas.
  const capInicial = adapt.cap;
  let ra = 0, rn = 0, rt = 0, holgura = 0;
  const objetivo = (): number => { const f = fpsMaximo(); return f > 0 && !isVisorActive() ? Math.min(f, 55) : 55; };
  ctx.onFrame((dt) => {
    rt += dt;
    if (rt < 5 || dt > 0.5 || perfState.sinTope) return;          // espera a que termine la carga y se estabilice
    ra += dt; rn++;
    if (ra < 2) return;
    const f = rn / ra; ra = 0; rn = 0;
    if (f < objetivo() * 0.85 && adapt.cap > 1280 * 720) {
      adapt.cap = Math.max(1280 * 720, Math.round(adapt.cap * 0.75));
      st.fixPR();
      holgura = 0;
    } else if (f >= objetivo() * 0.97 && adapt.cap < capInicial) {
      // 3 mediciones buenas seguidas (6 s) antes de subir, y solo 12 %: evita oscilar entre dos resoluciones
      if (++holgura >= 3) { adapt.cap = Math.min(capInicial, Math.round(adapt.cap * 1.12)); st.fixPR(); holgura = 0; }
    } else holgura = 0;
  });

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
