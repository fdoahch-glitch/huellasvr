import type { GameContext } from "../context";
import { atmosState } from "./state";

/** Audio procedural (viento, agua, lluvia, grillos, bramidos lejanos). Se crea tras el primer gesto del usuario. */
export function initAudio(ctx: GameContext): void {
  const S = atmosState(ctx);
  if (ctx.world.hub) return;
  if (S.audio) {
    if (S.audio.ctx.state === "suspended") void S.audio.ctx.resume();
    return;
  }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const C = new Ctor();
    const master = C.createGain();
    master.gain.value = 0.7;
    master.connect(C.destination);
    const nb = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), d = nb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5 + w * 0.15;
    }
    const src = (f: number, type: BiquadFilterType, q: number): BiquadFilterNode => {
      const s = C.createBufferSource();
      s.buffer = nb;
      s.loop = true;
      const fl = C.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      s.connect(fl);
      s.start();
      return fl;
    };
    const wind = src(420, "bandpass", 0.5), wg = C.createGain();
    wg.gain.value = 0.18;
    wind.connect(wg);
    wg.connect(master);
    const lfo = C.createOscillator(), lg = C.createGain();
    lfo.frequency.value = 0.12;
    lg.gain.value = 0.1;
    lfo.connect(lg);
    lg.connect(wg.gain);
    lfo.start();
    const wat = src(900, "lowpass", 0.4), wag = C.createGain();
    wag.gain.value = 0.12;
    wat.connect(wag);
    wag.connect(master);
    const l2 = C.createOscillator(), g2 = C.createGain();
    l2.frequency.value = 0.7;
    g2.gain.value = 0.05;
    l2.connect(g2);
    g2.connect(wag.gain);
    l2.start();
    const rain = src(3500, "highpass", 0.5), rainG = C.createGain();
    rainG.gain.value = 0;
    rain.connect(rainG);
    rainG.connect(master);
    const cr = C.createOscillator(), cg = C.createGain(), cl = C.createOscillator(), clg = C.createGain(), cricG = C.createGain();
    cr.frequency.value = 4300;
    cl.type = "square";
    cl.frequency.value = 13;
    clg.gain.value = 0.5;
    cg.gain.value = 0;
    cl.connect(clg);
    clg.connect(cg.gain);
    cr.connect(cg);
    cricG.gain.value = 0;
    cg.connect(cricG);
    cricG.connect(master);
    cr.start();
    cl.start();
    const audio = { ctx: C, master, rainG, cricG, timer: null as number | null };
    S.audio = audio;

    if (ctx.world.herd) {
      audio.timer = window.setInterval(() => {
        if (ctx.env.mute || C.state !== "running") return;
        const t0 = C.currentTime, o = C.createOscillator(), gg = C.createGain(), f = C.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(70 + Math.random() * 40, t0);
        o.frequency.exponentialRampToValueAtTime(45 + Math.random() * 20, t0 + 1.6);
        f.type = "lowpass";
        f.frequency.value = 260;
        gg.gain.setValueAtTime(0, t0);
        gg.gain.linearRampToValueAtTime(0.12, t0 + 0.3);
        gg.gain.linearRampToValueAtTime(0, t0 + 1.7);
        o.connect(f);
        f.connect(gg);
        gg.connect(master);
        o.start();
        o.stop(t0 + 1.8);
      }, 9000 + Math.random() * 6000);
    }
  } catch (e) {
    console.warn("audio", e);
  }
}

/** Alias semantico: llamar dentro de un gesto del usuario (pointerdown/touchend/keydown). */
export const unlockAudio = initAudio;

export async function setupAudio(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const S = atmosState(ctx);
  const unlock = (): void => initAudio(ctx);
  const events = ["pointerdown", "touchend", "keydown"] as const;
  for (const e of events) document.addEventListener(e, unlock, { passive: true });

  ctx.onFrame(() => {
    const a = S.audio;
    if (!a) return;
    const m = ctx.env.mute ? 0 : 1, R = ctx.env.rain;
    a.rainG.gain.value = 0.1 * R * m;
    a.cricG.gain.value = 0.012 * S.star * (1 - R) * m;
    a.master.gain.value = ctx.env.mute ? 0 : 0.7;
  });

  ctx.onDispose(() => {
    for (const e of events) document.removeEventListener(e, unlock);
    const a = S.audio;
    if (a) {
      if (a.timer !== null) clearInterval(a.timer);
      void a.ctx.close().catch(() => undefined);
      S.audio = null;
    }
  });
}
