import { Scene } from "@babylonjs/core";
import type { GameContext } from "../context";
import { setupGround } from "./ground";
import { setupHills } from "./hills";
import { setupMountains } from "./mountains";
import { setupSky } from "./sky";
import { setupTerrain } from "./terrain";
import { setupSuelo } from "./suelo";
import { linear } from "./util";
import { setupWater, setupWaterData } from "./water";

/** Entorno completo: niebla, terreno, suelo, cielo, agua, cerros/volcán y montañas. */
export async function setupWorldEnvironment(ctx: GameContext): Promise<void> {
  const { scene, world } = ctx;
  // Sin niebla (pedido): el color se conserva solo para el velo de las montañas lejanas
  scene.fogMode = Scene.FOGMODE_NONE;
  scene.fogDensity = world.fog.density;
  scene.fogColor = linear(world.fog.color);
  // la cúpula (330) y las montañas (hasta 320) quedan lejos si el jugador se aleja del origen
  ctx.camera.maxZ = Math.max(ctx.camera.maxZ, 800);

  setupWaterData(ctx);
  setupGround(ctx);
  setupHills(ctx);
  setupWater(ctx);
  setupMountains(ctx);
  setupSuelo(ctx);
  await Promise.all([setupSky(ctx), setupTerrain(ctx)]);
}

export { cloudShadowUniforms } from "./terrain";
