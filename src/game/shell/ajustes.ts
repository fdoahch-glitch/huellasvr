import type { QualityName } from "../config";

/** Tope de cuadros por segundo elegido por la persona o por "Analizar equipo": 30, 60 o 0 (sin tope). null = automático. */
export type FpsElegido = 30 | 60 | 0;

// Clave nueva: la anterior pudo quedar guardada en 30 por "Analizar equipo" y dejaba el juego a medio ritmo para siempre.
const K_FPS = "huellasFps2";
try { localStorage.removeItem("huellasFps"); } catch { /* sin almacenamiento */ }

/** Frecuencia real de la pantalla (Hz), medida con requestAnimationFrame antes de cargar. 60 mientras no se mida. */
export const pantalla = { hz: 60 };

/** Mide el refresco de la pantalla (~0,5 s). Solo cuenta los cuadros más rápidos: si algo pesa, no engaña. */
export function medirRefresco(): Promise<number> {
  return new Promise((resolve) => {
    const dts: number[] = [];
    let last = 0;
    const t0 = performance.now();
    const paso = (t: number): void => {
      if (last) dts.push(t - last);
      last = t;
      if (performance.now() - t0 < 600 && dts.length < 40) { requestAnimationFrame(paso); return; }
      dts.sort((a, b) => a - b);
      const tip = dts[Math.floor(dts.length * 0.25)] ?? 16.7;   // cuartil rápido: el intervalo de vsync
      const hz = 1000 / Math.max(4, tip);
      // se ajusta a los refrescos comunes para no heredar jitter del medidor
      const comunes = [30, 48, 60, 72, 90, 120, 144, 165];
      pantalla.hz = comunes.reduce((m, c) => (Math.abs(c - hz) < Math.abs(m - hz) ? c : m), 60);
      resolve(pantalla.hz);
    };
    const forzado = parseInt(new URLSearchParams(location.search).get("hz") ?? "", 10);   // ?hz=90 simula esa pantalla (pruebas)
    if (forzado >= 30) { pantalla.hz = forzado; resolve(forzado); return; }
    requestAnimationFrame(paso);
    setTimeout(() => resolve(pantalla.hz), 1200);   // pestaña oculta: requestAnimationFrame no corre; no bloquea la carga
  });
}

/**
 * Cuántos cuadros de pantalla (vsync) pasan entre un dibujo y el siguiente para llegar a `fps`.
 * 60 Hz y 90 Hz con tope 60 → 1 (sin freno: dibujar a 90 es mejor que alternar 90/45); 120 Hz → 2; 144 Hz → 2 (72 fps).
 */
export function cuadrosPorDibujo(fps: number): number {
  if (fps <= 0) return 1;
  return Math.max(1, Math.floor(pantalla.hz / fps + 0.12));
}

/**
 * Ritmo de dibujo en pantallas de 90 Hz. Dibujar "a lo que se pueda" en 90 Hz da cuadros de 11 y 22 ms mezclados cuando el
 * equipo sostiene entre 45 y 90 fps (se siente como tirones aunque el promedio sea 60). Si no sostiene 90, se fija en
 * 1 de cada 2 cuadros de pantalla (45 fps parejos). Lo decide el gobernador de controls/perf.ts con cuadros reales.
 */
export const ritmo = {
  /** vsync entre un dibujo y el siguiente (1 = cada cuadro de pantalla, 2 = uno sí y uno no) */
  cad: 1,
  /** instante (s del juego) antes del cual no se vuelve a probar cad 1 */
  pruebaDesde: 0,
  /** veces seguidas que probar cad 1 falló: alarga la espera para no provocar tirones cada rato */
  fallos: 0
};
/** El ritmo adaptativo solo aplica donde el tope de 60 no divide al refresco: 90 Hz. */
export const ritmoAplica = (): boolean => pantalla.hz >= 85 && pantalla.hz < 100;
/** Cuadros de pantalla por dibujo, contando el ritmo adaptativo. */
export function cuadrosEfectivos(fps: number): number {
  const n = cuadrosPorDibujo(fps);
  return ritmoAplica() ? Math.max(n, ritmo.cad) : n;
}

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

/** Tope efectivo: ?fps= en la dirección, luego la elección guardada, luego 60 en celular (la resolución dinámica baja píxeles si no se sostiene; visor y PC: sin tope).
 *  Mientras no haya elección explícita nunca baja a 30: la resolución dinámica es la que cede, no la fluidez. */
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
    // hasta 30 ms por cuadro se mantiene 60: la resolución dinámica baja píxeles lo justo para sostenerlo
    if (ms <= 30) return { calidad: q, fps: 60, motivo: `Calidad ${q} a 60 fps con resolución dinámica (estimado ${ms.toFixed(0)} ms por cuadro)` };
  }
  return { calidad: "baja", fps: 30, motivo: "Equipo exigente: calidad baja a 30 fps" };
}
