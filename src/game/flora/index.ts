import type { GameContext } from "../context";
import { setupEnvAssets } from "./assets";
import { setupFloraProcedural } from "./flora";
import { setupForest3d } from "./forest3d";

/** Vegetación y rocas del mundo: env-assets (GLB instanciados) + flora procedural + bosque 3D. */
export async function setupFlora(ctx: GameContext): Promise<void> {
  await Promise.all([setupEnvAssets(ctx), setupFloraProcedural(ctx), setupForest3d(ctx)]);
}

export { instanceSystem } from "./instancing";
