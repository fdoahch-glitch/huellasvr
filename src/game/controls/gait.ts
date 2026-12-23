import { Ray, Vector3, type AbstractMesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { getState, showToast } from "./state";
import { quakeOf } from "../dinos/steps";

/**
 * Balanceo al caminar: la cámara se hunde un poco en cada pisada y se mueve de lado a lado
 * una vez por paso completo. Se apaga en el modo casco para no marear.
 */
const STRIDE = 1.1;    // m recorridos por ciclo de paso (dos pisadas)
const EASE = 4;        // 1/s: suavizado al empezar y al parar

/**
 * Intensidad del balanceo (se guarda en localStorage "huellasCaminar"; ?caminar=0|1|2; tecla B o LB del mando la cambia).
 * 0 = sin balanceo, 1 = suave (por defecto), 2 = normal. `visor` es la fracción que se aplica con el visor puesto:
 * solo sube y baja un poco (sin vaivén lateral ni giro) para que se sienta el paso sin marear.
 */
export const WALK_LEVELS = [
  { name: "sin balanceo", bobY: 0, swayX: 0, roll: 0, visorBob: 0 },
  { name: "suave", bobY: 0.035, swayX: 0.016, roll: 0.0025, visorBob: 0.3 },
  { name: "normal", bobY: 0.055, swayX: 0.026, roll: 0.0045, visorBob: 0.45 }
] as const;
const LS_WALK = "huellasCaminar";
let walkLevel = 1;
try {
  const q = new URLSearchParams(location.search).get("caminar");
  const v = q ?? localStorage.getItem(LS_WALK);
  if (v !== null && v !== "" && Number(v) >= 0 && Number(v) <= 2) walkLevel = Math.round(Number(v));
} catch { /* sin almacenamiento */ }
export const getWalkLevel = (): number => walkLevel;

/** Pasa al siguiente nivel de balanceo y avisa en pantalla. */
export function cycleWalkLevel(): number {
  walkLevel = (walkLevel + 1) % WALK_LEVELS.length;
  try { localStorage.setItem(LS_WALK, String(walkLevel)); } catch { /* sin almacenamiento */ }
  showToast("🚶 Balanceo al caminar: " + WALK_LEVELS[walkLevel].name, 2200);
  return walkLevel;
}

interface GaitState { moved: number; moving: boolean; phase: number; amp: number; }

/** Profundidad del agua en un punto (0 si no hay agua): superficie de los ríos menos la altura del suelo. */
function makeWaterProbe(ctx: GameContext): (x: number, z: number) => number {
  let meshes: AbstractMesh[] = [];
  let refreshed = -1e9;
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0), 200);
  return (x, z) => {
    const now = performance.now();
    if (now - refreshed > 3000) {
      refreshed = now;
      meshes = ctx.scene.meshes.filter((m) => m.getTotalVertices() > 0 && (m.name === "ribbon" || /^agua/i.test(m.material?.name ?? "")));
    }
    if (!meshes.length) return 0;
    ray.origin.set(x, 80, z);
    const hit = ctx.scene.pickWithRay(ray, (m) => meshes.includes(m));
    if (!hit?.hit || !hit.pickedPoint) return 0;
    return Math.max(0, hit.pickedPoint.y - ctx.terrain.groundY(x, z));
  };
}

/** Pisada: golpe sordo en tierra; chapoteo si hay agua. Se crea tras el primer gesto del usuario. */
function makeStepSound(ctx: GameContext): (water: number) => void {
  let ac: AudioContext | null = null;
  let buf: AudioBuffer | null = null;
  return (water) => {
    if (ctx.env.mute) return;
    try {
      if (!ac) {
        const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ac = new C();
        buf = ac.createBuffer(1, ac.sampleRate * 0.4, ac.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === "suspended") void ac.resume();
      const src = ac.createBufferSource();
      src.buffer = buf;
      const f = ac.createBiquadFilter();
      const g = ac.createGain();
      const t = ac.currentTime;
      if (water > 0.04) {
        f.type = "bandpass"; f.frequency.value = 1400 + Math.random() * 900; f.Q.value = 0.9;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.10 + Math.min(water, 0.8) * 0.12, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      } else {
        f.type = "lowpass"; f.frequency.value = 260 + Math.random() * 160;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      }
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(t, Math.random() * 0.2, 0.4);
    } catch { /* sin audio */ }
  };
}
const states = new WeakMap<GameContext, GaitState>();
/** Inclinación lateral de la cabeza (rad) por el paso; la lee look.ts. */
export let gaitRoll = 0;

/** Los controles informan la distancia recorrida en el cuadro; el balanceo se calcula en el siguiente. */
export function reportMove(ctx: GameContext, dist: number): void {
  const s = states.get(ctx);
  if (!s || !(dist > 0)) return;
  s.moved += dist;
  s.moving = true;
}

export async function setupGait(ctx: GameContext): Promise<void> {
  const cam = ctx.camera;
  const base = cam.position.clone();
  const s: GaitState = { moved: 0, moving: false, phase: 0, amp: 0 };
  states.set(ctx, s);
  const probe = makeWaterProbe(ctx);
  const step = makeStepSound(ctx);
  let depth = 0, probeT = 0, lastX = ctx.rig.position.x, lastZ = ctx.rig.position.z, lastStep = 0;

  ctx.onFrame((dt) => {
    // caminar por el agua: cuanto más honda, más se frena el avance (se corrige lo que avanzaron los controles el cuadro anterior)
    const p = ctx.rig.position;
    probeT += dt;
    if (probeT > 0.12 && (Math.abs(p.x - lastX) + Math.abs(p.z - lastZ) > 1e-4 || probeT > 1)) { probeT = 0; depth = probe(p.x, p.z); }
    if (depth > 0.04) {
      const k = 1 - 0.55 * Math.min(1, depth / 0.5);
      p.x = lastX + (p.x - lastX) * k;
      p.z = lastZ + (p.z - lastZ) * k;
    }
    lastX = p.x; lastZ = p.z;
    const lv = WALK_LEVELS[walkLevel];
    const visor = getState(ctx).stereo;
    const on = s.moving && (!visor || lv.visorBob > 0);
    s.amp += ((on ? 1 : 0) - s.amp) * Math.min(1, dt * EASE);
    const ph0 = s.phase;
    s.phase += (s.moved / (STRIDE * (depth > 0.04 ? 1.35 : 1))) * Math.PI * 2;
    if (Math.floor(s.phase / Math.PI) > Math.floor(ph0 / Math.PI) && performance.now() - lastStep > 180) {
      lastStep = performance.now();
      if (!visor) step(depth);
      ctx.events.dispatchEvent(new CustomEvent("footstep", { detail: { water: depth } }));   // el mando vibra suave en cada pisada
    }
    s.moved = 0;
    s.moving = false;
    const bob = lv.bobY * (visor ? lv.visorBob : 1), sway = visor ? 0 : lv.swayX;
    // temblor del suelo por pisadas de dinosaurios grandes (se apaga solo; sin temblor en el visor para no marear)
    const q = quakeOf(ctx);
    const qa = visor ? 0 : q.amp, tq = performance.now() * 0.001;
    q.amp *= Math.exp(-dt * 6);
    if (q.amp < 0.0002) q.amp = 0;
    cam.position.x = base.x + s.amp * sway * Math.sin(s.phase) + qa * Math.sin(tq * 61);
    cam.position.y = base.y - s.amp * bob * Math.abs(Math.sin(s.phase)) - Math.min(depth, 0.6) * 0.12 + qa * Math.sin(tq * 47 + 1.3);
    gaitRoll = visor ? 0 : s.amp * lv.roll * Math.sin(s.phase);
  });

  ctx.onDispose(() => {
    cam.position.copyFrom(base);
    states.delete(ctx);
  });
}
