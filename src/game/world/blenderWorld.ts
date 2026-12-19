import { LoadAssetContainerAsync, Mesh, PBRMaterial, Texture, type AbstractMesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { GameContext } from "../context";

/** Prefijo del GLB generado por scripts/blender/world1_escena.py para cada mundo. */
const ARCHIVO: Record<string, string> = { atacamatitan: "tolar" };

/** Mallas procedurales de Tolar que reemplaza el mundo modelado en Blender (el resto: cielo, nubes, dinos, efectos, se mantiene). */
const REEMPLAZADAS = /^(terrain|mountains|ribbon|disc|shrub_|noth_|lod_real_|real_models\/|env\d+_)/;

/**
 * Modo de prueba `?blender=1`: carga el GLB reconstruido en Blender (terreno, montañas, cauces, rocas y vegetación)
 * según la calidad activa y oculta las mallas procedurales equivalentes. El terreno lógico (alturas, colisiones,
 * guardia de caminata) sigue siendo el original, porque el GLB se muestreó de él.
 */
export async function setupBlenderWorld(ctx: GameContext): Promise<void> {
  const prefijo = ARCHIVO[ctx.worldKey] ?? ctx.worldKey;
  const nombre = `models/blender/${prefijo}_escena_${ctx.quality.name}.glb`;
  const container = await LoadAssetContainerAsync(ctx.asset(nombre), ctx.scene);
  container.addAllToScene();

  for (const m of ctx.scene.meshes) {
    if (REEMPLAZADAS.test(m.name) && !container.meshes.includes(m)) {
      m.setEnabled(false);
      m.isVisible = false;
    }
  }

  // Mismos ajustes de niebla que los originales: las montañas no se ven afectadas por la niebla (mountains.ts).
  for (const mat of container.materials) {
    if (!(mat instanceof PBRMaterial)) continue;
    if (mat.name === "montanas") mat.fogEnabled = false;
    if (mat.name === "hojas") mat.albedoColor.scaleInPlace(0.8);
    if (mat.name === "terreno_tolar_export") {
      // detalle fino repetido cada ~3 m sobre el color horneado (el horneado solo llega a ~15 cm/píxel)
      const det = (ctx.world.terrain as { detail?: { sand?: { d: string; size: number } } } | undefined)?.detail?.sand;
      const d = new Texture(ctx.asset(det?.d ?? "img/ps_forest_d.jpg"), ctx.scene);
      d.uScale = d.vScale = 300 / (det?.size ?? 3);
      mat.detailMap.texture = d;
      mat.detailMap.isEnabled = true;
      mat.detailMap.diffuseBlendLevel = 0.35;
      mat.detailMap.bumpLevel = 0;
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
