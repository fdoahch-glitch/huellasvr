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
    // Ruido rosa (más grave y suave que el blanco) con la costura del bucle fundida: sin siseo agudo ni "clic" cada vuelta.
    const LEN = 10, FADE = 1.5, sr = C.sampleRate;
    const nb = C.createBuffer(1, Math.floor(sr * LEN), sr), d = nb.getChannelData(0);
    const total = d.length + Math.floor(sr * FADE), raw = new Float32Array(total);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < total; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    const fl = Math.floor(sr * FADE);
    for (let i = 0; i < d.length; i++) d[i] = raw[i];
    for (let i = 0; i < fl; i++) { const k = i / fl; d[i] = raw[i] * k + raw[d.length + i] * (1 - k); }
    const src = (f: number, type: BiquadFilterType, q: number): BiquadFilterNode => {
      const s = C.createBufferSource();
      s.buffer = nb;
      s.loop = true;
      const fl2 = C.createBiquadFilter();
      fl2.type = type;
      fl2.frequency.value = f;
      fl2.Q.value = q;
      s.connect(fl2);
      s.start(0, Math.random() * LEN);
      return fl2;
    };
    /** LFO lento con su profundidad, conectado a un parámetro (variación lenta, nunca un patrón fijo). */
    const lfoTo = (hz: number, depth: number, target: AudioParam, type: OscillatorType = "sine"): void => {
      const o = C.createOscillator(), g = C.createGain();
      o.type = type;
      o.frequency.value = hz;
      g.gain.value = depth;
      o.connect(g);
      g.connect(target);
      o.start();
    };
    const P = PROFILES[ctx.worldKey] ?? FALLBACK;
    // Viento: ruido rosa pasa-bajos cuyo tono y volumen se mueven con tres ondas lentas que no coinciden entre sí.
    const wind = src(P.windF * 0.8, "lowpass", 0.3 + P.windQ * 0.4), wg = C.createGain();
    wg.gain.value = 0.2 * P.wind;
    wind.connect(wg);
    wg.connect(master);
    lfoTo(0.043, P.windF * 0.35, wind.frequency);
    lfoTo(0.071, P.windF * 0.2, wind.frequency);
    lfoTo(0.057, 0.09 * P.gust * Math.min(1, P.wind), wg.gain);
    lfoTo(0.13, 0.04 * P.gust * Math.min(1, P.wind), wg.gain);
    if (P.windQ > 1) {
      // silbido fino del desierto: una banda estrecha y muy tenue que sube y baja
      const wh = src(P.windF * 2.2, "bandpass", 6), whg = C.createGain();
      whg.gain.value = 0.035 * P.wind;
      wh.connect(whg);
      whg.connect(master);
      lfoTo(0.05, 0.03, whg.gain);
      lfoTo(0.061, P.windF * 0.4, wh.frequency);
    }
    // Agua: ruido rosa en banda media con borboteo lento (no un chorro uniforme).
    const wat = src(650, "bandpass", 0.6), wag = C.createGain();
    wag.gain.value = 0.1 * P.water;
    wat.connect(wag);
    wag.connect(master);
    lfoTo(0.31, 0.04 * P.water, wag.gain);
    lfoTo(0.83, 0.025 * P.water, wag.gain);
    lfoTo(0.09, 180, wat.frequency);
    // Lluvia: ruido rosa suavizado por arriba y sin graves, para que sea gotas y no siseo.
    const rain0 = src(1500, "highpass", 0.4), rain = C.createBiquadFilter(), rainG = C.createGain();
    rain.type = "lowpass";
    rain.frequency.value = 6500;
    rain0.connect(rain);
    rainG.gain.value = 0;
    rain.connect(rainG);
    rainG.connect(master);
    // Grillos: tono puro en ráfagas cortas que a su vez aparecen y se van despacio.
    const cr = C.createOscillator(), cg = C.createGain(), cl = C.createOscillator(), clg = C.createGain(), cricG = C.createGain(), cs = C.createGain();
    cr.frequency.value = 4300;
    cl.type = "triangle";
    cl.frequency.value = 11;
    clg.gain.value = 0.5;
    cg.gain.value = 0.5;
    cl.connect(clg);
    clg.connect(cg.gain);
    cr.connect(cg);
    cs.gain.value = 0.55;
    lfoTo(0.4, 0.45, cs.gain);
    cg.connect(cs);
    cricG.gain.value = 0;
    cs.connect(cricG);
    cricG.connect(master);
    cr.start();
    cl.start();
    // Insectos de día: tono suave que respira (cigarras), sin ruido agudo.
    const ins = C.createOscillator(), ins2 = C.createOscillator(), insG = C.createGain(), insS = C.createGain();
    ins.frequency.value = 3600 + Math.random() * 600;
    ins2.frequency.value = ins.frequency.value * 1.5;
    const i2g = C.createGain();
    i2g.gain.value = 0.3;
    insS.gain.value = 0.5;
    lfoTo(0.17, 0.4, insS.gain);
    lfoTo(26 + Math.random() * 6, 0.1, insS.gain);
    ins.connect(insS);
    ins2.connect(i2g);
    i2g.connect(insS);
    insG.gain.value = 0;
    insS.connect(insG);
    insG.connect(master);
    ins.start();
    ins2.start();
    // Retumbar lejano: ruido rosa muy grave y lento
    const rum = src(90, "lowpass", 0.5), rumG = C.createGain(), rumS = C.createGain();
    rumG.gain.value = 0;
    rumS.gain.value = 0.7;
    lfoTo(0.05, 0.3, rumS.gain);
    rum.connect(rumS);
    rumS.connect(rumG);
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
    a.rainG.gain.value = 0.16 * R * m;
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
