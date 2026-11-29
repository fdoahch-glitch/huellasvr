import {
  Camera, Color3, Mesh, MeshBuilder, Quaternion, Scene, StandardMaterial, UniversalCamera, Vector3, type AbstractMesh, type Observer
} from "@babylonjs/core";
import { deviceQuaternion, isUsableOrientation, withYawOffset, yawOf, type Quat } from "./orientation";

/**
 * Exploración en primera persona (como la versión original):
 * - Mirar: arrastrar (dedo o ratón), flechas ◀ ▶ o, en el casco, mover la cabeza.
 * - Caminar: tocar el suelo, mirar el suelo 3 segundos (punto central), teclas W/S o botones ▲ ▼.
 * - El paseo queda dentro de un área de 60 m (radio 30 m).
 */
export interface WorldControls {
  camera: UniversalCamera;
  reset: () => void;
  isCardboard: () => boolean;
  exitCardboard: () => void;
  dispose: () => void;
}
export interface FirstPersonOptions {
  groundHeight: (x: number, z: number) => number;
  isGround: (mesh: AbstractMesh) => boolean;
  start: Vector3;
  lookAt: Vector3;
  walkRadius?: number;
  eyeHeight?: number;
  dwellSeconds?: number;
  /** Objetos que se activan mirándolos (dinosaurios, ficha, botones del suelo) o tocándolos. */
  hotspot?: (mesh: AbstractMesh) => { seconds: number; activate: () => void } | null;
}
type Direction = "left" | "right" | "up" | "down";

const keyDirections: Record<string, Direction> = {
  ArrowLeft: "left", a: "left", A: "left",
  ArrowRight: "right", d: "right", D: "right",
  ArrowUp: "up", w: "up", W: "up",
  ArrowDown: "down", s: "down", S: "down"
};
const WALK_SPEED = 3.2;     // m/s al ir hacia un punto
const STEP_SPEED = 2.6;     // m/s con teclado o botones
const TURN_SPEED = 1.6;     // rad/s
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export async function setupWorldControls(
  scene: Scene, canvas: HTMLCanvasElement, status: HTMLElement, options: FirstPersonOptions
): Promise<WorldControls> {
  const eye = options.eyeHeight ?? 1.6, radius = options.walkRadius ?? 30, dwellNeeded = options.dwellSeconds ?? 3;
  const camera = new UniversalCamera("first-person", options.start.clone(), scene);
  camera.inputs.clear();
  camera.minZ = 0.1; camera.maxZ = 900; camera.fov = 1.2;
  const faceTowards = (target: Vector3) => {
    camera.rotation.y = Math.atan2(target.x - camera.position.x, target.z - camera.position.z);
    camera.rotation.x = 0.08;
  };
  const placeOnGround = (x: number, z: number) => camera.position.set(x, options.groundHeight(x, z) + eye, z);
  placeOnGround(options.start.x, options.start.z);
  faceTowards(options.lookAt);
  scene.activeCamera = camera;

  // ---------- Caminar ----------
  let walkTarget: Vector3 | null = null;
  const insideArea = (x: number, z: number) => Math.hypot(x, z) <= radius;
  const walkTo = (point: Vector3) => {
    let x = point.x, z = point.z; const d = Math.hypot(x, z);
    if (d > radius) { x *= radius / d; z *= radius / d; }
    walkTarget = new Vector3(x, 0, z);
  };
  /** Primer punto donde un rayo toca el suelo: pasos de 0,5 m y luego bisección (precisión de centímetros). */
  const groundAlong = (o: Vector3, d: Vector3, maxDist: number): { point: Vector3; distance: number } | null => {
    let prev = 0;
    for (let t = 0.5; t <= maxDist; t += 0.5) {
      if (o.y + d.y * t <= options.groundHeight(o.x + d.x * t, o.z + d.z * t)) {
        let lo = prev, hi = t;
        for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (o.y + d.y * m <= options.groundHeight(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m; }
        return { point: new Vector3(o.x + d.x * hi, o.y + d.y * hi, o.z + d.z * hi), distance: hi };
      }
      prev = t;
    }
    return null;
  };
  const step = (dx: number, dz: number) => {
    let x = camera.position.x + dx, z = camera.position.z + dz;
    if (!insideArea(x, z)) { const d = Math.hypot(x, z); x *= radius / d; z *= radius / d; }
    placeOnGround(x, z);
  };

  // ---------- Retícula central y marcador de destino (3D: se ven también en el casco) ----------
  const reticleMat = new StandardMaterial("reticle-mat", scene);
  reticleMat.emissiveColor = new Color3(1, 1, 1); reticleMat.disableLighting = true; reticleMat.alpha = 0.85;
  const reticle = MeshBuilder.CreateTorus("reticle", { diameter: 0.045, thickness: 0.007, tessellation: 32 }, scene);
  reticle.material = reticleMat; reticle.parent = camera; reticle.position.set(0, 0, 1.5); reticle.rotation.x = Math.PI / 2;
  reticle.isPickable = false; reticle.renderingGroupId = 2;
  const fillMat = new StandardMaterial("reticle-fill", scene);
  fillMat.emissiveColor = Color3.FromHexString("#ffd45a"); fillMat.disableLighting = true;
  const fill = MeshBuilder.CreateDisc("reticle-fill", { radius: 0.02, tessellation: 32 }, scene);
  fill.material = fillMat; fill.parent = camera; fill.position.set(0, 0, 1.49); fill.isPickable = false; fill.renderingGroupId = 2; fill.scaling.setAll(0.001);
  const markerMat = new StandardMaterial("walk-marker", scene);
  markerMat.emissiveColor = Color3.FromHexString("#ffd45a"); markerMat.disableLighting = true; markerMat.alpha = 0.75;
  const marker = MeshBuilder.CreateTorus("walk-marker", { diameter: 0.9, thickness: 0.07, tessellation: 40 }, scene);
  marker.material = markerMat; marker.isPickable = false; marker.isVisible = false;

  const pickable = (m: AbstractMesh) => m.isEnabled() && m.isVisible !== false && (options.isGround(m) || !!(m.metadata as { poiId?: string } | null)?.poiId || !!options.hotspot?.(m));
  // ---------- Mirar arrastrando y tocar para caminar ----------
  let drag: { id: number; x: number; y: number; moved: number } | null = null;
  const onPointerDown = (e: PointerEvent) => { if (cardboard) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture?.(e.pointerId); };
  const onPointerMove = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId || cardboard) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = 2.6 / Math.max(320, canvas.clientWidth);
    camera.rotation.y -= dx * k; camera.rotation.x = clamp(camera.rotation.x - dy * k, -1.25, 1.25);
    dwell = 0;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const wasTap = drag.moved < 10; drag = null;
    if (!wasTap || cardboard) return;
    const rect = canvas.getBoundingClientRect();
    const pick = scene.pick(e.clientX - rect.left, e.clientY - rect.top, pickable, false, camera);
    if (!pick?.hit || !pick.pickedMesh) return;
    if ((pick.pickedMesh.metadata as { poiId?: string } | null)?.poiId) return;   // los hitos los atiende la escena
    const spot = options.hotspot?.(pick.pickedMesh);
    if (spot) spot.activate();
    else if (pick.pickedPoint) walkTo(pick.pickedPoint);
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);

  // ---------- Teclado ----------
  // El movimiento se cuenta por tiempo real pulsado (no por cuadros): un toque corto durante un cuadro lento
  // (por ejemplo, mientras se preparan los sombreadores en un celular) igual mueve y gira.
  const activeKeys = new Map<string, number>();   // tecla → desde cuándo falta aplicar (ms)
  const applyFor = (direction: Direction, seconds: number) => {
    const t = Math.min(seconds, 1);
    if (direction === "left" || direction === "right") { if (!camera.rotationQuaternion) camera.rotation.y += (direction === "left" ? -1 : 1) * TURN_SPEED * t; }
    else {
      walkTarget = null;
      const yaw = camera.rotationQuaternion ? camera.rotationQuaternion.toEulerAngles().y : camera.rotation.y, m = direction === "up" ? 1 : -1;
      step(Math.sin(yaw) * m * STEP_SPEED * t, Math.cos(yaw) * m * STEP_SPEED * t);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!keyDirections[event.key] || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|BUTTON|SELECT/.test(event.target.tagName))) return;
    event.preventDefault(); if (!activeKeys.has(event.key)) activeKeys.set(event.key, performance.now());
  };
  const onKeyUp = (event: KeyboardEvent) => {
    const since = activeKeys.get(event.key); activeKeys.delete(event.key);
    if (since !== undefined) applyFor(keyDirections[event.key], (performance.now() - since) / 1000);
  };
  const onBlur = () => activeKeys.clear();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // ---------- Botones táctiles: ▲ avanzar, ▼ retroceder, ◀ ▶ girar ----------
  const touchPad = document.querySelector<HTMLElement>("#touch-controls");
  const touchButtons = [...(touchPad?.querySelectorAll<HTMLElement>("[data-control]") ?? [])];
  const held = new Map<Direction, number>();   // dirección → desde cuándo falta aplicar (ms)
  const touchHandlers = new Map<HTMLElement, { pointerdown: (e: PointerEvent) => void; pointerup: () => void; pointercancel: () => void; lostpointercapture: () => void; contextmenu: (e: MouseEvent) => void }>();
  for (const button of touchButtons) {
    const direction = button.dataset.control as Direction | undefined;
    if (!direction) continue;
    const release = () => { const since = held.get(direction); held.delete(direction); button.classList.remove("pressed"); if (since !== undefined) applyFor(direction, (performance.now() - since) / 1000); };
    const handlers = {
      pointerdown: (e: PointerEvent) => { e.preventDefault(); button.setPointerCapture(e.pointerId); if (!held.has(direction)) held.set(direction, performance.now()); button.classList.add("pressed"); },
      pointerup: release, pointercancel: release, lostpointercapture: release,
      contextmenu: (e: MouseEvent) => e.preventDefault()
    };
    touchHandlers.set(button, handlers);
    button.addEventListener("pointerdown", handlers.pointerdown);
    button.addEventListener("pointerup", handlers.pointerup);
    button.addEventListener("pointercancel", handlers.pointercancel);
    button.addEventListener("lostpointercapture", handlers.lostpointercapture);
    button.addEventListener("contextmenu", handlers.contextmenu);
  }

  // ---------- Casco (pantalla doble + sensores) ----------
  const explorer = document.querySelector<HTMLElement>("#explorer");
  const cardboardButton = document.querySelector<HTMLButtonElement>("#cardboard-button");
  const sensorMsg = document.querySelector<HTMLElement>("#sensor-message");
  let cardboard = false, pending = false, disposed = false;
  let lastOrientation: Quat | null = null, yawOffset: number | null = null, lastSensorAt = 0;
  let sensorTimer: number | null = null;
  const screenAngle = () => {
    const legacy = (window as Window & { orientation?: number }).orientation ?? 0;
    return ((Number(screen.orientation?.angle ?? legacy) % 360) + 360) % 360;
  };
  const onDeviceOrientation = (event: DeviceOrientationEvent) => {
    if (!isUsableOrientation(event.alpha, event.beta, event.gamma)) return;
    lastOrientation = deviceQuaternion(event.alpha ?? 0, event.beta ?? 0, event.gamma ?? 0, screenAngle());
    if (!lastSensorAt) status.textContent = "Modo casco activo · sensor conectado";
    lastSensorAt = performance.now();
    sensorMsg?.classList.add("hidden");
  };
  const recenter = () => { yawOffset = null; };
  const showSensorHelp = (kind: "android" | "ios" | "http") => {
    if (!sensorMsg) return;
    sensorMsg.dataset.kind = kind;
    sensorMsg.classList.remove("hidden");
  };
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  async function enableCardboard(): Promise<void> {
    if (cardboard || pending || disposed) return;
    pending = true;
    if (cardboardButton) cardboardButton.disabled = true;
    try {
      if (!window.isSecureContext) { showSensorHelp("http"); throw new Error("El modo casco necesita una conexión HTTPS segura para acceder a los sensores del celular."); }
      if (typeof DeviceOrientationEvent === "undefined") throw new Error("Este navegador no ofrece sensores de orientación");
      const orientationApi = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
      if (typeof orientationApi.requestPermission === "function") {
        const permission = await orientationApi.requestPermission();
        if (permission !== "granted") { showSensorHelp("ios"); throw new Error("Permiso de orientación denegado"); }
      }
      if (disposed) return;
      camera.setCameraRigMode(Camera.RIG_MODE_STEREOSCOPIC_SIDEBYSIDE_PARALLEL, { interaxialDistance: 0.064 });
      cardboard = true; lastOrientation = null; yawOffset = null; lastSensorAt = 0;
      window.addEventListener("deviceorientation", onDeviceOrientation, true);
      screen.orientation?.addEventListener("change", recenter);
      window.addEventListener("orientationchange", recenter);
      explorer?.classList.add("cardboard-mode");
      if (cardboardButton) { cardboardButton.textContent = "Salir del casco"; cardboardButton.setAttribute("aria-pressed", "true"); }
      status.textContent = "Modo casco activo · esperando orientación del celular";
      try { await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }); } catch { /* opcional */ }
      try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"); } catch { /* opcional */ }
      // Si en 2,5 s no llega un dato real del sensor: la vista no queda mirando al suelo y se explica cómo activarlo.
      sensorTimer = window.setTimeout(() => {
        sensorTimer = null;
        if (cardboard && !lastSensorAt) {
          status.textContent = "No se detectó el giroscopio. Revisa los permisos del navegador y vuelve a intentarlo.";
          showSensorHelp(isIOS() ? "ios" : "android");
        }
      }, 2500);
    } catch (error) {
      camera.setCameraRigMode(Camera.RIG_MODE_NONE, {});
      const reason = error instanceof Error ? error.message : "No se pudo activar la orientación";
      status.textContent = `No se pudo activar el modo casco: ${reason}`;
    } finally {
      pending = false;
      if (cardboardButton && !disposed) cardboardButton.disabled = false;
    }
  }

  function disableCardboard(): void {
    if (!cardboard) return;
    cardboard = false;
    if (sensorTimer !== null) window.clearTimeout(sensorTimer);
    sensorTimer = null;
    window.removeEventListener("deviceorientation", onDeviceOrientation, true);
    screen.orientation?.removeEventListener("change", recenter);
    window.removeEventListener("orientationchange", recenter);
    camera.setCameraRigMode(Camera.RIG_MODE_NONE, {});
    if (camera.rotationQuaternion) {
      const e = camera.rotationQuaternion.toEulerAngles();
      camera.rotationQuaternion = null as unknown as Quaternion;
      camera.rotation.set(clamp(e.x, -1.25, 1.25), e.y, 0);
    }
    explorer?.classList.remove("cardboard-mode");
    sensorMsg?.classList.add("hidden");
    try { if (document.fullscreenElement) void document.exitFullscreen(); } catch { /* opcional */ }
    if (cardboardButton) { cardboardButton.textContent = "Modo casco"; cardboardButton.setAttribute("aria-pressed", "false"); }
    status.textContent = "Modo 3D normal · arrastra para mirar, toca el suelo para caminar";
  }
  const toggleCardboard = () => { if (cardboard) disableCardboard(); else void enableCardboard(); };
  if (cardboardButton) {
    cardboardButton.disabled = false;
    cardboardButton.addEventListener("click", toggleCardboard);
    cardboardButton.setAttribute("aria-pressed", "false");
  }
  const retry = document.querySelector<HTMLButtonElement>("#sensor-retry");
  const skip = document.querySelector<HTMLButtonElement>("#sensor-skip");
  const onRetry = () => { sensorMsg?.classList.add("hidden"); disableCardboard(); void enableCardboard(); };
  const onSkip = () => { sensorMsg?.classList.add("hidden"); disableCardboard(); };
  retry?.addEventListener("click", onRetry);
  skip?.addEventListener("click", onSkip);

  // ---------- Cada cuadro ----------
  let dwell = 0, anchor: Vector3 | null = null, anchorMesh: AbstractMesh | null = null, lastActivated: AbstractMesh | null = null, cooldown = 0;
  const forward = new Vector3();
  const renderObserver: Observer<Scene> = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.25, scene.getEngine().getDeltaTime() / 1000);

    // orientación del casco, calibrada para empezar mirando hacia donde miraba la cámara
    if (cardboard && lastOrientation) {
      if (yawOffset === null) yawOffset = camera.rotation.y - yawOf(lastOrientation);
      const q = withYawOffset(lastOrientation, yawOffset);
      if (!camera.rotationQuaternion) camera.rotationQuaternion = new Quaternion();
      camera.rotationQuaternion.set(q[0], q[1], q[2], q[3]);
    }

    // teclado y botones
    const now = performance.now();
    for (const [key, since] of activeKeys) { applyFor(keyDirections[key], (now - since) / 1000); activeKeys.set(key, now); }
    for (const [d, since] of held) { applyFor(d, (now - since) / 1000); held.set(d, now); }

    // caminar hacia el destino
    if (walkTarget) {
      const dx = walkTarget.x - camera.position.x, dz = walkTarget.z - camera.position.z, dist = Math.hypot(dx, dz);
      if (dist < 0.15) walkTarget = null;
      else { const s = Math.min(dist, WALK_SPEED * dt); step(dx / dist * s, dz / dist * s); }
      marker.isVisible = !!walkTarget;
      if (walkTarget) marker.position.set(walkTarget.x, options.groundHeight(walkTarget.x, walkTarget.z) + 0.06, walkTarget.z);
    } else placeOnGround(camera.position.x, camera.position.z);

    // mirar algo unos segundos: el suelo (caminar hasta ahí), un dinosaurio (su ficha) o un botón
    cooldown = Math.max(0, cooldown - dt);
    camera.getDirectionToRef(Vector3.Forward(), forward);
    let target: Vector3 | null = null, spotMesh: AbstractMesh | null = null, need = dwellNeeded;
    if (!drag && !cooldown) {
      // lo primero que toca la mirada: un objeto activable o el suelo (un cerro tapa lo que está detrás).
      // El suelo se busca avanzando por el rayo sobre la función de altura (no contra 80 000 triángulos en cada cuadro).
      const ray = camera.getForwardRay(60);
      const spot = scene.pickWithRay(ray, (m) => m.isEnabled() && m.isVisible !== false && !(m.metadata as { infoCard?: boolean } | null)?.infoCard && !options.isGround(m) && !!options.hotspot?.(m), false);
      const ground = forward.y < -0.02 ? groundAlong(ray.origin, ray.direction, 60) : null;
      if (spot?.hit && spot.pickedMesh && (!ground || spot.distance < ground.distance)) { spotMesh = spot.pickedMesh; need = options.hotspot!(spotMesh)!.seconds; }
      else if (ground && !walkTarget && forward.y < -0.12 && insideArea(ground.point.x, ground.point.z) && ground.distance > 1.2) target = ground.point;
    }
    // lo que se acaba de activar (un dinosaurio) no se repite hasta que la mirada se va a otra cosa
    if (!drag && !cooldown) { if (spotMesh && spotMesh === lastActivated) spotMesh = null; else lastActivated = null; }
    if (spotMesh) {
      if (spotMesh === anchorMesh) dwell += dt; else { dwell = 0; anchorMesh = spotMesh; }
      anchor = null;
    } else {
      anchorMesh = null;
      if (target && anchor && Vector3.Distance(target, anchor) < 1.3) dwell += dt;
      else { dwell = 0; anchor = target; }
    }
    const k = clamp(dwell / need, 0, 1);
    fill.scaling.setAll(Math.max(0.001, k));
    if (target && !walkTarget) { marker.isVisible = true; marker.position.set(target.x, target.y + 0.06, target.z); marker.scaling.setAll(0.6 + 0.4 * k); }
    else if (!walkTarget) marker.isVisible = false;
    if (k >= 1) {
      if (anchorMesh) { const spot = options.hotspot?.(anchorMesh); lastActivated = anchorMesh; anchorMesh = null; spot?.activate(); }
      else if (anchor) walkTo(anchor);
      dwell = 0; anchor = null; cooldown = 1;
    }

    // aviso si el sensor deja de responder estando en el casco
    if (cardboard && lastSensorAt && performance.now() - lastSensorAt > 4000) { lastSensorAt = 0; showSensorHelp(isIOS() ? "ios" : "android"); }
  });

  const reset = () => {
    disableCardboard(); walkTarget = null; dwell = 0;
    placeOnGround(options.start.x, options.start.z); faceTowards(options.lookAt);
  };

  return {
    camera, reset, isCardboard: () => cardboard, exitCardboard: () => disableCardboard(),
    dispose: () => {
      disposed = true;
      scene.onBeforeRenderObservable.remove(renderObserver);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      for (const button of touchButtons) {
        const handlers = touchHandlers.get(button);
        if (!handlers) continue;
        button.removeEventListener("pointerdown", handlers.pointerdown);
        button.removeEventListener("pointerup", handlers.pointerup);
        button.removeEventListener("pointercancel", handlers.pointercancel);
        button.removeEventListener("lostpointercapture", handlers.lostpointercapture);
        button.removeEventListener("contextmenu", handlers.contextmenu);
        button.classList.remove("pressed");
      }
      touchHandlers.clear(); held.clear();
      cardboardButton?.removeEventListener("click", toggleCardboard);
      retry?.removeEventListener("click", onRetry);
      skip?.removeEventListener("click", onSkip);
      disableCardboard();
      if (cardboardButton) { cardboardButton.disabled = true; cardboardButton.textContent = "Modo casco"; cardboardButton.setAttribute("aria-pressed", "false"); }
      [reticle, fill, marker].forEach((m: Mesh) => m.dispose());
      [reticleMat, fillMat, markerMat].forEach((m) => m.dispose());
      camera.dispose();
    }
  };
}
