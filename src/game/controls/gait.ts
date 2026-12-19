import type { GameContext } from "../context";
import { getState } from "./state";

/**
 * Balanceo al caminar: la cámara se hunde un poco en cada pisada y se mueve de lado a lado
 * una vez por paso completo. Se apaga en el modo casco para no marear.
 */
const STRIDE = 1.1;    // m recorridos por ciclo de paso (dos pisadas)
const BOB_Y = 0.03;    // m de hundimiento máximo en cada pisada
const SWAY_X = 0.015;  // m de vaivén lateral
const EASE = 4;        // 1/s: suavizado al empezar y al parar

interface GaitState { moved: number; moving: boolean; phase: number; amp: number; }
const states = new WeakMap<GameContext, GaitState>();

/** Los controles informan la distancia recorrida en el cuadro; el balanceo se calcula en el siguiente. */
export function reportMove(ctx: GameContext, dist: number): void {
  const s = states.get(ctx);
  if (!s || !(dist > 0)) return;
  s.moved += dist;
  s.moving = true;
}

export async function setupGait(ctx: GameContext): Promise<void> {
  const cam = ctx.camera;
  const base = cam.position.clone();
  const s: GaitState = { moved: 0, moving: false, phase: 0, amp: 0 };
  states.set(ctx, s);

  ctx.onFrame((dt) => {
    const on = s.moving && !getState(ctx).stereo;
    s.amp += ((on ? 1 : 0) - s.amp) * Math.min(1, dt * EASE);
    s.phase += (s.moved / STRIDE) * Math.PI * 2;
    s.moved = 0;
    s.moving = false;
    cam.position.x = base.x + s.amp * SWAY_X * Math.sin(s.phase);
    cam.position.y = base.y - s.amp * BOB_Y * Math.abs(Math.sin(s.phase));
  });

  ctx.onDispose(() => {
    cam.position.copyFrom(base);
    states.delete(ctx);
  });
}
