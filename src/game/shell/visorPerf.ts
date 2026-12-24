import type { GameContext } from "../context";
import { correrPrueba, entregar } from "./perfReport";

/* «Probar rendimiento» dentro del visor: en pantalla partida no se ve el panel HTML, así que el botón 3D corre la prueba
   completa (la misma del panel) y muestra el avance en su propia etiqueta. Al terminar entrega el informe como archivo. */

let corriendo = false;
let texto = "";
const oyentes = new Set<() => void>();

export const pruebaVisor = {
  /** Texto corto para la etiqueta del botón mientras mide; "" si está en reposo. */
  etiqueta: (): string => texto,
  activa: (): boolean => corriendo,
  suscribir(f: () => void): () => void { oyentes.add(f); return () => { oyentes.delete(f); }; }
};

const avisar = (): void => { for (const f of oyentes) f(); };
const fijar = (t: string): void => { texto = t; avisar(); };

/** Corre la prueba de rendimiento sin panel. No hace nada si ya hay una en curso. */
export async function iniciarPruebaVisor(ctx: GameContext): Promise<void> {
  if (corriendo) return;
  corriendo = true;
  fijar("Midiendo… no muevas la cabeza");
  try {
    const inf = await correrPrueba(ctx, (t) => fijar(t.replace(/^Prueba (\d+)\/(\d+):.*$/, "Midiendo $1/$2…")));
    fijar("Guardando informe…");
    const r = await entregar(inf);
    fijar(r.startsWith("Guardado") ? "Informe guardado en Descargas" : r.startsWith("Compartido") ? "Informe compartido" : "Informe sin guardar: usa el panel (Copiar)");
  } catch (e) {
    fijar("Error: " + String((e as Error)?.message ?? e).slice(0, 40));
  } finally {
    corriendo = false;
    window.setTimeout(() => { if (!corriendo) fijar(""); }, 10000);
  }
}
