import type { GameContext } from "../context";
import { atmosState } from "../atmosphere/state";
import { pick, playClip } from "../atmosphere/samples";

/** Temblor del suelo: lo escribe cada pisada fuerte y lo lee el balanceo de la cámara (que lo apaga solo). */
const quakes = new WeakMap<GameContext, { amp: number }>();
export function quakeOf(ctx: GameContext): { amp: number } {
  let q = quakes.get(ctx);
  if (!q) { q = { amp: 0 }; quakes.set(ctx, q); }
  return q;
}

let busy = 0, last = 0;

/**
 * Pisada de dinosaurio: golpes grabados de tierra, hojas y piedra bajados de tono, que salen de donde pisa y se oyen
 * más débiles cuanto más lejos. Cuanto más grande el animal, más grave y fuerte; si corre, más seco.
 * Los grandes cercanos hacen temblar el piso. Nada se sintetiza: sin las grabaciones solo queda el temblor.
 */
export function dinoStep(ctx: GameContext, x: number, y: number, z: number, L: number, running: boolean, dist: number): void {
  if (ctx.env.mute) return;
  const reach = 25 + L * 5;
  if (dist > reach) return;
  if (L >= 7 && dist < 10 + L * 2.5) {
    const q = quakeOf(ctx), a = Math.min(0.022, 0.0016 * L) * (1 - dist / (10 + L * 2.5)) * (running ? 1.5 : 1);
    if (a > q.amp) q.amp = a;
  }
  const A = atmosState(ctx).audio;
  if (!A || !A.samples || A.ctx.state !== "running") return;
  if (busy >= 5 || performance.now() - last < 45) return;
  last = performance.now();
  busy++;
  const C = A.ctx, t0 = C.currentTime, smp = A.samples;
  const out = C.createGain();
  out.gain.value = 1;
  if (new URLSearchParams(location.search).get("audio3d") !== "0") {
    const pn = C.createPanner();
    pn.panningModel = dist < 18 ? "HRTF" : "equalpower";   // de cerca se ubica con los dos oídos (detrás, al lado, arriba)
    pn.distanceModel = "linear";
    pn.refDistance = 4;
    pn.maxDistance = reach;
    pn.rolloffFactor = 1;
    if (pn.positionX) { pn.positionX.value = x; pn.positionY.value = y + 0.5; pn.positionZ.value = z; } else pn.setPosition(x, y + 0.5, z);
    out.connect(pn);
    pn.connect(A.master);
  } else out.connect(A.master);
  const rate = Math.max(0.42, Math.min(0.95, 1.05 - L * 0.04)) * (0.94 + Math.random() * 0.12) * (running ? 1.08 : 1);
  const g = Math.min(0.95, 0.25 + L * 0.045) * (running ? 1.15 : 1);
  const s1 = playClip(C, pick(smp.steps), t0, rate, g, out);
  playClip(C, pick(smp.earth), t0, rate * 0.8, g * 0.7, out);   // la tierra que se aplasta bajo el pie
  s1.onended = () => { busy--; out.disconnect(); };
}
