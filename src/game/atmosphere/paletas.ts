import type { TimeOfDay } from "../context";

/* Paletas y gradación de color por mundo y por hora del día.
   Todo esto vive en el mismo shader de postproceso de imagen que ya se ejecutaba (curvas de color de Babylon): cambiar sus
   números no agrega shaders, pasadas ni texturas, así que no cuesta nada de GPU. */

/** Color natural: saturación y contraste base de todos los mundos. ?color=vivo vuelve al aspecto anterior (+24 y 1,16) para comparar. */
const VIVO = new URLSearchParams(location.search).get("color") === "vivo";
export const SAT_BASE = VIVO ? 24 : -14;
export const CONTRASTE_BASE = VIVO ? 1.16 : 1.05;

/** Un tinte: matiz (grados) y densidad (-100..100). Densidad 0 = sin efecto. */
export interface Tinte { h: number; d: number }

export interface Gradacion {
  /** Tinte de las luces altas (cielo, suelo iluminado). */
  luces: Tinte;
  /** Tinte de las sombras (se nota más en el suelo y bajo los árboles). */
  sombras: Tinte;
  /** Tinte global, muy suave. */
  global: Tinte;
  /** Saturación global (suma a la base, SAT_BASE). */
  sat: number;
  /** Exposición global relativa (0 = igual). */
  exp: number;
}

export const SIN_GRADO: Gradacion = { luces: { h: 40, d: 0 }, sombras: { h: 220, d: 0 }, global: { h: 40, d: 0 }, sat: 0, exp: 0 };

/** Gradación fija de cada mundo: el desierto de Atacama es cálido y dorado; Aysén y la Patagonia, fríos y azulados. */
export const GRADO_MUNDO: Record<string, Gradacion> = {
  atacamatitan: { luces: { h: 38, d: 26 }, sombras: { h: 14, d: 16 }, global: { h: 32, d: 5 }, sat: -10, exp: 0.02 },
  arackar: { luces: { h: 40, d: 20 }, sombras: { h: 20, d: 12 }, global: { h: 34, d: 4 }, sat: 2, exp: 0.01 },
  patagonia: { luces: { h: 205, d: 7 }, sombras: { h: 218, d: 16 }, global: { h: 205, d: 3 }, sat: -2, exp: 0 },
  stegouros: { luces: { h: 195, d: 8 }, sombras: { h: 220, d: 15 }, global: { h: 200, d: 3 }, sat: -2, exp: 0 },
  aysen: { luces: { h: 208, d: 13 }, sombras: { h: 216, d: 26 }, global: { h: 210, d: 5 }, sat: -5, exp: -0.02 }
};

/** Gradación de la hora del día. Con "dia" se usa solo la del mundo; con las demás se mezcla encima. */
export const GRADO_HORA: Record<TimeOfDay, Gradacion & { peso: number }> = {
  dia: { ...SIN_GRADO, peso: 0 },
  amanecer: { luces: { h: 345, d: 30 }, sombras: { h: 255, d: 24 }, global: { h: 350, d: 8 }, sat: -2, exp: -0.02, peso: 0.8 },
  atardecer: { luces: { h: 24, d: 38 }, sombras: { h: 285, d: 24 }, global: { h: 20, d: 10 }, sat: 3, exp: -0.03, peso: 0.85 },
  noche: { luces: { h: 222, d: 30 }, sombras: { h: 232, d: 40 }, global: { h: 225, d: 24 }, sat: -12, exp: 0.05, peso: 1 }
};

/** Mezcla de matices por el camino corto (0..360). */
const mezclaH = (a: number, b: number, k: number): number => {
  let d = ((b - a + 540) % 360) - 180;
  return (a + d * k + 360) % 360;
};

const mezclaT = (a: Tinte, b: Tinte, k: number): Tinte => {
  // el matiz de la hora manda cuanto más pesa; la densidad se interpola
  const peso = (b.d * k) / Math.max(1e-3, Math.abs(a.d) * (1 - k) + Math.abs(b.d) * k);
  return { h: mezclaH(a.h, b.h, peso), d: a.d * (1 - k) + b.d * k };
};

/** Gradación objetivo = mundo + hora (+ un poco de gris con lluvia). */
export function gradoObjetivo(mundo: string, hora: TimeOfDay, lluvia: number, out: Gradacion): Gradacion {
  const w = GRADO_MUNDO[mundo] ?? SIN_GRADO, t = GRADO_HORA[hora] ?? GRADO_HORA.dia, k = t.peso;
  out.luces = mezclaT(w.luces, t.luces, k);
  out.sombras = mezclaT(w.sombras, t.sombras, k);
  out.global = mezclaT(w.global, t.global, k);
  out.sat = w.sat * (1 - k) + t.sat * k - 14 * lluvia;
  out.exp = w.exp + t.exp * k;
  return out;
}

/** Tinte (multiplicador RGB ≈ 1) que las pieles de los dinosaurios reciben de la luz del lugar: un toque del color del sol. */
export function tinteLuz(sol: { r: number; g: number; b: number }, hemi: { r: number; g: number; b: number }, fuerza: number, out: { r: number; g: number; b: number }): void {
  const m = (sol.r + sol.g + sol.b) / 3 || 1, n = (hemi.r + hemi.g + hemi.b) / 3 || 1;
  out.r = 1 + (((sol.r / m) * 0.6 + (hemi.r / n) * 0.4) - 1) * fuerza;
  out.g = 1 + (((sol.g / m) * 0.6 + (hemi.g / n) * 0.4) - 1) * fuerza;
  out.b = 1 + (((sol.b / m) * 0.6 + (hemi.b / n) * 0.4) - 1) * fuerza;
}
