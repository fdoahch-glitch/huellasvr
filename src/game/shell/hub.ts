import type { GameContext } from "../context";
import { getState } from "../controls/state";

export async function setupHub(
  ctx: GameContext,
  opts: { goWorld: (key: string | null) => void; onProgress: (percent: number, text: string) => void }
): Promise<void> {
  /* Un solo menú para todo: HTML responsivo (celular, tableta, PC, APK) y, en el visor, el mismo menú colgado en el mundo (hubVr.ts). */
  const { setupHubHtml } = await import("./hubHtml");
  await setupHubHtml(ctx, { ...opts, openQuality: () => openQuality(ctx) });
}

function openQuality(ctx: GameContext): void {
  const set = (name: string): void => {
    try { localStorage.setItem("huellasQ", name); } catch { /* sin almacenamiento */ }
    try { sessionStorage.setItem("huellasVisor", getState(ctx).stereo ? "1" : ""); } catch { /* sin almacenamiento */ }
    // Libera la GPU antes de recargar: en celulares el contexto WebGL viejo tarda en soltarse y el nuevo falla ("WebGL not supported")
    try {
      ctx.engine.stopRenderLoop();
      const gl = ctx.canvas.getContext("webgl2") as WebGL2RenderingContext | null;
      ctx.scene.dispose();
      ctx.engine.dispose();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { /* sigue igual */ }
    setTimeout(() => location.reload(), 900);
  };
  const order = ["baja", "media", "alta"];
  if (getState(ctx).stereo) { set(order[(order.indexOf(ctx.quality.name) + 1) % 3]); return; }
  let modal = document.getElementById("qualModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "qualModal";
    modal.innerHTML = '<div class="qbox"><h3>Calidad gráfica</h3><button data-q="baja">Baja · celulares lentos</button><button data-q="media">Media</button><button data-q="alta">Alta · PC y celulares potentes</button><button class="qc">Cancelar</button></div>';
    document.body.appendChild(modal);
    const m = modal;
    modal.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      const q = target.getAttribute("data-q");
      if (q) set(q);
      else if ((target === m || target.className === "qc") && performance.now() - Number(m.dataset.t ?? 0) > 700) m.classList.remove("on");
    });
  }
  modal.querySelectorAll("button[data-q]").forEach((b) => b.classList.toggle("cur", b.getAttribute("data-q") === ctx.quality.name));
  modal.dataset.t = String(performance.now());
  modal.classList.add("on");
}
