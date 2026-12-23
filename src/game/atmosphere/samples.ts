/**
 * Sonidos grabados (todos CC0, ver public/audio/LICENCIAS.md): viento entre las hojas, lluvia, río, pisadas sueltas y rugidos.
 * No hay ningún sonido sintetizado por código: mientras no llegan las grabaciones, simplemente no suena nada.
 * Se cargan una vez por AudioContext, sin bloquear el juego.
 */
export interface Clip { buf: AudioBuffer; off: number; dur: number }
export interface Samples {
  windA: AudioBuffer; windB: AudioBuffer; rain: AudioBuffer; river: AudioBuffer;
  steps: Clip[];
  /** Pisadas del jugador y de los dinosaurios sobre tierra: barro, hojas, grava y piedra. */
  earth: Clip[];
  /** Chapoteos al caminar por el agua. */
  splash: Clip[];
  /** Respiración de un animal grande (bucles de varios segundos). */
  breath: AudioBuffer[];
  /** Rugidos por tamaño del animal: chico (< 6 m), medio y grande (> 14 m). */
  roars: { chico: Clip[]; medio: Clip[]; grande: Clip[] };
}

// Posición de cada golpe dentro de pisadas.mp3 y de cada rugido dentro de rugidos.mp3 (los genera scripts/audio/build.py).
const STEP_AT = [0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.6], STEP_DUR = 0.5;
const ROAR_AT: [keyof Samples["roars"], number, number][] = [
  ["chico", 0, 0.906], ["chico", 1.006, 1.127], ["chico", 2.234, 0.834],
  ["medio", 3.167, 0.946], ["medio", 4.213, 1.131], ["medio", 5.445, 0.609], ["medio", 6.154, 1.523],
  ["grande", 7.777, 7.221], ["grande", 15.098, 1.275]
];

const EARTH_AT: [number, number][] = [[0, 0.26], [0.36, 0.391], [0.851, 0.474], [1.426, 0.704], [2.229, 0.293]];
const SPLASH_AT: [number, number][] = [[0, 0.6], [0.7, 0.6], [1.4, 0.6], [2.1, 0.6], [2.8, 0.6], [3.5, 0.6]];

const cache = new WeakMap<AudioContext, Promise<Samples | null>>();

async function get(C: AudioContext, name: string): Promise<AudioBuffer> {
  const r = await fetch(`./audio/${name}.mp3`);
  if (!r.ok) throw new Error(`audio ${name}: ${r.status}`);
  return C.decodeAudioData(await r.arrayBuffer());
}

export function loadSamples(C: AudioContext): Promise<Samples | null> {
  let p = cache.get(C);
  if (!p) {
    p = (async () => {
      try {
        const [windA, windB, rain, river, st, ro, ea, sp, ba, bb] = await Promise.all(["viento_a", "viento_b", "lluvia", "rio", "pisadas", "rugidos", "tierra", "chapoteo", "respira_a", "respira_b"].map((n) => get(C, n)));
        const roars: Samples["roars"] = { chico: [], medio: [], grande: [] };
        for (const [g, off, dur] of ROAR_AT) roars[g].push({ buf: ro, off, dur });
        return { windA, windB, rain, river, steps: STEP_AT.map((off) => ({ buf: st, off, dur: STEP_DUR })), earth: EARTH_AT.map(([off, dur]) => ({ buf: ea, off, dur })), splash: SPLASH_AT.map(([off, dur]) => ({ buf: sp, off, dur })), breath: [ba, bb], roars };
      } catch (e) {
        console.warn("audio: no se pudieron cargar los sonidos grabados (queda en silencio)", e);
        return null;
      }
    })();
    cache.set(C, p);
  }
  return p;
}

/** Fuente en bucle, empezando en un punto al azar para que dos mundos o dos arranques no suenen idénticos. */
export function loopSource(C: AudioContext, buf: AudioBuffer, rate = 1): AudioBufferSourceNode {
  const s = C.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.playbackRate.value = rate;
  s.start(0, Math.random() * buf.duration);
  return s;
}

/** Un golpe o rugido suelto; `rate` más bajo = más grave y más lento (animal más grande). */
export function playClip(C: AudioContext, c: Clip, at: number, rate: number, gain: number, dest: AudioNode): AudioBufferSourceNode {
  const s = C.createBufferSource(), g = C.createGain();
  s.buffer = c.buf;
  s.playbackRate.value = rate;
  const d = c.dur / rate;
  g.gain.setValueAtTime(gain, at);
  g.gain.setValueAtTime(gain, at + d - 0.04);
  g.gain.linearRampToValueAtTime(0, at + d);
  s.connect(g);
  g.connect(dest);
  s.start(at, c.off, c.dur);
  s.onended = () => g.disconnect();
  return s;
}

export const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
