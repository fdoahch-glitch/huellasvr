import type { QualityName } from "../config";
import type { GameContext } from "../context";
import { isVisorActive } from "../controls/state";

const ORDER: QualityName[] = ["baja", "media", "alta"];

/** Guarda la calidad en localStorage ('huellasQ') y recarga conservando el modo visor. */
export function setQuality(name: QualityName): void {
  try { localStorage.setItem("huellasQ", name); } catch { /* sin almacenamiento */ }
  try { sessionStorage.setItem("huellasVisor", isVisorActive() ? "1" : ""); } catch { /* idem */ }
  location.reload();
}

/** baja -> media -> alta -> baja. */
export function cycleQuality(ctx: GameContext): void {
  setQuality(ORDER[(ORDER.indexOf(ctx.quality.name) + 1) % ORDER.length]);
}

export const qualityLabel = (_ctx: GameContext): string => "⚙";

/** Si existe un boton #btnCalidad en el DOM lo conecta (como el original); el HUD tambien puede usar cycleQuality/setQuality. */
export async function setupQuality(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const b = document.getElementById("btnCalidad");
  if (!b) return;
  b.textContent = qualityLabel(ctx);
  b.title = `Calidad gráfica: ${ctx.quality.name}`;
  b.setAttribute("aria-label", `Calidad gráfica: ${ctx.quality.name}`);
  const click = (): void => cycleQuality(ctx);
  b.addEventListener("click", click);
  ctx.onDispose(() => b.removeEventListener("click", click));
}
