import type { QualityName } from "../config";

/** Tope de cuadros por segundo elegido por la persona o por "Analizar equipo": 30, 60 o 0 (sin tope). null = automático. */
export type FpsElegido = 30 | 60 | 0;

const K_FPS = "huellasFps";

export const esCelular = (): boolean => /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);

export function leerFps(): FpsElegido | null {
  try {
    const v = localStorage.getItem(K_FPS);
    return v === "30" ? 30 : v === "60" ? 60 : v === "0" ? 0 : null;
  } catch { return null; }
}

export function guardarFps(v: FpsElegido | null): void {
  try { if (v === null) localStorage.removeItem(K_FPS); else localStorage.setItem(K_FPS, String(v)); } catch { /* sin almacenamiento */ }
}

/** Tope efectivo: ?fps= en la dirección, luego la elección guardada, luego 60 en celular (la resolución dinámica baja píxeles si no se sostiene; visor y PC: sin tope). */
export function fpsMaximo(): number {
  const q = parseInt(new URLSearchParams(location.search).get("fps") ?? "", 10);
  if (q > 0) return q;
  const g = leerFps();
  if (g !== null) return g;
  return esCelular() ? 60 : 0;
}

export interface Recomendacion { calidad: QualityName; fps: FpsElegido; motivo: string }

/** Costo relativo aproximado de cada calidad (media = 1) para estimar a partir de una sola medición. */
const COSTO: Record<QualityName, number> = { baja: 0.6, media: 1, alta: 1.7 };

/**
 * Elige la calidad más alta que se sostiene: si el tiempo por cuadro estimado cabe en 16,7 ms usa 60 fps;
 * si cabe en 33 ms usa 30 fps; si no, baja un escalón. Equipos con poca memoria no pasan de media.
 */
export function recomendar(actual: QualityName, msPorCuadro: number, p95Ms: number, memoriaGB: number | null): Recomendacion {
  const base = Math.max(msPorCuadro, p95Ms * 0.7) / COSTO[actual];   // costo de "media"
  const orden: QualityName[] = ["alta", "media", "baja"];
  for (const q of orden) {
    if (q === "alta" && memoriaGB !== null && memoriaGB <= 3) continue;
    const ms = base * COSTO[q];
    if (ms <= 15) return { calidad: q, fps: 60, motivo: `Calidad ${q} a 60 fps (estimado ${ms.toFixed(0)} ms por cuadro)` };
    if (ms <= 30) return { calidad: q, fps: 30, motivo: `Calidad ${q} a 30 fps (estimado ${ms.toFixed(0)} ms por cuadro)` };
  }
  return { calidad: "baja", fps: 30, motivo: "Equipo exigente: calidad baja a 30 fps" };
}
