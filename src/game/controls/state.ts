import { Quaternion, Vector3 } from "@babylonjs/core";
import type { DinoAgent, GameContext } from "../context";
import { hyp } from "../world/hyp";

export interface GroundHit { x: number; y: number; z: number; t: number }

export interface ControlState {
  /** Giro por arrastre (rad) alrededor de Y y de X; el giroscopio se compone encima. */
  yaw: number;
  pitch: number;
  /** El giroscopio gobierna la vista (equivale a magicWindowTrackingEnabled). */
  magic: boolean;
  dev: { alpha: number; beta: number; gamma: number } | null;
  stereo: boolean;
  /** Traslado de los ojos por el cuello (solo en el visor; cero fuera de él). */
  ojo: Vector3;
  sensorOk: boolean;
  sensorLast: number;
  sensorSkipped: boolean;
  /** Punto del suelo bajo la mirada (solo en modo visor). */
  gazeGround: GroundHit | null;
  /** Avance (0..1) de la mirada fija sobre el suelo. */
  gazeProg: number;
  fixPR: () => void;
  enter: () => Promise<void>;
  exit: () => void;
}

const states = new WeakMap<GameContext, ControlState>();
let visorActive = false;

export function getState(ctx: GameContext): ControlState {
  let s = states.get(ctx);
  if (!s) {
    s = {
      yaw: 0, pitch: 0, magic: true, dev: null, stereo: false, ojo: new Vector3(),
      sensorOk: false, sensorLast: 0, sensorSkipped: false, gazeGround: null, gazeProg: 0,
      fixPR: () => undefined, enter: async () => undefined, exit: () => undefined
    };
    states.set(ctx, s);
  }
  return s;
}

export const isVisorActive = (): boolean => visorActive;
export const setVisorActive = (v: boolean): void => { visorActive = v; };

export const WORLD_RADIUS = 48;

/** Pide ocultar el cartel de bienvenida (lo atiende quien lo dibuje). */
export function hideWelcome(ctx: GameContext): void {
  ctx.events.dispatchEvent(new CustomEvent("welcome-hide"));
}

export function isMobile(): boolean {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export const isTyping = (e: Event): boolean => /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement | null)?.tagName ?? "");

/** Dirección horizontal (normalizada) hacia donde mira la cámara. */
export function forwardFlat(ctx: GameContext, out: Vector3): Vector3 {
  const q = ctx.camera.rotationQuaternion ?? Quaternion.Identity();
  out.set(0, 0, -1).rotateByQuaternionToRef(q, out);
  out.y = 0;
  if (out.lengthSquared() < 1e-4) out.set(0, 0, -1);
  return out.normalize();
}

/** Dirección completa (3D) de la mirada. */
export function forward3(ctx: GameContext, out: Vector3): Vector3 {
  const q = ctx.camera.rotationQuaternion ?? Quaternion.Identity();
  return out.set(0, 0, -1).rotateByQuaternionToRef(q, out).normalize();
}

/** Posición del ojo en el mundo (rig + altura de cámara; el rig no gira). */
export function eyePos(ctx: GameContext, out: Vector3): Vector3 {
  return out.copyFrom(ctx.rig.position).addInPlace(ctx.camera.position).addInPlace(getState(ctx).ojo);
}

/** Intersección del rayo con el suelo (por marcha de rayo sobre groundY). */
export function groundHit(ctx: GameContext, o: Vector3, d: Vector3, t0 = 1.2, clampEdge = false): GroundHit | null {
  if (d.y > -0.03) return null;
  const T = !!ctx.world.terrain;
  const gy = (x: number, z: number): number => (T ? ctx.terrain.groundY(x, z) : 0);
  let prev = t0;
  for (let t = t0; t < 75; prev = t, t += t < 20 ? 0.5 : 1.5) {
    if (o.y + d.y * t >= gy(o.x + d.x * t, o.z + d.z * t)) continue;
    let a = prev, b = t;
    for (let i = 0; i < 5; i++) {
      const m = (a + b) / 2;
      if (o.y + d.y * m < gy(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m;
    }
    const tm = (a + b) / 2;
    let x = o.x + d.x * tm, z = o.z + d.z * tm;
    if (T) { if (!ctx.terrain.walkOK(x, z)) return null; }
    else {
      const r = hyp(x, z);
      if (r > WORLD_RADIUS) { if (!clampEdge) return null; x *= WORLD_RADIUS / r; z *= WORLD_RADIUS / r; }
    }
    return { x, y: gy(x, z), z, t: tm };
  }
  return null;
}

interface Box { at: number; min: Vector3; max: Vector3 }
const boxes = new WeakMap<DinoAgent, Box>();

/** Dinosaurio atravesado por el rayo (caja envolvente refrescada cada 0,6 s). */
export function pickDino(ctx: GameContext, o: Vector3, d: Vector3, maxT = 60): { dino: DinoAgent; t: number } | null {
  const now = performance.now();
  let best: { dino: DinoAgent; t: number } | null = null;
  for (const dino of ctx.dinos) {
    let b = boxes.get(dino);
    const p = dino.root.position;
    if (!b || now - b.at > 600) {
      let min: Vector3, max: Vector3;
      try {
        const bb = dino.root.getHierarchyBoundingVectors(true);
        min = bb.min; max = bb.max;
        if (![min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite)) throw new Error("vacío");
      } catch {
        const r = Math.max(dino.radius, dino.length * 0.35);
        min = new Vector3(p.x - r, p.y, p.z - r); max = new Vector3(p.x + r, p.y + dino.length * 0.45, p.z + r);
      }
      b = { at: now, min: min.subtract(p), max: max.subtract(p) };
      boxes.set(dino, b);
    }
    const mn = b.min.add(p), mx = b.max.add(p);
    const grow = 0.15;
    mn.x -= grow; mn.y -= grow; mn.z -= grow; mx.x += grow; mx.y += grow; mx.z += grow;
    const cx = (mn.x + mx.x) / 2 - o.x, cy = (mn.y + mx.y) / 2 - o.y, cz = (mn.z + mx.z) / 2 - o.z;
    const t = cx * d.x + cy * d.y + cz * d.z;
    if (t < 0 || t > maxT) continue;
    if (!rayBox(o, d, mn, mx)) continue;
    if (!best || t < best.t) best = { dino, t };
  }
  return best;
}

function rayBox(o: Vector3, d: Vector3, mn: Vector3, mx: Vector3): boolean {
  let t0 = 0, t1 = Infinity;
  const axes: [number, number, number, number][] = [[o.x, d.x, mn.x, mx.x], [o.y, d.y, mn.y, mx.y], [o.z, d.z, mn.z, mx.z]];
  for (const [oo, dd, lo, hi] of axes) {
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return false; continue; }
    let a = (lo - oo) / dd, b = (hi - oo) / dd;
    if (a > b) { const s = a; a = b; b = s; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

export function emitDinoTap(ctx: GameContext, dino: DinoAgent): void {
  ctx.events.dispatchEvent(new CustomEvent("dino-tap", { detail: dino }));
}

/** Elemento por id; si falta, lo crea con el HTML dado (el shell normalmente ya lo trae). */
export function ensureEl(id: string, html: string, hidden = true): HTMLElement {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    if (hidden) el.className = "hidden";
    el.innerHTML = html;
    document.body.appendChild(el);
  }
  return el;
}

let toastTimer = 0;
/** Aviso breve arriba de la pantalla (mandos, balanceo al caminar). */
export function showToast(msg: string, ms = 3200): void {
  let t = document.getElementById("padToast");
  if (!t) { t = document.createElement("div"); t.id = "padToast"; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add("on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t?.classList.remove("on"), ms);
}
