import type { GameContext } from "../context";
import { ensureEl, getState, isMobile } from "./state";

const MSG_HTML = `<div class="box">
  <div class="ico">📱↻</div>
  <h2>Activa los sensores de movimiento</h2>
  <p id="sensorWhy">Para mirar alrededor moviendo la cabeza, el navegador necesita permiso para usar los sensores del celular.</p>
  <ol id="sensorSteps">
    <li>Toca el <b>candado 🔒</b> (o el ícono ⓘ) junto a la dirección de la página.</li>
    <li>Entra en <b>Permisos</b> o <b>Configuración del sitio</b>.</li>
    <li>Busca <b>Sensores de movimiento</b> y elige <b>Permitir</b>.</li>
    <li>Vuelve aquí y toca <b>Reintentar</b>.</li>
  </ol>
  <p class="small">En Chrome también: menú ⋮ → Configuración → Configuración de sitios → Sensores de movimiento → Permitir.</p>
  <div class="btns"><button id="sensorRetry">🔄 Reintentar</button><button id="sensorSkip" class="sec">Seguir moviendo con el dedo</button></div>
</div>`;

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

type OrientationCtor = { requestPermission?: () => Promise<string> };

async function askPermission(): Promise<boolean> {
  try {
    const DO = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    if (DO && typeof DO.requestPermission === "function") { if ((await DO.requestPermission()) !== "granted") return false; }
  } catch { /* sin API de permiso */ }
  try {
    const DM = (window as unknown as { DeviceMotionEvent?: OrientationCtor }).DeviceMotionEvent;
    if (DM && typeof DM.requestPermission === "function") await DM.requestPermission();
  } catch { /* sin API de permiso */ }
  try {
    if (navigator.permissions) {
      for (const n of ["accelerometer", "gyroscope"]) {
        const s = await navigator.permissions.query({ name: n as PermissionName });
        if (s.state === "denied") return false;
      }
    }
  } catch { /* permiso desconocido */ }
  return true;
}

function showMsg(why: "http" | "ios" | "android"): void {
  const m = ensureEl("sensorMsg", MSG_HTML);
  const w = document.getElementById("sensorWhy");
  if (w) {
    if (why === "http") w.textContent = "Esta página se abrió sin conexión segura. Ábrela con https:// al comienzo de la dirección para poder usar los sensores.";
    else if (why === "ios") w.textContent = 'Toca Reintentar y luego "Permitir" cuando el iPhone pregunte por el acceso a movimiento y orientación.';
  }
  const steps = document.getElementById("sensorSteps");
  if (steps) steps.style.display = why === "ios" || why === "http" ? "none" : "";
  m.classList.remove("hidden");
}

const checkers = new WeakMap<GameContext, (interactive: boolean) => Promise<boolean>>();

/** Pide permiso de sensores, comprueba que respondan y, si no, muestra #sensorMsg. */
export function checkSensors(ctx: GameContext, interactive: boolean): Promise<boolean> {
  return checkers.get(ctx)?.(interactive) ?? Promise.resolve(true);
}

export async function setupSensors(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const hidden = (): void => document.getElementById("sensorMsg")?.classList.add("hidden");

  const onOrientation = (e: DeviceOrientationEvent): void => {
    if (e.alpha == null && e.beta == null && e.gamma == null) return;
    if (e.alpha === 0 && e.beta === 0 && e.gamma === 0) return;
    st.sensorOk = true;
    st.sensorLast = performance.now();
    st.dev = { alpha: e.alpha ?? 0, beta: e.beta ?? 0, gamma: e.gamma ?? 0 };
  };
  window.addEventListener("deviceorientation", onOrientation, true);

  const check = async (interactive: boolean): Promise<boolean> => {
    if (!isMobile() || st.sensorSkipped) return true;
    if (!window.isSecureContext) { st.magic = false; showMsg("http"); return false; }
    const allowed = await askPermission();
    const t0 = performance.now();
    while (!st.sensorOk && performance.now() - t0 < 1800) await sleep(100);
    if (allowed && st.sensorOk) { st.magic = true; hidden(); return true; }
    st.magic = false;   // sin sensor: la vista se mueve con el dedo
    if (interactive) showMsg(/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios" : "android");
    return false;
  };
  checkers.set(ctx, check);

  const onCheck = (): void => { if (!ctx.world.hub) void check(false); };
  ctx.events.addEventListener("check-sensors", onCheck);

  const onClick = async (e: MouseEvent): Promise<void> => {
    const btn = (e.target as HTMLElement | null)?.closest?.("#sensorRetry, #sensorSkip") as HTMLButtonElement | null;
    if (!btn) return;
    if (btn.id === "sensorRetry") {
      btn.textContent = "⏳ Comprobando…";
      st.sensorOk = false;
      const ok = await check(true);
      btn.textContent = "🔄 Reintentar";
      if (ok && st.stereo) try { await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }); } catch { /* sin pantalla completa */ }
    } else { st.sensorSkipped = true; st.magic = false; hidden(); }
  };
  document.addEventListener("click", onClick);

  // vigilancia: si el sensor deja de responder en el visor, avisar
  const timer = window.setInterval(() => {
    if (!st.stereo || st.sensorSkipped || !isMobile()) return;
    if (st.sensorOk && performance.now() - st.sensorLast > 4000) { st.sensorOk = false; st.magic = false; showMsg("android"); }
  }, 2000);

  ctx.onDispose(() => {
    window.removeEventListener("deviceorientation", onOrientation, true);
    ctx.events.removeEventListener("check-sensors", onCheck);
    document.removeEventListener("click", onClick);
    window.clearInterval(timer);
    checkers.delete(ctx);
  });
}
