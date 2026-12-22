import type { GameContext } from "../context";
import { atmosState, type AmbientProfile } from "./state";

/** Un paisaje sonoro distinto por mundo. */
const PROFILES: Record<string, AmbientProfile> = {
  // valle: pradera húmeda, mucha vida
  valle: { wind: 0.7, windF: 420, windQ: 0.5, gust: 0.8, water: 0.5, insects: 1, rumble: 0.3, bird: 2.6, birdLo: 1800, birdHi: 4200, frog: 0.5 },
  // patagonia: viento grande y ráfagas, agua fría, pocas aves graves
  patagonia: { wind: 1.5, windF: 330, windQ: 0.4, gust: 1.8, water: 1, insects: 0.1, rumble: 0.4, bird: 9, birdLo: 900, birdHi: 2000, frog: 0 },
  // aysén jurásico: selva densa, zumbido fuerte, ranas, retumbar profundo
  aysen: { wind: 0.5, windF: 380, windQ: 0.6, gust: 0.6, water: 1.2, insects: 1.6, rumble: 1, bird: 4.5, birdLo: 700, birdHi: 1500, frog: 1.4 },
  // atacama: desierto seco, silbido fino del viento, casi sin vida
  atacama: { wind: 1.2, windF: 700, windQ: 1.4, gust: 1.5, water: 0, insects: 0.25, rumble: 0.7, bird: 14, birdLo: 2200, birdHi: 3600, frog: 0 }
};
PROFILES.arackar = { ...PROFILES.atacama, water: 0.6, bird: 11 };
PROFILES.atacamatitan = { ...PROFILES.atacama, water: 0.5 };
PROFILES.valle3d = PROFILES.valle;
PROFILES.atacama3d = PROFILES.atacama;
PROFILES.atacama360 = PROFILES.atacama;
const FALLBACK = PROFILES.valle;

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
    const P = PROFILES[ctx.worldKey] ?? FALLBACK;
    const wind = src(P.windF, "bandpass", P.windQ), wg = C.createGain();
    wg.gain.value = 0.18 * P.wind;
    wind.connect(wg);
    wg.connect(master);
    const lfo = C.createOscillator(), lg = C.createGain();
    lfo.frequency.value = 0.12;
    lg.gain.value = 0.1 * P.gust * Math.min(1, P.wind);
    lfo.connect(lg);
    lg.connect(wg.gain);
    lfo.start();
    const wat = src(900, "lowpass", 0.4), wag = C.createGain();
    wag.gain.value = 0.12 * P.water;
    wat.connect(wag);
    wag.connect(master);
    const l2 = C.createOscillator(), g2 = C.createGain();
    l2.frequency.value = 0.7;
    g2.gain.value = 0.05 * P.water;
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
    // insectos de día: ruido agudo con trémolo rápido (cigarras); retumbar lejano: ruido muy grave y lento
    const ins = src(5200, "bandpass", 3), insG = C.createGain(), il = C.createOscillator(), ilg = C.createGain();
    insG.gain.value = 0;
    ilg.gain.value = 0.5;
    il.frequency.value = 38 + Math.random() * 10;
    il.connect(ilg);
    ilg.connect(insG.gain);
    il.start();
    ins.connect(insG);
    insG.connect(master);
    const rum = src(60, "lowpass", 0.7), rumG = C.createGain(), rl = C.createOscillator(), rlg = C.createGain();
    rumG.gain.value = 0;
    rl.frequency.value = 0.05;
    rlg.gain.value = 0.3;
    rl.connect(rlg);
    rlg.connect(rumG.gain);
    rl.start();
    rum.connect(rumG);
    rumG.connect(master);
    const audio = { ctx: C, master, rainG, cricG, insG, rumG, prof: P, timer: null as number | null, ambT: null as number | null };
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
        // Bramido con dirección: sale de un dinosaurio real y se oye desde donde está (más débil cuanto más lejos).
        const d = ctx.dinos.length ? ctx.dinos[Math.floor(Math.random() * ctx.dinos.length)] : null;
        if (d && new URLSearchParams(location.search).get("audio3d") !== "0") {
          const pn = C.createPanner();
          pn.panningModel = "HRTF";
          pn.distanceModel = "inverse";
          pn.refDistance = 10;
          pn.rolloffFactor = 1.1;
          if (pn.positionX) { pn.positionX.value = d.x; pn.positionY.value = d.root.position.y + Math.max(1, d.length * 0.25); pn.positionZ.value = d.z; }
          else pn.setPosition(d.x, d.root.position.y + 1.5, d.z);
          gg.gain.cancelScheduledValues(t0);
          gg.gain.setValueAtTime(0, t0);
          gg.gain.linearRampToValueAtTime(0.3, t0 + 0.3);
          gg.gain.linearRampToValueAtTime(0, t0 + 1.7);
          gg.connect(pn);
          pn.connect(master);
        } else gg.connect(master);
        o.start();
        o.stop(t0 + 1.8);
        d?.roar?.(1.7);
      }, 9000 + Math.random() * 6000);
    }
    scheduleVoices(ctx, S, C, master);
  } catch (e) {
    console.warn("audio", e);
  }
}

/** Voces sueltas del ambiente: pájaros de día y ranas de noche, cada una con su lugar en el estéreo. */
function scheduleVoices(ctx: GameContext, S: ReturnType<typeof atmosState>, C: AudioContext, out: AudioNode): void {
  const a = S.audio;
  if (!a) return;
  const P = a.prof;
  const voice = (f0: number, f1: number, dur: number, peak: number, type: OscillatorType, at: number, pan: number): void => {
    const o = C.createOscillator(), g = C.createGain(), sp = C.createStereoPanner();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + dur * 0.25);
    g.gain.linearRampToValueAtTime(0, at + dur);
    sp.pan.value = pan;
    o.connect(g);
    g.connect(sp);
    sp.connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
  };
  const tick = (): void => {
    const day = 1 - S.star, quiet = ctx.env.mute || C.state !== "running" || ctx.env.rain > 0.4;
    const bird = P.bird > 0 && Math.random() < day;
    if (!quiet) {
      const t0 = C.currentTime + 0.02, pan = Math.random() * 1.8 - 0.9;
      if (bird) {
        // trino corto de 2 a 4 notas con tono propio
        const base = P.birdLo + Math.random() * (P.birdHi - P.birdLo), n = 2 + Math.floor(Math.random() * 3), dir = Math.random() < 0.5 ? 1 : -1;
        for (let i = 0; i < n; i++) voice(base * (1 + 0.06 * i * dir), base * (1.25 + 0.06 * i * dir), 0.09 + Math.random() * 0.06, 0.03 * day, "sine", t0 + i * 0.16, pan);
      } else if (P.frog > 0 && S.star > 0.3) {
        // croar de rana: pulsos graves con timbre rasposo
        const base = 160 + Math.random() * 120, n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) voice(base, base * 0.7, 0.11, 0.02 * Math.min(1, P.frog) * S.star, "sawtooth", t0 + i * 0.17, pan);
      }
    }
    const base = P.bird > 0 ? P.bird : 8;
    a.ambT = window.setTimeout(tick, (base * 0.5 + Math.random() * base) * 1000 / (P.frog > 0 && S.star > 0.3 ? 1.6 : 1));
  };
  a.ambT = window.setTimeout(tick, 2500 + Math.random() * 3000);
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
    // de día se oyen insectos; el retumbar lejano sube un poco de noche y con lluvia
    a.insG.gain.value = 0.02 * a.prof.insects * (1 - S.star) * (1 - R) * m;
    a.rumG.gain.value = 0.06 * a.prof.rumble * (0.6 + 0.4 * S.star + 0.4 * R) * m;
    a.master.gain.value = ctx.env.mute ? 0 : 0.7;
    // El oyente sigue la cabeza (también en el visor) para que el sonido con dirección gire con la mirada.
    const L = a.ctx.listener, p = ctx.camera.globalPosition, f = ctx.camera.getForwardRay(1).direction;
    if (L.positionX) {
      L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
      L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(p.x, p.y, p.z);
      L.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  });

  ctx.onDispose(() => {
    for (const e of events) document.removeEventListener(e, unlock);
    const a = S.audio;
    if (a) {
      if (a.timer !== null) clearInterval(a.timer);
      if (a.ambT !== null) clearTimeout(a.ambT);
      void a.ctx.close().catch(() => undefined);
      S.audio = null;
    }
  });
}
