import { LoadAssetContainerAsync, Mesh, type AbstractMesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { GameContext } from "../context";

/** Mallas procedurales de Tolar que reemplaza el mundo modelado en Blender (el resto: cielo, nubes, dinos, efectos, se mantiene). */
const REEMPLAZADAS = /^(terrain|mountains|ribbon|disc|shrub_|lod_real_|real_models\/|env\d+_)/;

/**
 * Modo de prueba `?blender=1`: carga el GLB reconstruido en Blender (terreno, montañas, cauces, rocas y vegetación)
 * según la calidad activa y oculta las mallas procedurales equivalentes. El terreno lógico (alturas, colisiones,
 * guardia de caminata) sigue siendo el original, porque el GLB se muestreó de él.
 */
export async function setupBlenderWorld(ctx: GameContext): Promise<void> {
  const nombre = `models/blender/world1_escena_${ctx.quality.name}.glb`;
  const container = await LoadAssetContainerAsync(ctx.asset(nombre), ctx.scene);
  container.addAllToScene();

  for (const m of ctx.scene.meshes) {
    if (REEMPLAZADAS.test(m.name) && !container.meshes.includes(m)) {
      m.setEnabled(false);
      m.isVisible = false;
    }
  }

  const gen = ctx.shadow.generator;
  for (const m of container.meshes as AbstractMesh[]) {
    if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    const esTerreno = /terreno/i.test(m.name);
    m.receiveShadows = true;
    if (gen && !esTerreno && !/montanas|cauce|barra/i.test(m.name)) gen.addShadowCaster(m);
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
  }
  (window as unknown as { __blenderWorld?: unknown }).__blenderWorld = { container, calidad: ctx.quality.name };
  ctx.onDispose(() => container.dispose());
}
