import type { GameContext } from "../context";
import { atmosState } from "./state";

/* Narración: al mirar (o tocar) un dinosaurio, una voz cuenta quién es. En el visor reemplaza a la ficha flotante, que cortaba la escena.
   Voz sintetizada de antemano y de uso libre (ver public/audio/LICENCIAS.md); aquí solo se reproduce un MP3 de ~15 s. ?voz=0 la apaga. */
const CON_VOZ = new Set(["atacamatitan", "arackar", "gonkoken", "stegouros", "chilesaurus"]);
const cache = new Map<string, Promise<AudioBuffer | null>>();
let sonando: { id: string; src: AudioBufferSourceNode } | null = null;
const dicho = new Map<string, number>();
const REPITE = 60000;

export function callar(): void {
  try { sonando?.src.stop(); } catch { /* ya terminó */ }
  sonando = null;
}

/**
 * Cuenta quién es el dinosaurio. Devuelve true si la voz se hace cargo (suena, está por sonar o se contó hace poco);
 * false si no puede (silencio, sin audio, especie sin voz) y conviene mostrar la ficha escrita.
 */
export function narrar(ctx: GameContext, id: string): boolean {
  const A = atmosState(ctx).audio;
  if (!A || A.ctx.state !== "running" || ctx.env.mute || !CON_VOZ.has(id) || new URLSearchParams(location.search).get("voz") === "0") return false;
  const t = performance.now();
  if (sonando?.id === id || t - (dicho.get(id) ?? -1e9) < REPITE) return true;
  callar();
  dicho.set(id, t);
  const C = A.ctx;
  let p = cache.get(id);
  if (!p) {
    p = fetch(ctx.asset(`audio/voz/${id}.mp3`)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => C.decodeAudioData(b)).catch(() => { cache.delete(id); dicho.delete(id); return null; });
    cache.set(id, p);
  }
  void p.then((buf) => {
    if (!buf || C.state === "closed" || dicho.get(id) !== t) return;
    const src = C.createBufferSource(), g = C.createGain();
    src.buffer = buf;
    g.gain.value = 1.15;
    src.connect(g); g.connect(A.master);   // va por la mezcla general: el botón de silencio también la apaga
    src.onended = () => { g.disconnect(); if (sonando?.src === src) sonando = null; };
    src.start();
    sonando = { id, src };
  });
  return true;
}
