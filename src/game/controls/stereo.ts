import { PostProcess, Quaternion, UniversalCamera, Vector3, Viewport } from "@babylonjs/core";
import type { GameContext } from "../context";
import { checkSensors } from "./sensors";
import { ensureEl, getState, setVisorActive } from "./state";
import { crearLente, lenteActiva } from "./lente";
import { crearNitidez, escalaRender } from "./nitidez";
import { crearMascara } from "./mascara";

const IPD = 0.064;

/** En la app de Android (Capacitor) oculta o muestra la barra de estado y la de navegación del sistema; en el navegador no hace nada. */
const inmersivo = (on: boolean): void => {
  try { (window as unknown as { HuellasNative?: { setImmersive?: (v: boolean) => void } }).HuellasNative?.setImmersive?.(on); } catch { /* sin puente nativo */ }
};

const ROTATE_HTML = '<div><div class="phone">📱</div><p>Gira el celular en horizontal<br>y colócalo en el visor</p></div>';
const EXIT_HTML = "Toca 3 veces la pantalla para salir del visor";

/** Tope de píxeles adaptable: baja solo si el equipo no sostiene los cuadros por segundo y sube cuando hay holgura. */
const MOVIL = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
/**
 * `cap`: píxeles que se dibujan ahora. `max`: techo al que puede subir. `min`: suelo.
 * En celular se empieza en ~1 MP (un celular con pantalla de densidad 2,75 pedía 1,44 MP de entrada, 4 veces más que "media")
 * y el gobernador de perf.ts sube o baja según los cuadros reales.
 */
export const adapt = {
  cap: MOVIL ? 880_000 : 1920 * 1080,   // 0,88 MP: donde se asentó el gobernador en un Mali-G68 (arrancar más alto cuesta un reajuste de pantalla en los primeros segundos)
  max: MOVIL ? 1600 * 900 : 1920 * 1080,
  min: MOVIL ? 560_000 : 1280 * 720
};

/**
 * Tope de píxeles en modo visor. Por defecto ya no hay un 720p fijo: manda el gobernador de perf.ts (`adapt.cap`, que sube
 * mientras haya 60 fps y baja si no) hasta `adapt.max`. Con ?vr=1080 / 900 / 720 / 540 se fuerza un tope fijo (útil para comparar).
 */
export function visorPixelBudget(): number {
  const v = parseInt(new URLSearchParams(location.search).get("vr") ?? "", 10);
  if (!v) return Infinity;
  const h = Math.max(360, Math.min(1080, v));
  return Math.round((h * 16) / 9) * h;
}

/** cardboard-stereo: pantalla dividida, dos cámaras separadas por IPD, triple toque para salir. */
export async function setupStereo(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const scene = ctx.scene;
  setVisorActive(false);

  const mkEye = (name: string, vp: Viewport): UniversalCamera => {
    const c = new UniversalCamera(name, Vector3.Zero(), scene);
    c.inputs.clear();
    c.rotationQuaternion = new Quaternion();
    c.viewport = vp;
    return c;
  };
  const eyeL = mkEye("eyeL", new Viewport(0, 0, 0.5, 1));
  const eyeR = mkEye("eyeR", new Viewport(0.5, 0, 0.5, 1));
  const lentes: PostProcess[] = [];
  const nitidez: PostProcess[] = [];
  let quitarMascara: (() => void) | null = null;
  const right = new Vector3();
  const syncEyes = (): void => {
    const cam = ctx.camera;
    const q = cam.rotationQuaternion ?? Quaternion.Identity();
    right.set(1, 0, 0).rotateByQuaternionToRef(q, right);
    const base = ctx.rig.position.add(cam.position);
    for (const [eye, s] of [[eyeL, -1], [eyeR, 1]] as const) {
      eye.position.copyFrom(base).addInPlace(right.scale((s * IPD) / 2));
      eye.rotationQuaternion?.copyFrom(q);
      eye.fov = cam.fov; eye.minZ = cam.minZ; eye.maxZ = cam.maxZ; eye.fovMode = cam.fovMode;
    }
  };
  ctx.onFrame(() => { if (st.stereo) syncEyes(); });

  const hud = (): HTMLElement | null => document.getElementById("hud");
  const checkRotate = (): void => {
    ensureEl("rotate", ROTATE_HTML).classList.toggle("hidden", !(st.stereo && window.innerHeight > window.innerWidth));
  };

  let wake: WakeLockSentinel | null = null;
  let taps: number[] = [];

  /** Resolución según modo: normal ≤ 1920×1080; visor ≤ presupuesto del visor. */
  const fixPR = (): void => {
    const cv = ctx.canvas;
    const area = Math.max(1, cv.clientWidth * cv.clientHeight);
    const basePR = ctx.quality.name === "alta" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    // Con el escalador del visor, `adapt.cap` son los píxeles que se DIBUJAN; la salida es cap / esc² (≤ 1080p).
    const esc = st.stereo ? escalaRender() : 1;
    const budget = Math.min(adapt.cap / (esc * esc), st.stereo ? Math.min(visorPixelBudget(), 1920 * 1080) : 1920 * 1080);
    const pr = Math.max(0.5, Math.min(basePR, Math.sqrt(budget / area)));
    const level = 1 / pr;
    if (Math.abs(level - ctx.engine.getHardwareScalingLevel()) > 0.01) ctx.engine.setHardwareScalingLevel(level);
  };
  st.fixPR = fixPR;
  const refit = (): void => { ctx.engine.resize(); fixPR(); window.setTimeout(fixPR, 120); };

  const enter = async (): Promise<void> => {
    if (st.stereo) return;
    void checkSensors(ctx, true);
    st.stereo = true;
    setVisorActive(true);
    syncEyes();
    scene.activeCameras = [eyeL, eyeR];
    if (!nitidez.length) for (const eye of [eyeL, eyeR]) nitidez.push(...crearNitidez(eye));   // antes que la lente: el afilado va sobre la imagen sin deformar
    if (!quitarMascara) quitarMascara = crearMascara(scene, [eyeL, eyeR]);   // esquinas fuera de la lente: sin sombrear
    if (lenteActiva() && !lentes.length) lentes.push(crearLente(eyeL), crearLente(eyeR));
    inmersivo(true);
    hud()?.classList.add("hidden");
    ensureEl("exitHint", EXIT_HTML).classList.remove("hidden");
    try {
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
      else el.webkitRequestFullscreen?.();
    } catch { /* sin pantalla completa */ }
    try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.("landscape"); } catch { /* no soportado */ }
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch { /* sin wake lock */ }
    checkRotate();
    refit();
    ctx.events.dispatchEvent(new CustomEvent("enter-vr"));
  };

  const exit = (): void => {
    if (!st.stereo) return;
    st.stereo = false;
    setVisorActive(false);
    scene.activeCameras = [];
    scene.activeCamera = ctx.camera;
    for (const l of lentes.splice(0)) l.dispose();
    for (const n of nitidez.splice(0)) n.dispose();
    quitarMascara?.(); quitarMascara = null;
    inmersivo(false);
    document.getElementById("exitHint")?.classList.add("hidden");
    document.getElementById("rotate")?.classList.add("hidden");
    hud()?.classList.remove("hidden");
    try { if (document.fullscreenElement) void document.exitFullscreen(); } catch { /* ya salió */ }
    try { screen.orientation?.unlock?.(); } catch { /* no soportado */ }
    try { void wake?.release(); } catch { /* ya liberado */ }
    wake = null;
    refit();
    ctx.events.dispatchEvent(new CustomEvent("exit-vr"));
  };
  st.enter = enter;
  st.exit = exit;

  const onTouch = (): void => {
    if (!st.stereo) return;
    if (!document.fullscreenElement) {
      try { const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }; (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el); } catch { /* sin pantalla completa */ }
    }
    const now = performance.now();
    taps = taps.filter((t) => now - t < 1200);
    taps.push(now);
    if (taps.length >= 3) { taps = []; exit(); }
  };
  const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape" && st.stereo) exit(); };
  const onResize = (): void => { checkRotate(); window.setTimeout(fixPR, 80); window.setTimeout(fixPR, 600); };
  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", onResize);
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("keydown", onKey);

  ctx.onDispose(() => {
    window.removeEventListener("resize", onResize);
    window.removeEventListener("orientationchange", onResize);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("keydown", onKey);
    const was = st.stereo;
    st.stereo = false;
    scene.activeCameras = [];
    try { void wake?.release(); } catch { /* ya liberado */ }
    if (!was) inmersivo(false);
    ctx.engine.setHardwareScalingLevel(1);
    // el visor se mantiene entre mundos: el flag global lo decide el shell (isVisorActive)
    if (was) setVisorActive(true);
    quitarMascara?.(); quitarMascara = null;
    eyeL.dispose(); eyeR.dispose();
  });
}
