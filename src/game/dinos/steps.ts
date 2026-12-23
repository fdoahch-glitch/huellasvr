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

const bufs = new WeakMap<AudioContext, AudioBuffer>();
let busy = 0, last = 0;

/**
 * Pisada de dinosaurio: golpe grave con crujido de tierra, que sale de donde pisa y se oye más débil cuanto más lejos.
 * Cuanto más grande el animal, más grave y fuerte; si corre, más seco. Los grandes cercanos hacen temblar el piso.
 */
export function dinoStep(ctx: GameContext, x: number, y: number, z: number, L: number, running: boolean, dist: number): void {
  if (ctx.env.mute) return;
  const reach = 25 + L * 5;
  if (dist > reach) return;
  const near = 1 - dist / reach;
  if (L >= 7 && dist < 10 + L * 2.5) {
    const q = quakeOf(ctx), a = Math.min(0.022, 0.0016 * L) * (1 - dist / (10 + L * 2.5)) * (running ? 1.5 : 1);
    if (a > q.amp) q.amp = a;
  }
  const A = atmosState(ctx).audio;
  if (!A || A.ctx.state !== "running") return;
  const C = A.ctx, t0 = C.currentTime;
  if (busy >= 8 || performance.now() - last < 45) return;
  last = performance.now();
  busy++;
  let nb = bufs.get(C);
  if (!nb) {
    nb = C.createBuffer(1, Math.floor(C.sampleRate * 0.3), C.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    bufs.set(C, nb);
  }
  const peak = Math.min(0.5, 0.04 + L * 0.018) * (0.25 + 0.75 * near * near) * (running ? 1.35 : 1);
  const dur = 0.16 + Math.min(0.5, L * 0.025);
  const o = C.createOscillator(), og = C.createGain(), n = C.createBufferSource(), nf = C.createBiquadFilter(), ng = C.createGain(), out = C.createGain();
  const f0 = Math.max(42, 140 - L * 5);
  o.type = "sine";
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.45, t0 + dur);
  og.gain.setValueAtTime(0.0001, t0);
  og.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
  og.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  n.buffer = nb;
  nf.type = "lowpass";
  nf.frequency.value = 260 + Math.min(L, 20) * 14;
  ng.gain.setValueAtTime(0.0001, t0);
  ng.gain.exponentialRampToValueAtTime(peak * 0.7, t0 + 0.01);
  ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.8);
  o.connect(og); og.connect(out);
  n.connect(nf); nf.connect(ng); ng.connect(out);
  if (new URLSearchParams(location.search).get("audio3d") !== "0") {
    const pn = C.createPanner();
    pn.panningModel = "equalpower";
    pn.distanceModel = "inverse";
    pn.refDistance = 12;
    pn.rolloffFactor = 0.8;
    if (pn.positionX) { pn.positionX.value = x; pn.positionY.value = y + 0.5; pn.positionZ.value = z; } else pn.setPosition(x, y + 0.5, z);
    out.connect(pn);
    pn.connect(A.master);
  } else out.connect(A.master);
  // Golpe grabado de pisada (tierra y hojas), bajado de tono según el tamaño: el grave sintético le pone el peso.
  const smp = A.samples;
  if (smp) {
    const rate = Math.max(0.42, Math.min(0.95, 1.05 - L * 0.04)) * (0.94 + Math.random() * 0.12);
    playClip(C, pick(smp.steps), t0, rate, Math.min(1.4, peak * 3.2), out);
  }
  o.start(t0);
  n.start(t0, Math.random() * 0.1, dur);
  o.stop(t0 + dur + 0.02);
  o.onended = () => { busy--; out.disconnect(); };
}
