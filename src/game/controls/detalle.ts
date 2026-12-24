import type { Mesh, MeshLODLevel } from "@babylonjs/core";
import type { QualityName } from "../config";

/**
 * Nivel de detalle (distancia de dibujo) regulable en vivo.
 * Cada malla pequeña/mediana del mundo desaparece a cierta distancia (LOD con malla nula, ver blenderWorld.ts).
 * Aquí se guardan esas distancias base y se multiplican por un factor que sube el gobernador de perf.ts cuando sobran
 * cuadros por segundo y baja (sin tocar la resolución, así que sin tirón) cuando faltan.
 */
const ESCALONES = [1, 1.25, 1.5, 1.85, 2.3] as const;

const niveles: { lv: MeshLODLevel; base: number }[] = [];
let idx = 0;

export const detalle = {
  /** escalón actual (0 = distancias originales) */
  get idx(): number { return idx; },
  get factor(): number { return ESCALONES[idx]; },
  /** escalón más alto permitido (el gobernador lo baja si un escalón demostró ser demasiado pesado) */
  techo: 0,
  /** escalón con el que arranca cada calidad */
  inicio: 0
};

/** Escalón máximo y de partida según la calidad. */
export function configurarDetalle(q: QualityName): void {
  detalle.techo = q === "alta" ? ESCALONES.length - 1 : q === "media" ? 2 : 0;
  detalle.inicio = q === "alta" ? 1 : 0;
  fijarDetalle(detalle.inicio);
}

/** Guarda las distancias de dibujo de una malla para poder escalarlas después. */
export function registrarLod(m: Mesh): void {
  for (const lv of m.getLODLevels()) if (!lv.mesh) niveles.push({ lv, base: lv.distanceOrScreenCoverage });   // solo las distancias de recorte; los niveles simplificados (arbolesLod.ts) quedan fijos
  if (idx > 0) aplicar();
}

function aplicar(): void {
  const k = ESCALONES[idx];
  for (const n of niveles) n.lv.distanceOrScreenCoverage = n.base * k;
}

export function fijarDetalle(i: number): void {
  const n = Math.max(0, Math.min(ESCALONES.length - 1, Math.round(i)));
  if (n === idx) return;
  idx = n;
  aplicar();
}

export function reiniciarDetalle(): void {
  niveles.length = 0;
  idx = 0;
}
