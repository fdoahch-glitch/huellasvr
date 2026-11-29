/// <reference types="vite/client" />
import { Engine, KhronosTextureContainer2, Scene, ScenePerformancePriority, TransformNode, Vector3, PointerEventTypes, type Observer, type PointerInfo } from "@babylonjs/core";
import { worlds, getWorld, type WorldId } from "./domain/worlds";
import { terrainHeight } from "./worlds/common/ProceduralWorld";
import { buildWorld } from "./worlds/WorldFactory";
import { createHerd, type Herd } from "./dinosaurs/Herd";
import { createInfoCard, createFootButton, SPECIES_INFO, type InfoCard } from "./dinosaurs/InfoCard";
import { createAmbience, timeLabel, type Ambience } from "./worlds/common/Ambience";
import { quality } from "./quality";
import { decorateWithAssets } from "./worlds/common/EnvAssets";
import { applyPhotoreal, type PhotoLook } from "./worlds/common/Photoreal";
import { bringToLife, type Life } from "./worlds/common/Life";
import { startPoint } from "./worlds/common/ProceduralWorld";


import { setupWorldControls, type WorldControls } from "./controls/WorldControls";
import "./styles.css";

const home = document.querySelector<HTMLElement>("#home")!;
const explorer = document.querySelector<HTMLElement>("#explorer")!;
const list = document.querySelector<HTMLElement>("#world-list")!;
const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas")!;
const title = document.querySelector<HTMLElement>("#world-title")!;
const subtitle = document.querySelector<HTMLElement>("#world-subtitle")!;
const infoTitle = document.querySelector<HTMLElement>("#info-title")!;
const infoCopy = document.querySelector<HTMLElement>("#info-copy")!;
const evidenceTag = document.querySelector<HTMLElement>("#evidence-tag")!;
const status = document.querySelector<HTMLElement>("#render-status")!;
const backButton = document.querySelector<HTMLButtonElement>("#back-button")!;
const resetButton = document.querySelector<HTMLButtonElement>("#reset-camera")!;
const performanceButton = document.querySelector<HTMLButtonElement>("#performance-button")!;
let lastWorldLoadMs: number | null = null;
let performanceMeasuring = false;

let engine: Engine | null = null;
let scene: Scene | null = null;
let activeWorld: WorldId | null = null;
let activeHerd: Herd | null = null;
let activeCard: InfoCard | null = null;
let activeAmbience: Ambience | null = null;
let activeLook: PhotoLook | null = null;
let activeLife: Life | null = null;
let activeRetake: (() => void) | null = null;
let worldControls: WorldControls | null = null;
let worldLoadSequence = 0;
let pointerObserver: Observer<PointerInfo> | null = null;

const evidenceLabels = {
  "direct-evidence": "Evidencia geológica/paleontológica",
  "scientific-interpretation": "Interpretación científica",
  "artistic-reconstruction": "Reconstrucción artística"
};

function renderWorldCards(): void {
  list.innerHTML = "";
  for (const world of worlds) {
    const card = document.createElement("button");
    card.className = "world-card";
    card.type = "button";
    card.style.setProperty("--world-accent", world.palette.accent);
    card.innerHTML = `<span class="card-number">0${worlds.indexOf(world) + 1}</span><span class="card-landscape"></span><span class="card-content"><strong>${world.title}</strong><small>${world.species}</small><span>${world.subtitle}</span></span><span class="card-arrow">↗</span>`;
    card.addEventListener("click", () => void enterWorld(world.id));
    list.append(card);
  }
}

async function ensureEngine(): Promise<void> {
  if (engine) return;
  status.textContent = "Comprobando WebGL2…";
  engine = new Engine(canvas, true, {
    preserveDrawingBuffer: false,
    stencil: true,
    // no guardar en la memoria del procesador una copia de cada textura y malla por si se pierde el contexto
    // (si Windows reinicia la tarjeta gráfica, la página se recarga sola)
    doNotHandleContextLost: true,
    adaptToDeviceRatio: true,
    antialias: true,
    powerPreference: "high-performance"
  });
  if (import.meta.env.DEV) Object.defineProperty(window, "__HUELLAS_TEST_GPU__", { configurable: true, value: () => {
    const tex = engine!.getLoadedTexturesCache(); let px = 0;
    let compressed = 0;
    for (const t of tex) { const c = !!(t as unknown as { _compression?: string })._compression || (t.format >= 0x83f0 && t.format <= 0x9800); if (c) compressed++; px += (t.width || 0) * (t.height || 0) * (t.isCube ? 6 : 1) * (t.generateMipMaps || c ? 4 / 3 : 1) * (c ? 0.25 : 1); }
    return { textures: tex.length, compressed, textureMB: Math.round(px * 4 / 1e6), scenes: engine!.scenes.length, width: engine!.getRenderWidth(), height: engine!.getRenderHeight(), scaling: engine!.getHardwareScalingLevel(),
      meshes: engine!.scenes[0]?.meshes.length ?? 0, materials: engine!.scenes[0]?.materials.length ?? 0, drawCalls: (engine as unknown as { _drawCalls?: { current: number } })._drawCalls?.current ?? -1 };
  } });
  if (!(engine as Engine & { webGLVersion?: number }).webGLVersion || (engine as Engine & { webGLVersion?: number }).webGLVersion! < 2) {
    engine.dispose(); engine = null;
    throw new Error("Este navegador no ha creado un contexto WebGL2. Prueba con un navegador actualizado y aceleración gráfica habilitada.");
  }
  KhronosTextureContainer2.URLConfig = {   // decodificador de texturas KTX2 servido desde el propio sitio (sirve sin internet en el APK)
    jsDecoderModule: assetHref("ktx2/babylon.ktx2Decoder.js"),
    wasmUASTCToASTC: assetHref("ktx2/uastc_astc.wasm"), wasmUASTCToBC7: assetHref("ktx2/uastc_bc7.wasm"),
    wasmUASTCToRGBA_UNORM: assetHref("ktx2/uastc_rgba8_unorm_v2.wasm"), wasmUASTCToRGBA_SRGB: assetHref("ktx2/uastc_rgba8_srgb_v2.wasm"),
    wasmUASTCToR8_UNORM: assetHref("ktx2/uastc_r8_unorm.wasm"), wasmUASTCToRG8_UNORM: assetHref("ktx2/uastc_rg8_unorm.wasm"),
    jsMSCTranscoder: assetHref("ktx2/msc_basis_transcoder.js"), wasmMSCTranscoder: assetHref("ktx2/msc_basis_transcoder.wasm"),
    wasmZSTDDecoder: assetHref("ktx2/zstddec.wasm")
  };
  // ?texturas=rgba descomprime las texturas al cargar (solo para diagnóstico o pruebas en equipos sin tarjeta gráfica)
  if (new URLSearchParams(location.search).get("texturas") === "rgba") KhronosTextureContainer2.DefaultDecoderOptions.forceRGBA = true;
  fitResolution();
  canvas.addEventListener("webglcontextlost", () => window.setTimeout(() => window.location.reload(), 500));
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", onVisibility);
}

function assetHref(path: string): string { return new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href; }
/** Resolución de dibujo: nítida en pantallas normales, sin dibujar millones de píxeles de más en pantallas 4K. */
function fitResolution(): void {
  if (!engine) return;
  const dpr = window.devicePixelRatio || 1, css = Math.max(1, window.innerWidth * window.innerHeight);
  const budget = quality.level === "alta" ? 4.2e6 : quality.level === "media" ? 2.4e6 : 1.3e6;   // píxeles por cuadro
  const byBudget = Math.sqrt((css * dpr * dpr) / budget);
  engine.setHardwareScalingLevel(Math.min(2.5, Math.max(1, byBudget, dpr > 1.5 ? 1.25 : 1)));
}
/** Como mucho unos 60 cuadros por segundo: en monitores de 120 o 144 Hz la tarjeta no trabaja el doble para nada. */
let lastFrame = 0;
function renderFrame(): void {
  const now = performance.now();
  if (now - lastFrame < 1000 / 61) return;
  lastFrame = now; scene?.render();
}
function resize(): void { fitResolution(); engine?.resize(); }
function onVisibility(): void {
  if (!engine) return;
  if (document.hidden) engine.stopRenderLoop();
  else if (scene) engine.runRenderLoop(renderFrame);
}

async function enterWorld(id: WorldId): Promise<void> {
  if (performanceMeasuring) return;
  const loadStartedAt = performance.now();
  const requestId = ++worldLoadSequence;
  const setReady = (ready: boolean) => {   // casco y medición solo cuando el mundo terminó de cargar
    performanceButton.disabled = !ready;
    const cb = document.querySelector<HTMLButtonElement>("#cardboard-button"); if (cb) cb.disabled = !ready;
  };
  setReady(false);
  try {
    status.textContent = "Construyendo paisaje…";
    await ensureEngine();
    if (requestId !== worldLoadSequence) return;
    disposeWorld(false);
    activeWorld = id;
    const worldScene = new Scene(engine!);
    // Babylon: sin búsqueda bajo el puntero al mover, estado de dibujo reutilizado entre cuadros
    worldScene.performancePriority = ScenePerformancePriority.Intermediate;
    worldScene.skipPointerMovePicking = true;
    scene = worldScene;
    const built = buildWorld(scene, id);
    // Only the small POI markers need ray-picking; skip terrain and decorative geometry.
    const isLandmark = (mesh: { metadata?: unknown }) => Boolean((mesh.metadata as { poiId?: string } | null)?.poiId);
    scene.pointerDownPredicate = isLandmark;
    scene.pointerUpPredicate = isLandmark;
    scene.skipPointerMovePicking = true;
    const worldDef = getWorld(id);
    let herd: Herd | null = null, card: InfoCard | null = null;
    const foot = new Map<number, { seconds: number; activate: () => void }>();
    const controls = await setupWorldControls(worldScene, canvas, status, {
      groundHeight: (x, z) => terrainHeight(worldDef, x, z),
      isGround: (mesh) => mesh.name === `${worldDef.id}-terrain`,
      start: startPoint(built.habitat, built.terrain), lookAt: new Vector3(built.habitat.herd.center[0], 0, built.habitat.herd.center[1]), walkRadius: 30, dwellSeconds: 3,
      hotspot: (mesh) => {
        if (card && mesh === card.mesh) return card.visible ? { seconds: 1.5, activate: () => card!.hide() } : null;
        const f = foot.get(mesh.uniqueId); if (f) return f;
        const dino = herd?.dinoOf(mesh);
        if (dino) return { seconds: 2.5, activate: () => { herd!.inspect(dino); card!.show(dino.species, dino.node.position); } };
        return null;
      }
    });
    if (requestId !== worldLoadSequence) { controls.dispose(); return; }
    worldControls = controls;
    setReady(false);   // los controles habilitan el casco al crearse; se espera a que llegue la manada
    status.textContent = "Plantando araucarias y helechos…";
    await decorateWithAssets(worldScene, built.root, id, built.habitat, built.terrain, quality.factor, startPoint(built.habitat, built.terrain));
    if (requestId !== worldLoadSequence) return;
    status.textContent = "Llegando la manada…";
    herd = await createHerd(worldScene, built.habitat, built.terrain, () => controls.camera.position, quality.factor);
    if (requestId !== worldLoadSequence) { herd.dispose(); return; }
    card = createInfoCard(worldScene, () => controls.camera);
    status.textContent = "Ajustando luz y sombras…";
    const baseDaylight = built.hemi.intensity;
    const look = applyPhotoreal(worldScene, built, id, quality.level, () => herd!.dinos.flatMap((d) => d.node.getChildMeshes()));
    const ambience = createAmbience(worldScene, built, () => controls.camera);
    const life = bringToLife(worldScene, built, id, quality.level, () => controls.camera);
    const retakeLight = () => window.setTimeout(() => look.retake(), 4500);   // la luz del cielo se vuelve a tomar al cambiar la hora
    const footRoot = new TransformNode("foot-menu", worldScene);
    const buttons = [
      createFootButton(worldScene, "volver", "⬅ Volver", () => backButton.click()),
      createFootButton(worldScene, "hora", timeLabel(ambience.mode) + " Hora", () => { const m = ambience.cycleTime(); buttons[1].setLabel(timeLabel(m) + " Hora"); syncWeatherButtons(); retakeLight(); }),
      createFootButton(worldScene, "lluvia", "🌧 Lluvia", () => { const on = ambience.toggleRain(); buttons[2].setLabel(on ? "☂️ Parar" : "🌧 Lluvia"); syncWeatherButtons(); })
    ];
    buttons.forEach((b, i) => { b.mesh.parent = footRoot; b.mesh.position.set((i - 1) * 1.1, 0.12, -0.95); b.mesh.rotation.x = Math.PI / 2 - 0.3; foot.set(b.mesh.uniqueId, { seconds: 3, activate: b.activate }); });
    worldScene.onBeforeRenderObservable.add(() => {
      const dt = worldScene.getEngine().getDeltaTime() / 1000;
      herd?.update(dt); ambience.update(dt); look.update(built.hemi.intensity / baseDaylight); life.update(dt, ambience.wind, ambience.night, ambience.rainAmount);
      const c = controls.camera.position, yaw = controls.camera.rotationQuaternion ? controls.camera.rotationQuaternion.toEulerAngles().y : controls.camera.rotation.y;
      footRoot.position.set(c.x, c.y - 1.6, c.z); footRoot.rotation.y = yaw;
    });
    activeHerd = herd; activeCard = card; activeAmbience = ambience; activeLook = look; activeLife = life; activeRetake = retakeLight;
    if (import.meta.env.DEV) {
      Object.defineProperty(window, "__HUELLAS_TEST_PICK__", { configurable: true, value: (x: number, y: number) => { const r = worldScene.pick(x, y, (m) => m.isVisible && m.isEnabled(), false, controls.camera); return r?.hit ? { name: r.pickedMesh?.name, d: r.distance } : null; } });
      Object.defineProperty(window, "__HUELLAS_TEST_CLEAR_VIEW__", { configurable: true, value: (keepDinos = false) => { if (!keepDinos) herd!.dinos.forEach((d) => d.node.setEnabled(false)); card!.hide(); } });
      Object.defineProperty(window, "__HUELLAS_TEST_HERD__", { configurable: true, value: () => ({ count: herd!.dinos.length, dinos: herd!.debug(), look: look.info(), card: card!.visible }) });
      Object.defineProperty(window, "__HUELLAS_TEST_CAMERA__", {
        configurable: true,
        value: () => { const c = controls.camera, q = c.rotationQuaternion; const r = q ? q.toEulerAngles() : c.rotation;
          return { x: c.position.x, y: c.position.y, z: c.position.z, yaw: r.y, pitch: r.x, ground: terrainHeight(worldDef, c.position.x, c.position.z), rigCameraCount: c._rigCameras.length, rigMode: c.cameraRigMode, cardboard: controls.isCardboard() }; }
      });

    }
    const definition = worlds.find((item) => item.id === id)!;
    title.textContent = definition.title;
    subtitle.textContent = `${definition.species} · ${definition.period}`;
    infoTitle.textContent = "Bienvenido a " + definition.title;
    infoCopy.textContent = definition.summary;
    evidenceTag.textContent = "Paisaje reconstruido a partir de evidencia";
    home.classList.add("hidden"); explorer.classList.remove("hidden");
    engine!.resize();
    if (pointerObserver !== null) scene.onPointerObservable.remove(pointerObserver);
    pointerObserver = scene.onPointerObservable.add((pointer) => {
      if (pointer.type !== PointerEventTypes.POINTERPICK || !pointer.pickInfo?.hit) return;
      const metadata = pointer.pickInfo.pickedMesh?.metadata as { poiId?: string; worldId?: string } | undefined;
      if (!metadata?.poiId || metadata.worldId !== activeWorld) return;
      const poi = definition.landmarks.find((item) => item.id === metadata.poiId);
      if (!poi) return;
      infoTitle.textContent = poi.title;
      infoCopy.textContent = poi.description;
      evidenceTag.textContent = evidenceLabels[poi.evidence];
    });
    engine!.runRenderLoop(renderFrame);
    lastWorldLoadMs = performance.now() - loadStartedAt;
    status.textContent = `Dinosaurio cargado · manada de ${herd.dinos.length} ${SPECIES_INFO[built.habitat.key].name} · mira o toca uno para ver su ficha`;
    infoTitle.textContent = built.habitat.name;
    infoCopy.textContent = built.habitat.welcome;
    syncWeatherButtons();
    canvas.addEventListener("pointerdown", startAudioOnce, { once: true });
    setReady(true);
  } catch (error) {
    // A stale request must never dispose or hide a newer world.
    if (requestId !== worldLoadSequence) return;
    disposeWorld(false);
    setReady(true);
    home.classList.remove("hidden"); explorer.classList.add("hidden");
    const message = error instanceof Error ? error.message : "No se pudo iniciar el escenario.";
    window.alert(message);
    status.textContent = "No se pudo iniciar";
  }
}

function disposeWorld(invalidatePendingLoads = true): void {
  if (invalidatePendingLoads) worldLoadSequence++;
  if (import.meta.env.DEV) { const w = window as Window & { __HUELLAS_TEST_CAMERA__?: () => unknown; __HUELLAS_TEST_HERD__?: () => unknown }; delete w.__HUELLAS_TEST_CAMERA__; delete w.__HUELLAS_TEST_HERD__; delete (w as Window & { __HUELLAS_TEST_CLEAR_VIEW__?: unknown }).__HUELLAS_TEST_CLEAR_VIEW__; }
  worldControls?.dispose();
  worldControls = null;
  activeHerd?.dispose(); activeHerd = null;
  activeCard?.dispose(); activeCard = null;
  activeAmbience?.dispose(); activeAmbience = null;
  activeLook?.dispose(); activeLook = null;
  activeLife?.dispose(); activeLife = null; activeRetake = null;
  if (scene) {
    if (pointerObserver !== null) scene.onPointerObservable.remove(pointerObserver);
    pointerObserver = null;
    scene.dispose();
    scene = null;
  }
  if (engine) engine.stopRenderLoop();
  activeWorld = null;
}

performanceButton.addEventListener("click", async () => {
  if (!engine || !scene || !activeWorld || performanceMeasuring) {
    if (!performanceMeasuring) window.alert("Abre un mundo antes de medir el rendimiento.");
    return;
  }
  const measuredWorld = activeWorld;
  const measuredLoadMs = lastWorldLoadMs;
  const measuredScene = scene;
  const measuredEngine = engine;
  const originalLabel = performanceButton.textContent;
  const backWasDisabled = backButton.disabled;
  const cardboardButton = document.querySelector<HTMLButtonElement>("#cardboard-button");
  const cardboardWasDisabled = cardboardButton?.disabled ?? false;
  const resetWasDisabled = resetButton.disabled;
  const frameTimes: number[] = [];
  const warmupMs = 2000;
  const measurementMs = 10000;
  const startedAt = performance.now();
  let observer: Observer<Scene> | null = null;
  performanceMeasuring = true;
  performanceButton.disabled = true;
  performanceButton.textContent = "Preparando medición…";
  backButton.disabled = true;
  resetButton.disabled = true;
  if (cardboardButton) cardboardButton.disabled = true;
  try {
    performanceButton.textContent = "Estabilizando…";
    observer = measuredScene.onBeforeRenderObservable.add(() => {
      const elapsed = performance.now() - startedAt;
      if (elapsed >= warmupMs && elapsed < warmupMs + measurementMs) {
        const frameMs = measuredEngine.getDeltaTime();
        if (Number.isFinite(frameMs) && frameMs > 0) frameTimes.push(frameMs);
      }
    });
    await new Promise<void>((resolve) => window.setTimeout(resolve, warmupMs + measurementMs));
    const elapsedMs = performance.now() - startedAt;
    const sorted = [...frameTimes].sort((a, b) => a - b);
    const averageFrameMs = frameTimes.length ? frameTimes.reduce((sum, value) => sum + value, 0) / frameTimes.length : null;
    const p95FrameMs = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] : null;
    const averageFps = averageFrameMs ? 1000 / averageFrameMs : null;
    const p95Fps = p95FrameMs ? 1000 / p95FrameMs : null;
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const gl = measuredEngine.getRenderingCanvas()?.getContext("webgl2") as WebGL2RenderingContext | null;
    const debugInfo = gl?.getExtension("WEBGL_debug_renderer_info");
    const gpu = debugInfo ? gl?.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : "No disponible en este navegador";
    const memoryText = memory
      ? `${(memory.usedJSHeapSize / 1048576).toFixed(1)} MB usados / ${(memory.totalJSHeapSize / 1048576).toFixed(1)} MB asignados (heap JS)`
      : "No disponible: el navegador no expone performance.memory";
    const rows: Array<[string, string]> = [
      ["Fecha", new Date().toLocaleString()],
      ["Mundo medido", measuredWorld],
      ["Estabilización previa", `${warmupMs / 1000} s`],
      ["Duración de medición", `${(elapsedMs - warmupMs) / 1000} s`],
      ["FPS promedio calculado por tiempo de frame", averageFps === null ? "No disponible" : averageFps.toFixed(1)],
      ["FPS equivalente al percentil 95 de frame-time", p95Fps === null ? "No disponible" : p95Fps.toFixed(1)],
      ["Frame-time promedio", averageFrameMs === null ? "No disponible" : `${averageFrameMs.toFixed(2)} ms`],
      ["Frame-time p95", p95FrameMs === null ? "No disponible" : `${p95FrameMs.toFixed(2)} ms`],
      ["Frames registrados", String(frameTimes.length)],
      ["Carga del mundo (última entrada)", measuredLoadMs === null ? "No registrada" : `${measuredLoadMs.toFixed(0)} ms`],
      ["Memoria JavaScript", memoryText],
      ["GPU", String(gpu ?? "No disponible en este navegador")],
      ["Navegador", navigator.userAgent],
      ["Plataforma", navigator.platform || "No informada"],
      ["Pantalla", `${window.innerWidth} × ${window.innerHeight} · DPR ${window.devicePixelRatio}`],
      ["WebGL", "WebGL2"],
      ["Métricas no medidas", "CPU, GPU time, VRAM y memoria física del dispositivo no son expuestas de forma fiable por los navegadores web."]
    ];
    const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Informe de rendimiento HUELLAS VR</title><style>body{font:16px system-ui;max-width:850px;margin:40px auto;padding:0 18px;color:#20352d}h1{color:#17664c}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #d9e2dc;vertical-align:top}td:first-child{font-weight:700;width:38%}p{line-height:1.5;color:#53665d}</style><h1>HUELLAS VR — Informe de rendimiento</h1><p>Medición local de un solo mundo. Se descartan los primeros dos segundos para estabilización. Los frame-times se capturan desde el ciclo de renderizado de Babylon.js. Los resultados dependen del equipo, navegador, temperatura y carga del sistema.</p><table>${rows.map(([key, value]) => `<tr><td>${escapeHtml(key)}</td><td>${escapeHtml(value)}</td></tr>`).join("")}</table><p>Las métricas no disponibles se identifican expresamente. No se mide CPU, tiempo GPU, VRAM ni memoria física. El informe no se envía a ningún servidor.</p></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = `huellas-vr-rendimiento-${new Date().toISOString().replace(/[:.]/g, "-")}.html`;
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
    status.textContent = frameTimes.length
      ? `Medición lista · ${averageFps!.toFixed(1)} FPS promedio · ${frameTimes.length} frames`
      : "Informe descargado · no se registraron frames; revisa si la pestaña estuvo en segundo plano";
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido";
    status.textContent = `No se pudo generar el informe: ${message}`;
    window.alert("No se pudo completar la medición de rendimiento. " + message);
  } finally {
    if (observer) measuredScene.onBeforeRenderObservable.remove(observer);
    performanceMeasuring = false;
    performanceButton.disabled = false;
    performanceButton.textContent = originalLabel;
    backButton.disabled = backWasDisabled;
    resetButton.disabled = resetWasDisabled;
    if (cardboardButton) cardboardButton.disabled = cardboardWasDisabled;
  }
});

backButton.addEventListener("click", () => {
  disposeWorld();
  explorer.classList.add("hidden");
  home.classList.remove("hidden");
});
// ---------- Hora, lluvia, sonido y calidad ----------
const timeButton = document.querySelector<HTMLButtonElement>("#time-button");
const rainButton = document.querySelector<HTMLButtonElement>("#rain-button");
const soundButton = document.querySelector<HTMLButtonElement>("#sound-button");
const qualityButton = document.querySelector<HTMLButtonElement>("#quality-button");
function syncWeatherButtons(): void {
  if (!activeAmbience) return;
  if (timeButton) timeButton.textContent = timeLabel(activeAmbience.mode);
  if (rainButton) rainButton.setAttribute("aria-pressed", String(activeAmbience.raining));
  if (soundButton) soundButton.textContent = activeAmbience.muted ? "🔇" : "🔊";
}
function startAudioOnce(): void { activeAmbience?.startAudio(); }
timeButton?.addEventListener("click", () => { activeAmbience?.cycleTime(); syncWeatherButtons(); activeRetake?.(); });
rainButton?.addEventListener("click", () => { activeAmbience?.toggleRain(); syncWeatherButtons(); });
soundButton?.addEventListener("click", () => { activeAmbience?.toggleSound(); syncWeatherButtons(); });
if (qualityButton) {
  qualityButton.textContent = "⚙ " + quality.level;
  qualityButton.addEventListener("click", () => { const level = quality.next(); qualityButton.textContent = "⚙ " + level; if (activeWorld) void enterWorld(activeWorld); });
}

resetButton.addEventListener("click", () => worldControls?.reset());
window.addEventListener("pagehide", () => {
  disposeWorld();
  engine?.dispose();
  engine = null;
  window.removeEventListener("resize", resize);
  document.removeEventListener("visibilitychange", onVisibility);
});

renderWorldCards();