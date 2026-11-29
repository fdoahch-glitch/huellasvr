import {
  Color3, CubeMapToSphericalPolynomialTools, ImageProcessingConfiguration, PBRMaterial, ReflectionProbe, RenderTargetTexture, Scene, ShadowGenerator,
  StandardMaterial, Vector3, type AbstractMesh, type Material
} from "@babylonjs/core";
import type { WorldId } from "../../domain/worlds";
import type { QualityLevel } from "../../quality";
import type { BuiltWorld } from "./ProceduralWorld";

/**
 * Paso de fotorrealismo:
 * - materiales físicos (PBR) para suelo, montañas, plantas, rocas, troncos y agua;
 * - luz ambiental tomada del propio cielo y montañas de cada mundo (sonda de reflejos), así nada queda negro a la sombra;
 * - sombras reales del sol (dinosaurios, araucarias y troncos) en calidad media y alta;
 * - corrección de color por mundo (tono ACES, contraste, saturación, exposición): cada formación con su propia luz.
 */
interface Grade { exposure: number; contrast: number; saturation: number; hue: number; tintDensity: number; fog: number; env: number }
const GRADE: Record<WorldId, Grade> = {
  tolar: { exposure: 0.9, contrast: 1.2, saturation: 26, hue: 30, tintDensity: 16, fog: 0.55, env: 0.8 },            // desierto rojo, sol cálido y duro
  hornitos: { exposure: 1.1, contrast: 1.12, saturation: 14, hue: 45, tintDensity: 10, fog: 0.6, env: 1 },             // laguna clara de calizas
  toqui: { exposure: 0.95, contrast: 1.18, saturation: -22, hue: 210, tintDensity: 12, fog: 0.6, env: 0.85 },         // ceniza volcánica gris y fría
  "dorotea-superior": { exposure: 1, contrast: 1.12, saturation: 6, hue: 195, tintDensity: 14, fog: 0.7, env: 1 },    // costa y estuario, luz de mar
  "dorotea-inferior": { exposure: 0.98, contrast: 1.18, saturation: 30, hue: 95, tintDensity: 12, fog: 0.45, env: 0.95 } // bosque húmedo, verdes intensos
};

const SKIP = /^(sky|clouds|star|moon|rain|smoke|ptero|ripple|dragonfly|info-card|foot-|reticle|walk-|gaze|poi-|dino-hit|dino-shadow|mountains-haze)/;

export interface PhotoLook { update: (daylight: number) => void; retake: () => void; info: () => { pbr: number; casters: number; environment: boolean }; dispose: () => void }

export function applyPhotoreal(scene: Scene, built: BuiltWorld, id: WorldId, level: QualityLevel, casters: () => AbstractMesh[]): PhotoLook {
  const G = GRADE[id];
  // ---- corrección de color (se aplica dentro de cada material: no cuesta un paso extra y sirve con el casco)
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = G.exposure; ip.contrast = G.contrast;
  ip.colorCurvesEnabled = true;
  ip.colorCurves!.globalSaturation = G.saturation; ip.colorCurves!.globalHue = G.hue; ip.colorCurves!.globalDensity = G.tintDensity;
  ip.vignetteEnabled = false;
  scene.metadata = { ...(scene.metadata ?? {}), fogScale: G.fog }; scene.fogDensity *= G.fog;   // Ambience respeta esta escala

  if (level === "baja") return { update: () => undefined, retake: () => undefined, info: () => ({ pbr: 0, casters: 0, environment: false }), dispose: () => undefined };

  // ---- materiales físicos
  const converted = new Map<Material, PBRMaterial>(), pbrs: PBRMaterial[] = [];
  const toPBR = (mesh: AbstractMesh) => {
    const src = mesh.material;
    if (!(src instanceof StandardMaterial) || src.disableLighting || SKIP.test(mesh.name)) return;
    let pbr = converted.get(src);
    if (!pbr) {
      pbr = new PBRMaterial(`${src.name}-pbr`, scene);
      const water = /^water/.test(mesh.name);
      pbr.albedoTexture = src.diffuseTexture; pbr.bumpTexture = src.bumpTexture;
      if (src.bumpTexture) { pbr.invertNormalMapX = src.invertNormalMapX; pbr.invertNormalMapY = src.invertNormalMapY; }
      const c = src.diffuseColor, top = Math.max(c.r, c.g, c.b, 1);
      pbr.albedoColor = new Color3(c.r / top, c.g / top, c.b / top).scale(Math.min(top, 1.25));   // el original subía el brillo para Lambert
      pbr.metallic = 0; pbr.roughness = water ? 0.06 : /mountains/.test(mesh.name) ? 1 : 0.9;
      pbr.alpha = src.alpha; pbr.transparencyMode = src.transparencyMode; pbr.alphaCutOff = src.alphaCutOff;
      pbr.useAlphaFromAlbedoTexture = src.useAlphaFromDiffuseTexture;
      if (src.transparencyMode === StandardMaterial.MATERIAL_ALPHATEST && src.diffuseTexture) src.diffuseTexture.hasAlpha = true;
      pbr.backFaceCulling = src.backFaceCulling; pbr.twoSidedLighting = !src.backFaceCulling || src.twoSidedLighting;
      pbr.fogEnabled = src.fogEnabled;
      if (water) { pbr.albedoColor = pbr.albedoColor.scale(0.55); pbr.environmentIntensity = 1.4; pbr.alpha = 0.86; }
      // luz que atraviesa hojas y frondas (se ven verdes a contraluz, no negras)
      if (/leaf|frond|fern|araucaria/.test(src.name + mesh.name)) { pbr.subSurface.isTranslucencyEnabled = true; pbr.subSurface.translucencyIntensity = 0.6; pbr.subSurface.tintColor = new Color3(0.55, 0.75, 0.3); }
      converted.set(src, pbr); pbrs.push(pbr);
    }
    mesh.material = pbr;
  };
  scene.meshes.forEach(toPBR);
  // los modelos glTF (dinosaurios) ya vienen en PBR: solo se ajustan
  scene.materials.forEach((m) => { if (m instanceof PBRMaterial && !pbrs.includes(m)) pbrs.push(m); });
  converted.forEach((_p, src) => { if (!scene.meshes.some((m) => m.material === src)) src.dispose(); });

  // ---- luz ambiental desde el propio mundo: una sonda mira cielo, montañas y suelo una sola vez
  const probe = new ReflectionProbe(`env-${id}`, level === "alta" ? 256 : 128, scene, true, false);
  probe.position = new Vector3(0, 3, 0);
  probe.renderList!.push(built.sky.dome, built.sky.clouds);
  // solo cielo y nubes: los materiales físicos leen esta misma sonda y no pueden dibujarse dentro de ella
  probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  scene.environmentTexture = probe.cubeTexture;
  // se vuelve a tomar cuando el cielo y las texturas terminaron de cargar
  // Luz ambiental: armónicos esféricos calculados una vez desde la sonda (no un filtrado por píxel en cada cuadro).
  // Al volver a tomar la sonda (cambio de hora) se recalculan.
  const computeIrradiance = () => {
    const sp = CubeMapToSphericalPolynomialTools.ConvertCubeMapTextureToSphericalPolynomial(probe.cubeTexture);
    void sp?.then((poly) => { if (poly && probe.cubeTexture.getInternalTexture()) probe.cubeTexture.sphericalPolynomial = poly; });
  };
  probe.cubeTexture.onAfterRenderObservable.add(() => window.setTimeout(computeIrradiance, 0));
  const retake = () => probe.cubeTexture.resetRefreshCounter();
  scene.executeWhenReady(retake); const timer = window.setTimeout(retake, 2500);
  for (const p of pbrs) {
    p.realTimeFiltering = false;
    p.checkReadyOnlyOnce = true;   // sus opciones no cambian: no revisarlas en cada cuadro
    p.environmentIntensity = (p.environmentIntensity || 1) * G.env;
  }
  const baseEnv = new Map(pbrs.map((p) => [p, p.environmentIntensity] as const));

  // ---- sombras del sol
  let shadows: ShadowGenerator | null = null;
  const sun = built.sun;
  sun.position = sun.direction.scale(-90);
  shadows = new ShadowGenerator(level === "alta" ? 2048 : 1024, sun);
  // sombras a 30 por segundo: con manadas que se mueven despacio no se nota, y la tarjeta dibuja la mitad
  shadows.getShadowMap()!.refreshRate = 2;
  shadows.usePercentageCloserFiltering = true; shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0015; shadows.normalBias = 0.02; shadows.darkness = 0.25;
  sun.shadowMinZ = 1; sun.shadowMaxZ = 220; sun.autoUpdateExtends = true; sun.autoCalcShadowZBounds = true;
  const addCasters = () => {
    for (const m of casters()) if (!SKIP.test(m.name) && m.isEnabled()) shadows!.addShadowCaster(m, false);
    for (const m of scene.meshes) if (/araucaria|dead_tree/.test(String((m.metadata as { asset?: string } | null)?.asset ?? ""))) shadows!.addShadowCaster(m, false);
  };
  addCasters();
  for (const m of scene.meshes) if (/-terrain$/.test(m.name)) m.receiveShadows = true;
  for (const m of scene.meshes) if ((m.metadata as { asset?: string } | null)?.asset || /^forest-/.test(m.name)) m.receiveShadows = level === "alta";

  return {
    update: (daylight: number) => {   // de noche el cielo no ilumina
      const k = Math.max(0.12, Math.min(1, daylight));
      for (const [p, e] of baseEnv) p.environmentIntensity = e * k;
    },
    retake,
    info: () => ({ pbr: pbrs.length, casters: shadows?.getShadowMap()?.renderList?.length ?? 0, environment: !!scene.environmentTexture }),
    dispose: () => { window.clearTimeout(timer); shadows?.dispose(); probe.dispose(); }
  };
}

