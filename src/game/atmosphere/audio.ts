import type { DinoAgent, GameContext } from "../context";
import { loadSamples, loopSource, pick, playClip } from "./samples";
import { atmosState, type AmbientProfile, type AudioState } from "./state";
import { hyp } from "../world/hyp";

/** Un paisaje sonoro distinto por mundo (solo mezcla de grabaciones reales: nada se sintetiza por código). */
const PROFILES: Record<string, AmbientProfile> = {
  valle: { wind: 0.7, gust: 0.8, water: 0.5 },
  patagonia: { wind: 1.5, gust: 1.8, water: 1 },
  aysen: { wind: 0.5, gust: 0.6, water: 1.2 },
  atacama: { wind: 1.2, gust: 1.5, water: 0 }
};
PROFILES.arackar = { ...PROFILES.atacama, water: 0.6 };
PROFILES.atacamatitan = { ...PROFILES.atacama, water: 0.5 };
PROFILES.valle3d = PROFILES.valle;
PROFILES.atacama3d = PROFILES.atacama;
PROFILES.atacama360 = PROFILES.atacama;
const FALLBACK = PROFILES.valle;

const spatialOn = (): boolean => new URLSearchParams(location.search).get("audio3d") !== "0";
const setPos = (n: PannerNode, x: number, y: number, z: number): void => {
  if (n.positionX) { n.positionX.value = x; n.positionY.value = y; n.positionZ.value = z; } else n.setPosition(x, y, z);
};

/** Alcance (m) hasta donde se oye la respiración de un animal de largo L, y cuántos respiran a la vez. */
const breathReach = (L: number): number => 10 + L * 2.2;
const MAX_BREATH = 2;
/** El río se oye desde esta distancia (m); más lejos ya no. */
const RIVER_REACH = 160;
const MASTER_GAIN = 0.7;
const DIRS: [number, number][] = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

interface Breather { src: AudioBufferSourceNode; pan: PannerNode; gain: GainNode }

/**
 * Audio del mundo, solo con grabaciones reales (CC0). Se crea tras el primer gesto del usuario.
 * - Viento entre las hojas y lluvia: ambiente general.
 * - Agua: un río grabado colocado en el agua más cercana; se oye según los metros y desde su lado.
 * - Respiración de los animales grandes cuando el jugador se acerca, y rugidos/pisadas con dirección.
 * Mientras las grabaciones no llegan no suena nada (no hay respaldo sintetizado).
 */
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
    master.gain.value = MASTER_GAIN;
    // Cadena final: quita el subgrave que un parlante de celular no reproduce (solo gasta margen y distorsiona) y un
    // limitador que impide que la suma de capas pase de 0 dBFS (antes recortaba con animales grandes cerca).
    const hp = C.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 75;
    hp.Q.value = 0.5;
    const lim = C.createDynamicsCompressor();
    lim.threshold.value = -9;
    lim.knee.value = 6;
    lim.ratio.value = 20;
    lim.attack.value = 0.003;
    lim.release.value = 0.2;
    master.connect(hp); hp.connect(lim); lim.connect(C.destination);
    const P = PROFILES[ctx.worldKey] ?? FALLBACK;
    const rainG = C.createGain();
    rainG.gain.value = 0;
    rainG.connect(master);
    const audio: AudioState = { ctx: C, master, rainG, prof: P, samples: null, rainK: 0.9, timer: null, update: null };
    S.audio = audio;
    const lfoTo = (hz: number, depth: number, target: AudioParam): void => {
      const o = C.createOscillator(), g = C.createGain();   // solo mueve un volumen despacio: no se oye
      o.frequency.value = hz;
      g.gain.value = depth;
      o.connect(g);
      g.connect(target);
      o.start();
    };
    void loadSamples(C).then((smp) => {
      if (!smp || S.audio !== audio || C.state === "closed") return;
      audio.samples = smp;
      // Viento: dos tramos de viento entre las hojas que se turnan despacio; las ráfagas suben y bajan el volumen.
      const wmix = C.createGain();
      wmix.gain.value = Math.min(1.2, 0.55 * P.wind + 0.15);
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
      loopSource(C, smp.rain).connect(rainG);
      // Agua grabada, un solo punto sonoro que se coloca en el agua más cercana.
      let river: { pan: PannerNode; lp: BiquadFilterNode; gain: GainNode } | null = null;
      if (P.water > 0) {
        const vs = loopSource(C, smp.river), lp = C.createBiquadFilter(), gain = C.createGain(), pan = C.createPanner();
        lp.type = "lowpass";
        lp.frequency.value = 12000;
        gain.gain.value = 0;
        pan.panningModel = spatialOn() ? "HRTF" : "equalpower";
        pan.distanceModel = "inverse";
        pan.refDistance = 7;
        pan.rolloffFactor = 1.25;
        vs.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(master);
        river = { pan, lp, gain };
      }
      const breathers = new Map<DinoAgent, Breather>();
      let acc = 1;
      audio.update = (dt: number): void => {
        acc += dt;
        if (acc < 0.12) return;
        acc = 0;
        const m = ctx.env.mute ? 0 : 1, p = ctx.camera.globalPosition, t = C.currentTime;
        if (river) {
          // ¿a cuántos metros está el agua y de qué lado? Se prueba en 8 direcciones y se elige la más cercana.
          const d0 = ctx.water.distTo(p.x, p.z);
          let g = 0, px = p.x, pz = p.z, cut = 12000;
          if (d0 < RIVER_REACH) {
            if (d0 <= 0) g = 1;
            else {
              let best = d0, bx = 0, bz = 0;
              for (const [dx, dz] of DIRS) {
                const d1 = ctx.water.distTo(p.x + dx * 6, p.z + dz * 6);
                if (d1 < best) { best = d1; bx = dx; bz = dz; }
              }
              if (bx === 0 && bz === 0) { bx = 1; bz = 0; }
              px = p.x + bx * d0; pz = p.z + bz * d0;
              g = Math.max(0, 1 - d0 / RIVER_REACH);
            }
            // el aire se come los agudos con la distancia: lejos suena sordo
            cut = Math.max(900, 12000 / (1 + d0 / 18));
          }
          setPos(river.pan, px, p.y - 1, pz);
          river.lp.frequency.setTargetAtTime(cut, t, 0.2);
          river.gain.gain.setTargetAtTime(0.55 * Math.min(1.4, P.water) * g * m, t, 0.25);
        }
        // Respiración: los animales grandes más cercanos, cada uno desde su cabeza.
        const near: { d: DinoAgent; dist: number }[] = [];
        for (const d of ctx.dinos) {
          if (d.ready === false || d.length < 4) continue;
          const dist = hyp(d.x - p.x, d.z - p.z);
          if (dist < breathReach(d.length)) near.push({ d, dist });
        }
        near.sort((a, b) => a.dist - b.dist);
        const live = new Set(near.slice(0, MAX_BREATH).map((n) => n.d));
        for (const [d, b] of breathers) {
          if (live.has(d)) continue;
          b.gain.gain.setTargetAtTime(0, t, 0.3);
          b.src.stop(t + 1.5);
          setTimeout(() => { b.gain.disconnect(); b.pan.disconnect(); }, 1800);
          breathers.delete(d);
        }
        for (const { d, dist } of near.slice(0, MAX_BREATH)) {
          const L = d.length, R = breathReach(L);
          let b = breathers.get(d);
          if (!b) {
            // animal más grande = respiración más lenta y más grave
            const src = loopSource(C, pick(smp.breath), Math.max(0.42, Math.min(0.9, 1.1 - L * 0.04)) * (0.95 + Math.random() * 0.1));
            const gain = C.createGain(), pan = C.createPanner();
            gain.gain.value = 0;
            pan.panningModel = spatialOn() ? "HRTF" : "equalpower";
            pan.distanceModel = "linear";
            pan.refDistance = 2;
            pan.maxDistance = R;
            pan.rolloffFactor = 1;
            src.connect(gain); gain.connect(pan); pan.connect(master);
            b = { src, pan, gain };
            breathers.set(d, b);
          }
          setPos(b.pan, d.x, d.root.position.y + Math.max(1.2, L * 0.28), d.z);
          b.gain.gain.setTargetAtTime(Math.min(0.8, 0.3 + L * 0.04) * m * Math.min(1, (R - dist) / 6), t, 0.3);
        }
      };
    });

    if (ctx.world.herd) {
      audio.timer = window.setInterval(() => {
        const smp = audio.samples;
        if (ctx.env.mute || C.state !== "running" || !smp || !ctx.dinos.length) return;
        // Bramido con dirección: sale de un dinosaurio real y se oye desde donde está (más débil cuanto más lejos).
        const d = ctx.dinos[Math.floor(Math.random() * ctx.dinos.length)];
        const L = d.length ?? 8, t0 = C.currentTime;
        let dest: AudioNode = master;
        if (spatialOn()) {
          const pn = C.createPanner();
          pn.panningModel = "HRTF";
          pn.distanceModel = "inverse";
          pn.refDistance = 10;
          pn.rolloffFactor = 1.1;
          setPos(pn, d.x, d.root.position.y + Math.max(1, L * 0.25), d.z);
          pn.connect(master);
          dest = pn;
        }
        // Rugido grabado: cuanto más grande el animal, más grave y más lento.
        const grp = L < 6 ? smp.roars.chico : L < 14 ? smp.roars.medio : smp.roars.grande;
        const clip = pick(grp);
        const src = playClip(C, clip, t0, Math.max(0.6, Math.min(1.15, 1.3 - L * 0.035)) * (0.95 + Math.random() * 0.1), 0.8, dest);
        src.addEventListener("ended", () => { if (dest !== master) dest.disconnect(); });
        d.roar?.(1.7);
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

  ctx.onFrame((dt) => {
    const a = S.audio;
    if (!a) return;
    const m = ctx.env.mute ? 0 : 1, R = ctx.env.rain;
    a.rainG.gain.value = a.rainK * R * m;
    a.update?.(dt);
    a.master.gain.value = ctx.env.mute ? 0 : MASTER_GAIN;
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
      void a.ctx.close().catch(() => undefined);
      S.audio = null;
    }
  });
}
