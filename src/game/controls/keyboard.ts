import { Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { getGuard } from "./guard";
import { cycleWalkLevel, reportMove } from "./gait";
import { forwardFlat, hideWelcome, isTyping } from "./state";
import { hyp } from "../world/hyp";

/** keywalk: WASD / flechas caminan hacia donde mira la cámara, con colisiones. */
export async function setupKeyboard(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const guard = getGuard(ctx);
  let k: Record<string, boolean> = {};
  const fw = new Vector3();
  const down = (e: KeyboardEvent): void => {
    if (isTyping(e)) return;
    k[e.code] = true;
    if (e.code === "KeyB" && !e.repeat && !e.ctrlKey && !e.metaKey) cycleWalkLevel();
  };
  const up = (e: KeyboardEvent): void => { k[e.code] = false; };
  const blur = (): void => { k = {}; };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);

  ctx.onFrame((dt) => {
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    if (!f && !r) return;
    forwardFlat(ctx, fw);
    const sp = ((k.ShiftLeft || k.ShiftRight ? 4.2 : 2.3) * Math.min(dt, 0.1)) / hyp(f, r);
    const p = ctx.rig.position;
    const q = guard.resolve(p.x + (fw.x * f - fw.z * r) * sp, p.z + (fw.z * f + fw.x * r) * sp, p.x, p.z);
    reportMove(ctx, hyp(q[0] - p.x, q[1] - p.z));
    p.x = q[0]; p.z = q[1];
    hideWelcome(ctx);
  });

  ctx.onDispose(() => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blur);
  });
}
