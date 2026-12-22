import type { GameContext } from "../context";
import { setupAtmos } from "./atmos";
import { setupAudio } from "./audio";
import { setupDayNight } from "./daynight";
import { setupQuality } from "./quality";
import { setupRealism } from "./realism";
import { setupSkyLife } from "./skylife";
import { setupVisual } from "./visual";
import { setupWeather } from "./weather";

export { initAudio, unlockAudio } from "./audio";
export { cycleTimeOfDay, setTimeOfDay, toggleMute, toggleRain, TOD } from "./daynight";
export { cycleQuality, qualityLabel, setQuality } from "./quality";
export { bindCloudShadows, setPostEffectsEnabled } from "./visual";
export type { CloudShadowHook } from "./state";

/** Orden: realism (tone mapping/sombras) -> cielo vivo -> dia/noche -> audio -> atmosfera -> visual -> calidad. */
export async function setupAtmosphere(ctx: GameContext): Promise<void> {
  await setupRealism(ctx);
  await setupSkyLife(ctx);
  await setupDayNight(ctx);
  await setupWeather(ctx);
  await setupAudio(ctx);
  await setupAtmos(ctx);
  await setupVisual(ctx);
  await setupQuality(ctx);
}
