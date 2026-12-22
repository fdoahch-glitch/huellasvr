import type { GameContext } from "../context";
import { getState } from "./state";
import { setupGait } from "./gait";
import { setupGamepad } from "./gamepad";
import { setupGaze } from "./gaze";
import { setupGuard } from "./guard";
import { setupKeyboard } from "./keyboard";
import { setupLocomotion } from "./locomotion";
import { setupLookDown } from "./lookdown";
import { setupLook } from "./look";
import { setupPerf } from "./perf";
import { setupSensors } from "./sensors";
import { setupStereo } from "./stereo";

export { isVisorActive } from "./state";
export { checkSensors } from "./sensors";

/** Mirada, caminar, colisiones, teclado, mando, mirada fija, visor, sensores y rendimiento. */
export async function setupControls(ctx: GameContext): Promise<void> {
  await setupLook(ctx);
  await setupGuard(ctx);
  await setupGait(ctx);
  await setupLocomotion(ctx);
  await setupKeyboard(ctx);
  await setupGamepad(ctx);
  await setupStereo(ctx);
  await setupGaze(ctx);
  await setupLookDown(ctx);
  await setupSensors(ctx);
  await setupPerf(ctx);
}

export function enterVisor(ctx: GameContext): Promise<void> { return getState(ctx).enter(); }
export function exitVisor(ctx: GameContext): void { getState(ctx).exit(); }
