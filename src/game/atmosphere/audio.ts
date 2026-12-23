import type { GameContext } from "../context";
import { loadSamples, loopSource, pick, playClip, type Samples } from "./samples";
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
    wg.gain.value = 0.3 * P.wind;
    wind.connect(wg);
    wg.connect(master);
    lfoTo(0.043, P.windF * 0.35, wind.frequency);
    lfoTo(0.071, P.windF * 0.2, wind.frequency);
    lfoTo(0.057, 0.09 * P.gust * Math.min(1, P.wind), wg.gain);
    lfoTo(0.13, 0.04 * P.gust * Math.min(1, P.wind), wg.gain);
    // Agua: ruido rosa en banda media con borboteo lento (no un chorro uniforme).
    const wat = src(650, "bandpass", 0.6), wag = C.createGain();
    wag.gain.value = 0.1 * P.water;
    wat.connect(wag);
    wag.connect(master);
    lfoTo(0.31, 0.04 * P.water, wag.gain);
    lfoTo(0.83, 0.025 * P.water, wag.gain);
    lfoTo(0.09, 180, wat.frequency);
    // Lluvia: ruido rosa suavizado por arriba y sin graves, para que sea gotas y no siseo.
    const rain0 = src(700, "highpass", 0.4), rain = C.createBiquadFilter(), rainG = C.createGain();
    rain.type = "lowpass";
    rain.frequency.value = 5000;
    rain0.connect(rain);
    rainG.gain.value = 0;
    rain.connect(rainG);
    rainG.connect(master);
    // Sin grillos, cigarras ni pájaros cantores: no existían en la era de los dinosaurios (quedan nodos mudos por compatibilidad).
    const cricG = C.createGain(), insG = C.createGain();
    // Retumbar lejano: ruido rosa muy grave y lento
    const rum = src(90, "lowpass", 0.5), rumG = C.createGain(), rumS = C.createGain();
    rumG.gain.value = 0;
    rumS.gain.value = 0.7;
    lfoTo(0.05, 0.3, rumS.gain);
    rum.connect(rumS);
    rumS.connect(rumG);
    rumG.connect(master);
    const audio = { ctx: C, master, rainG, cricG, insG, rumG, prof: P, samples: null as Samples | null, rainK: 0.3, timer: null as number | null, ambT: null as number | null };
    S.audio = audio;
    // Sonidos grabados: cuando llegan, reemplazan al viento, la lluvia y el agua sintetizados.
    void loadSamples(C).then((smp) => {
      if (!smp || S.audio !== audio || C.state === "closed") return;
      audio.samples = smp;
      // Viento: dos tramos de viento entre las hojas que se turnan despacio; las ráfagas suben y bajan el volumen.
      wg.disconnect();
      const wmix = C.createGain();
      wmix.gain.value = Math.min(1.6, 0.9 * P.wind + 0.25);
      wmix.connect(master);
      const rate = 0.85 + 0.1 * Math.min(2, P.wind);
      for (const [b, hz] of [[smp.windA, 0.037], [smp.windB, 0.053]] as const) {
        const s = loopSource(C, b, rate), g = C.createGain();
        g.gain.value = 0.55;
        lfoTo(hz, 0.4, g.gain);
        lfoTo(hz * 3.1, 0.12 * P.gust, g.gain);
        s.connect(g);
        g.connect(wmix);
      }
      // Lluvia grabada (el volumen lo sigue moviendo el ciclo de lluvia del mundo).
      const rs = loopSource(C, smp.rain), rg = C.createGain();
      rg.gain.value = 0;
      rs.connect(rg);
      rg.connect(master);
      rainG.disconnect();
      audio.rainG = rg;
      audio.rainK = 0.9;
      // Río o arroyo grabado donde el mundo tiene agua.
      if (P.water > 0) {
        wag.disconnect();
        const vs = loopSource(C, smp.river), vg = C.createGain();
        vg.gain.value = 0.38 * Math.min(1.4, P.water);
        lfoTo(0.07, 0.06, vg.gain);
        vs.connect(vg);
        vg.connect(master);
      }
    });

    if (ctx.world.herd) {
      audio.timer = window.setInterval(() => {
        if (ctx.env.mute || C.state !== "running") return;
        const t0 = C.currentTime, o = C.createOscillator(), gg = C.createGain(), f = C.createBiquadFilter(), smp = audio.samples;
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
        const L = d?.length ?? 8;
        let dest: AudioNode = master;
        if (d && new URLSearchParams(location.search).get("audio3d") !== "0") {
          const pn = C.createPanner();
          pn.panningModel = "HRTF";
          pn.distanceModel = "inverse";
          pn.refDistance = 10;
          pn.rolloffFactor = 1.1;
          if (pn.positionX) { pn.positionX.value = d.x; pn.positionY.value = d.root.position.y + Math.max(1, d.length * 0.25); pn.positionZ.value = d.z; }
          else pn.setPosition(d.x, d.root.position.y + 1.5, d.z);
          pn.connect(master);
          dest = pn;
        }
        if (smp) {
          // Rugido grabado: cuanto más grande el animal, más grave y más lento.
          const grp = L < 6 ? smp.roars.chico : L < 14 ? smp.roars.medio : smp.roars.grande;
          playClip(C, pick(grp), t0, Math.max(0.6, Math.min(1.15, 1.3 - L * 0.035)) * (0.95 + Math.random() * 0.1), 0.9, dest);
        } else {
          gg.gain.cancelScheduledValues(t0);
          gg.gain.setValueAtTime(0, t0);
          gg.gain.linearRampToValueAtTime(d ? 0.3 : 0.12, t0 + 0.3);
          gg.gain.linearRampToValueAtTime(0, t0 + 1.7);
          gg.connect(dest);
          o.start();
          o.stop(t0 + 1.8);
        }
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
    const quiet = ctx.env.mute || C.state !== "running" || ctx.env.rain > 0.4;
    if (!quiet) {
      const t0 = C.currentTime + 0.02, pan = Math.random() * 1.8 - 0.9;
      if (P.frog > 0 && S.star > 0.3) {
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
    a.rainG.gain.value = a.rainK * R * m;
    // el retumbar lejano sube un poco de noche y con lluvia (sin grillos ni pájaros cantores: no existían en la era de los dinosaurios)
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
