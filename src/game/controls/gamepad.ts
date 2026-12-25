import { Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { getGuard } from "./guard";
import { cycleWalkLevel, reportMove } from "./gait";
import { emitDinoTap, eyePos, forward3, forwardFlat, getState, hideWelcome, isVisorActive, pickDino, showToast } from "./state";
import { hyp } from "../world/hyp";

/**
 * Mandos: Xbox, PlayStation, Switch, PC / Bluetooth genéricos y controles remotos de visor VR (todos llegan por la Gamepad API,
 * incluidos los de Bluetooth con mapeo no estándar). Se leen todos los mandos conectados a la vez y se fusionan.
 *
 * Mapeo estándar (los genéricos se normalizan a esto):
 *   stick izq. / cruceta → caminar (analógico: más inclinado = más rápido, con aceleración suave)
 *   stick der.           → mirar (curva suave para apuntar fino)
 *   RT o clic del stick  → correr            A / gatillo del remoto → inspeccionar dinosaurio
 *   B → cerrar ficha     X → hora del día    Y → lluvia
 *   LB → balanceo al caminar (sin / suave / normal)    RB o Start → visor VR
 *   Select (mantener 1,2 s) → volver al inicio
 * En la portada: stick / cruceta mueven el foco, A elige, B cierra.
 * Eventos emitidos en ctx.events: "cycle-time", "toggle-rain", "close-card", "go-home".
 */

const DEAD = 0.17;          // zona muerta radial del stick
const WALK = 2.3;           // m/s a stick completo (igual que el teclado)
const RUN = 1.85;           // multiplicador al correr
const ACCEL = 9;            // 1/s: suavizado de la velocidad
const LOOK_YAW = 2.6;       // rad/s a stick completo
const LOOK_PITCH = 2.0;

/** Zona muerta radial + reescalado: sin salto al salir de ella y sin deriva de sticks gastados. */
function radial(x: number, y: number, out: [number, number]): [number, number] {
  const m = hyp(x, y);
  if (m < DEAD) { out[0] = 0; out[1] = 0; return out; }
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  out[0] = x * k; out[1] = y * k;
  return out;
}

/** Perfil de un mando con mapeo no estándar: qué ejes son sticks, gatillos (reposo en -1) o la cruceta en eje (hat). */
interface Profile { left: [number, number] | null; right: [number, number] | null; hat: number; }
const profiles = new Map<string, Profile>();

function profileOf(g: Gamepad): Profile {
  const key = g.index + g.id;
  let p = profiles.get(key);
  if (p) return p;
  const free: number[] = [];
  let hat = -1;
  g.axes.forEach((v, i) => {
    if (Math.abs(v) > 1.1) hat = i;          // cruceta como eje: reposo ≈ 3,29
    else if (Math.abs(v) > 0.9) { /* gatillo analógico en reposo (-1) */ }
    else free.push(i);
  });
  p = {
    left: free.length >= 2 ? [free[0], free[1]] : null,
    right: free.length >= 4 ? [free[2], free[3]] : null,
    hat
  };
  profiles.set(key, p);
  return p;
}

interface PadRead {
  lx: number; ly: number; rx: number; ry: number;   // sticks ya con zona muerta (-1…1; y hacia abajo = +)
  dx: number; dy: number;                           // cruceta
  run: number;                                      // 0…1
  btn: boolean[];                                   // botones estándar 0…15
}

const pressed = (b: GamepadButton | undefined, th = 0.5): boolean => !!b && (b.pressed || b.value > th);
const tmp: [number, number] = [0, 0];

function read(g: Gamepad): PadRead {
  const std = g.mapping === "standard";
  const r: PadRead = { lx: 0, ly: 0, rx: 0, ry: 0, dx: 0, dy: 0, run: 0, btn: [] };
  const n = Math.max(16, g.buttons.length);
  for (let i = 0; i < n; i++) r.btn[i] = pressed(g.buttons[i], i === 6 || i === 7 ? 0.6 : 0.5);
  const ax = (i: number): number => g.axes[i] || 0;
  if (std) {
    radial(ax(0), ax(1), tmp); r.lx = tmp[0]; r.ly = tmp[1];
    radial(ax(2), ax(3), tmp); r.rx = tmp[0]; r.ry = tmp[1];
  } else {
    const p = profileOf(g);
    if (p.left) { radial(ax(p.left[0]), ax(p.left[1]), tmp); r.lx = tmp[0]; r.ly = tmp[1]; }
    if (p.right) { radial(ax(p.right[0]), ax(p.right[1]), tmp); r.rx = tmp[0]; r.ry = tmp[1]; }
    if (p.hat >= 0) {
      const v = ax(p.hat);
      if (v <= 1.05) {   // 8 direcciones repartidas de -1 a 1: N, NE, E, SE, S, SO, O, NO
        const k = Math.round((v + 1) * 3.5);
        const dirs: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
        const d = dirs[Math.max(0, Math.min(7, k))];
        r.dx = d[0]; r.dy = d[1];
      }
    }
  }
  if (r.btn[12]) r.dy -= 1;
  if (r.btn[13]) r.dy += 1;
  if (r.btn[14]) r.dx -= 1;
  if (r.btn[15]) r.dx += 1;
  r.dx = Math.max(-1, Math.min(1, r.dx)); r.dy = Math.max(-1, Math.min(1, r.dy));
  const rt = g.buttons[7];
  r.run = rt ? Math.max(rt.value, rt.pressed ? 1 : 0) : 0;
  if (r.btn[10] || r.btn[11]) r.run = 1;   // clic de cualquiera de los sticks
  return r;
}

/** Mejor valor (el de mayor magnitud) al fusionar varios mandos. */
const pick = (a: number, b: number): number => (Math.abs(b) > Math.abs(a) ? b : a);

/** Elementos del menú de la portada que el mando puede enfocar. */
function menuItems(): HTMLElement[] {
  const root = document.querySelector<HTMLElement>("#qualModal.on") ?? document.getElementById("hubUI");
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>("button")).filter((b) => {
    if (b.hidden) return false;
    const r = b.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && getComputedStyle(b).visibility !== "hidden";
  });
}

export async function setupGamepad(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const guard = getGuard(ctx);
  const prev = new Map<number, boolean[]>();
  const fw = new Vector3(), o = new Vector3(), d = new Vector3();
  const emit = (name: string): void => { ctx.events.dispatchEvent(new CustomEvent(name)); };
  let hold = 0;
  let vF = 0, vR = 0;           // velocidad actual (m/s) adelante y a la derecha de la mirada
  let lastPadMove = -1e9;
  let focus: HTMLElement | null = null;
  let navAt = 0, navHeld = false, navRep = false;
  let seen = false;

  const label = (g: Gamepad): string => (g.id || "mando").replace(/\(.*?\)/g, "").replace(/vendor:.*|product:.*/i, "").trim().slice(0, 34);
  const onConn = (e: GamepadEvent): void => {
    seen = true;
    showToast("🎮 Mando conectado: " + label(e.gamepad) + " · stick izq. camina · stick der. mira · A inspecciona · LB balanceo", 4200);
  };
  const onDisc = (): void => { vF = vR = 0; showToast("🎮 Mando desconectado", 2400); };
  window.addEventListener("gamepadconnected", onConn);
  window.addEventListener("gamepaddisconnected", onDisc);

  // vibración suave en cada pisada (donde el navegador lo permite)
  const onStep = (e: Event): void => {
    if (performance.now() - lastPadMove > 400) return;
    const water = (e as CustomEvent<{ water: number }>).detail?.water ?? 0;
    for (const g of navigator.getGamepads?.() ?? []) {
      const a = (g as (Gamepad & { vibrationActuator?: { playEffect(t: string, p: object): Promise<unknown> } }) | null)?.vibrationActuator;
      try { void a?.playEffect("dual-rumble", { duration: 40, strongMagnitude: water > 0.04 ? 0.12 : 0.05, weakMagnitude: water > 0.04 ? 0.2 : 0.14 })?.catch(() => undefined); } catch { /* sin vibración */ }
    }
  };
  ctx.events.addEventListener("footstep", onStep);

  const setFocus = (el: HTMLElement | null): void => {
    if (focus && focus !== el) { focus.removeAttribute("data-pf"); focus.dispatchEvent(new PointerEvent("pointerleave")); }
    focus = el;
    if (!el) return;
    el.setAttribute("data-pf", "");
    el.dispatchEvent(new PointerEvent("pointerenter"));
    try { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch { /* sin foco */ }
  };

  /** Mueve el foco al elemento más cercano en esa dirección. */
  const moveFocus = (dx: number, dy: number): void => {
    const items = menuItems();
    if (!items.length) return;
    if (!focus || !items.includes(focus)) { setFocus(items.find((i) => i.classList.contains("hcard")) ?? items[0]); return; }
    const c = focus.getBoundingClientRect();
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best: HTMLElement | null = null, bs = Infinity;
    for (const it of items) {
      if (it === focus) continue;
      const r = it.getBoundingClientRect();
      const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
      const along = vx * dx + vy * dy, across = Math.abs(vx * dy) + Math.abs(vy * dx);
      if (along < 4) continue;
      const s = along + across * 2.5;
      if (s < bs) { bs = s; best = it; }
    }
    if (best) setFocus(best);
  };

  const pads = (): Gamepad[] => {
    const out: Gamepad[] = [];
    const l = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of l) if (g && g.connected && (g.buttons.length || g.axes.length)) out.push(g);
    return out;
  };

  ctx.onFrame((dtS) => {
    const list = pads();
    if (!list.length) { vF = vR = 0; return; }
    const t = Math.min(dtS, 0.06), dt = dtS * 1000;
    const R: PadRead = { lx: 0, ly: 0, rx: 0, ry: 0, dx: 0, dy: 0, run: 0, btn: new Array(16).fill(false) };
    const edges: boolean[] = new Array(16).fill(false);
    for (const g of list) {
      const v = read(g);
      R.lx = pick(R.lx, v.lx); R.ly = pick(R.ly, v.ly); R.rx = pick(R.rx, v.rx); R.ry = pick(R.ry, v.ry);
      R.dx = pick(R.dx, v.dx); R.dy = pick(R.dy, v.dy); R.run = Math.max(R.run, v.run);
      const pv = prev.get(g.index) ?? [];
      for (let i = 0; i < 16; i++) {
        if (v.btn[i]) R.btn[i] = true;
        if (v.btn[i] && !pv[i]) edges[i] = true;
      }
      prev.set(g.index, v.btn);
    }
    if (!seen && (R.btn.some(Boolean) || R.lx || R.ly)) {   // mando que ya estaba conectado al abrir la página
      seen = true;
      showToast("🎮 Mando listo · stick izq. camina · stick der. mira · A inspecciona · LB balanceo", 4200);
    }
    const [A, B, X, Y, LB, RB] = [edges[0], edges[1], edges[2], edges[3], edges[4], edges[5]];

    if (edges[9] || RB) { if (isVisorActive()) st.exit(); else void st.enter(); }

    /* ---- Portada: el mando mueve el foco del menú ---- */
    if (ctx.world.hub) {
      if (st.stereo) return;   // en el visor la selección es por mirada
      const nx = Math.abs(R.lx) > 0.6 ? Math.sign(R.lx) : R.dx;
      const ny = Math.abs(R.ly) > 0.6 ? Math.sign(R.ly) : R.dy;
      const dir = Math.abs(nx) >= Math.abs(ny) ? [nx, 0] : [0, ny];
      const now = performance.now();
      if (dir[0] || dir[1]) {
        if (!navHeld) { moveFocus(dir[0], dir[1]); navAt = now; navHeld = true; navRep = false; }
        else if (now - navAt > (navRep ? 170 : 380)) { moveFocus(dir[0], dir[1]); navAt = now; navRep = true; }
      } else { navHeld = false; navRep = false; }
      if (A) { const items = menuItems(); const el = focus && items.includes(focus) ? focus : items.find((i) => i.classList.contains("hcard")) ?? items[0]; if (el) { setFocus(el); el.click(); } }
      if (B) document.querySelector<HTMLElement>("#qualModal.on .qc")?.click();
      return;
    }

    /* ---- Mirar ---- */
    if (R.rx || R.ry) {
      // curva suave: precisión fina al inclinar poco, giro rápido a tope
      const cx = Math.sign(R.rx) * Math.pow(Math.abs(R.rx), 1.6), cy = Math.sign(R.ry) * Math.pow(Math.abs(R.ry), 1.6);
      st.yaw -= cx * LOOK_YAW * t;
      st.pitch = Math.max(-1.35, Math.min(1.35, st.pitch - cy * LOOK_PITCH * t));
    }

    /* ---- Caminar: analógico, con aceleración y freno suaves ---- */
    let mx = R.lx + R.dx, my = R.ly + R.dy;   // y hacia abajo = atrás
    const mm = hyp(mx, my);
    if (mm > 1) { mx /= mm; my /= mm; }
    const sp = WALK * (1 + (RUN - 1) * R.run);
    const wantF = -my * sp * (my > 0 ? 0.7 : 1), wantR = mx * sp * 0.85;
    const k = 1 - Math.exp(-ACCEL * t);
    vF += (wantF - vF) * k; vR += (wantR - vR) * k;
    if (Math.abs(vF) < 0.01 && !wantF) vF = 0;
    if (Math.abs(vR) < 0.01 && !wantR) vR = 0;
    if (vF || vR) {
      forwardFlat(ctx, fw);
      const p = ctx.rig.position;
      const q = guard.resolve(p.x + (fw.x * vF - fw.z * vR) * t, p.z + (fw.z * vF + fw.x * vR) * t, p.x, p.z);
      const moved = hyp(q[0] - p.x, q[1] - p.z);
      reportMove(ctx, moved);
      p.x = q[0]; p.z = q[1];
      if (moved > 0) lastPadMove = performance.now();
      if (wantF || wantR) hideWelcome(ctx);
    }

    /* ---- Acciones ---- */
    if (A) {
      const hit = pickDino(ctx, eyePos(ctx, o), forward3(ctx, d));
      if (hit) emitDinoTap(ctx, hit.dino); else emit("close-card");
    }
    if (B) emit("close-card");
    if (X) emit("cycle-time");
    if (Y) emit("toggle-rain");
    if (LB) cycleWalkLevel();
    if (R.btn[8]) { hold += dt; if (hold > 1200) { hold = -1e9; emit("go-home"); } } else hold = 0;
  });

  ctx.onDispose(() => {
    window.removeEventListener("gamepadconnected", onConn);
    window.removeEventListener("gamepaddisconnected", onDisc);
    ctx.events.removeEventListener("footstep", onStep);
    focus?.removeAttribute("data-pf");
  });
}
