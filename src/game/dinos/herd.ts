import type { GameContext } from "../context";

// velocidad natural de cada animación (m/s por metro de largo), medida en los pies de cada modelo
export const GAIT: Record<string, { walk: number; run: number; walkRev?: boolean }> = {
  atacamatitan: { walk: 0.10, run: 0.50 },
  arackar: { walk: 0.16, run: 0.72 },
  gonkoken: { walk: 0.08, run: 1.0 },
  stegouros: { walk: 0.22, run: 0.6, walkRev: true },
  chilesaurus: { walk: 0.45, run: 2.2 }
};

export type HerdMode = "graze" | "drink" | "rest";

export interface HerdState {
  mode: HerdMode;
  /** Sube cada vez que cambia el modo (para que cada dino beba una sola vez por turno). */
  stamp: number;
  /** Cantidad de dinosaurios de la manada. */
  count: number;
}

export interface HerdWater {
  x: number;
  z: number;
  w: number;
  fdx?: number;
  fdz?: number;
  pond?: boolean;
  rx: number;
  rz: number;
}

export function herdWater(ctx: GameContext): HerdWater | null {
  const w = ctx.world.herd?.water as Record<string, number | boolean> | undefined;
  if (!w) return null;
  return {
    x: Number(w.x), z: Number(w.z), w: Number(w.w ?? 0), rx: Number(w.rx ?? 0), rz: Number(w.rz ?? 0),
    fdx: w.fdx === undefined ? undefined : Number(w.fdx), fdz: w.fdz === undefined ? undefined : Number(w.fdz),
    pond: !!w.pond
  };
}

/** Ciclo de la manada: pastar → (beber) → descansar, con duraciones del original. */
export function createHerd(ctx: GameContext, count: number): HerdState {
  const state: HerdState = { mode: "graze", stamp: 0, count };
  if (!ctx.world.herd) return state;
  const seq: HerdMode[] = ctx.world.herd.water ? ["graze", "drink", "rest"] : ["graze", "rest"];
  const dur: Record<HerdMode, number> = { graze: 28, drink: 40, rest: 22 };
  let k = 0;
  let timer = 0;
  const flip = (): void => {
    k = (k + 1) % seq.length;
    state.mode = seq[k];
    state.stamp++;
    timer = window.setTimeout(flip, dur[state.mode] * 1000 + Math.random() * 6000);
  };
  timer = window.setTimeout(flip, 10000);
  ctx.onDispose(() => clearTimeout(timer));
  return state;
}
