import {
  EquiRectangularCubeTexture,
  ImageProcessingConfiguration,
  InstancedMesh,
  Material,
  Mesh,
  PBRMaterial,
  RenderTargetTexture,
  ShadowGenerator,
  ColorCurves,
  StandardMaterial,
  Vector3,
  type AbstractMesh,
  type BaseTexture
} from "@babylonjs/core";
import type { GameContext } from "../context";
import { parseSun } from "../createContext";
import { atmosState } from "./state";
import { CONTRASTE_BASE, SAT_BASE } from "./paletas";
import { hyp } from "../world/hyp";
import { panoramaEntorno } from "../world/cielos";
import { setupBloom } from "./bloom";

/** Exposicion de three.js (1.7) -> Babylon: three divide por 0.6 dentro de su ACES. */
const EXPOSURE = 1.7 / 0.6;
const GROUND_RE = /^(ground|terrain)/i;

/** Tone mapping ACES + sombras reales del sol que siguen al jugador (cacheadas) + luz ambiente del panorama. */
export async function setupRealism(ctx: GameContext): Promise<void> {
  const { scene, world } = ctx;
  const S = atmosState(ctx);

  const ipc = scene.imageProcessingConfiguration;
  ipc.toneMappingEnabled = true;
  ipc.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ipc.exposure = EXPOSURE;
  // Corrección de color barata (se calcula dentro del mismo shader): contraste y saturación contenidos para que se vea natural (paletas.ts)
  ipc.contrast = CONTRASTE_BASE;
  const cc = new ColorCurves();
  cc.globalSaturation = SAT_BASE;
  ipc.colorCurves = cc;
  ipc.colorCurvesEnabled = true;
  // Viñeta suave (en el mismo shader, casi sin costo): oscurece los bordes y centra la mirada. Se apaga en el modo visor
  // porque con dos vistas lado a lado la viñeta no se reparte por ojo.
  const conViñeta = new URLSearchParams(location.search).get("vig") !== "0";
  ipc.vignetteEnabled = conViñeta;
  const alEntrar = (): void => { ipc.vignetteEnabled = false; };
  const alSalir = (): void => { ipc.vignetteEnabled = conViñeta; };
  ctx.events.addEventListener("enter-vr", alEntrar);
  ctx.events.addEventListener("exit-vr", alSalir);
  ctx.onDispose(() => { ctx.events.removeEventListener("enter-vr", alEntrar); ctx.events.removeEventListener("exit-vr", alSalir); });
  ipc.vignetteWeight = 1.1;
  ipc.vignetteStretch = 0.1;
  ipc.vignetteCameraFov = 0.6;
  ipc.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
  ipc.isEnabled = true;
  S.exposure = EXPOSURE;

  const unlitDone = new WeakSet<Material>();
  /** Materiales sin luz (cielo, sprites, lineas) no pasan por tone mapping, como toneMapped:false del original. */
  const markUnlit = (): void => {
    for (const m of scene.materials) {
      if (unlitDone.has(m)) continue;
      unlitDone.add(m);
      if (m instanceof StandardMaterial && m.disableLighting) m.imageProcessingConfiguration = S.noTone;
    }
    const dm = (ctx as GameContext & { sky?: { dome: Mesh } }).sky?.dome.material;
    if (dm && !unlitDone.has(dm)) {
      unlitDone.add(dm);
      if (dm instanceof StandardMaterial || dm instanceof PBRMaterial) dm.imageProcessingConfiguration = S.noTone;
    }
  };

  let envTex: BaseTexture | null = null;
  if (world.panorama) {
    try {
      const movil = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
      envTex = new EquiRectangularCubeTexture(ctx.asset(panoramaEntorno(ctx)!), scene, movil ? 64 : 128);
      if (movil) {
        // Celular (Mali): la luz de entorno en los 60 materiales PBR costaba ~12 fps en la prueba de rendimiento.
        // Solo el agua conserva el reflejo del entorno; el resto se compensa con un poco más de luz ambiente.
        for (const m of scene.materials) if (m instanceof PBRMaterial && /^agua/i.test(m.name)) m.reflectionTexture = envTex;
        scene.onNewMaterialAddedObservable.add((m) => { if (m instanceof PBRMaterial && /^agua/i.test(m.name)) m.reflectionTexture = envTex; });
        ctx.lights.hemi.intensity *= 1.12;
      } else {
        scene.environmentTexture = envTex;
        scene.environmentIntensity = 0.3;
      }
    } catch (e) {
      console.warn("ibl", e);
    }
  }

  S.prepararMateriales = markUnlit;
  if (ctx.quality.name === "baja") {
    let n = 0, acc = 0;
    ctx.onFrame((dt) => {
      acc += dt;
      if (acc < 0.15) return;
      acc = 0;
      if (n < 40 || n % 20 === 0) markUnlit();
      n++;
    });
    ctx.onDispose(() => envTex?.dispose());
    return;
  }

  setupBloom(ctx);

  const dyn = new URLSearchParams(location.search).get("shadow") === "dyn";
  const sun = ctx.lights.sun;
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  sun.orthoLeft = -48;
  sun.orthoRight = 48;
  sun.orthoTop = 48;
  sun.orthoBottom = -48;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 160;
  const sg = new ShadowGenerator(ctx.quality.name === "alta" && !/Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) ? 2048 : 1024, sun);
  sg.usePercentageCloserFiltering = true;
  sg.filteringQuality = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) ? ShadowGenerator.QUALITY_LOW : ctx.quality.name === "alta" ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
  sg.bias = 0.0006;
  sg.normalBias = 0.02;
  const map = sg.getShadowMap();
  if (!map) throw new Error("Sin shadow map");
  map.refreshRate = dyn ? RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME : RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  ctx.shadow.generator = sg;

  const off = parseSun(world.sun.pos);
  const casters = new Set<AbstractMesh>();
  let dirty = true;
  const last = new Vector3(1e9, 0, 1e9);

  // Proyectan sombra real solo lo fijo (instancias de flora y terreno); lo que se mueve usa sombra fantasma.
  const markMeshes = (): void => {
    for (const mesh of scene.meshes) {
      if (!(mesh instanceof Mesh || mesh instanceof InstancedMesh)) continue;
      const m = mesh.material;
      if (!m || mesh.name === "stars" || mesh.name === "rain") continue;
      if ((m instanceof StandardMaterial && m.disableLighting) || (m.needAlphaBlending() && !m.needAlphaTesting())) continue;
      if (/^(montanas|mountains)$/.test(mesh.name)) continue;   // lejos del mapa de sombras (±48 m): no la recibe
      if (!mesh.receiveShadows) mesh.receiveShadows = true;
      const src: Mesh = mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh;
      const fixed = dyn || mesh instanceof InstancedMesh || src.hasThinInstances || GROUND_RE.test(mesh.name);
      if (fixed && !casters.has(src)) {
        casters.add(src);
        sg.addShadowCaster(src, false);
        dirty = true;
      }
    }
  };

  S.prepararMateriales = (): void => { markUnlit(); markMeshes(); };
  let n = 0, acc = 0;
  ctx.onFrame((dt) => {
    acc += dt;
    if (acc < 0.15) return;
    acc = 0;
    if (n < 40 || n % 20 === 0) { markUnlit(); markMeshes(); }
    n++;
    const v = ctx.camera.globalPosition;
    if (dyn) {
      sun.position.set(v.x + off.x, off.y, v.z + off.z);
      return;
    }
    // sombra guardada: se redibuja solo si caminaste > 15 m (cada redibujo es un tirón: menos veces = menos tirones; el mapa cubre 48 m a cada lado), aparecieron objetos nuevos o durante la carga
    const mv = hyp(v.x - last.x, v.z - last.z);
    // Durante la carga el mapa se redibujaba cada 0,6 s (hasta 13 s): cada redibujo es un tirón de 30-90 ms en Mali y caía justo en la
    // medición inicial. Ahora solo se redibuja al aparecer casters nuevos (dirty), al caminar > 15 m y dos veces de repaso (a ~2 s y ~6 s).
    const repaso = n === 14 || n === 40;
    if (mv > 15 || dirty || repaso) {
      dirty = false;
      last.set(v.x, 0, v.z);
      sun.position.set(Math.round(v.x) + off.x, off.y, Math.round(v.z) + off.z);
      map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      map.resetRefreshCounter();
    }
  });

  ctx.onDispose(() => {
    sg.dispose();
    ctx.shadow.generator = null;
    envTex?.dispose();
  });
}
