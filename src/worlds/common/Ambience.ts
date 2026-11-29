import {
  Color3, Color4, DynamicTexture, Matrix, Mesh, MeshBuilder, Scene, StandardMaterial, VertexData, type Camera
} from "@babylonjs/core";
import type { TimeOfDay } from "../../domain/habitats";
import type { BuiltWorld } from "./ProceduralWorld";

/**
 * Ambiente vivo (traído de la versión original): día / atardecer / noche con estrellas y luna,
 * lluvia, nubes que se mueven, corriente del río, pterosaurios, humo del volcán y sonido.
 */
export interface Ambience {
  readonly mode: TimeOfDay; readonly raining: boolean; readonly muted: boolean; readonly wind: number; readonly rainAmount: number; readonly night: number;
  cycleTime: () => TimeOfDay; toggleRain: () => boolean; toggleSound: () => boolean; startAudio: () => void;
  update: (dt: number) => void; dispose: () => void;
}
const TOD: Record<TimeOfDay, { sky: [number, number, number]; light: number; sun: number; star: number; fog: string | null; sunCol: string | null; label: string }> = {
  dia: { sky: [1, 1, 1], light: 1, sun: 1, star: 0, fog: null, sunCol: null, label: "☀️" },
  atardecer: { sky: [1, 0.7, 0.54], light: 0.8, sun: 0.8, star: 0, fog: "#c88c64", sunCol: "#ff9a55", label: "🌅" },
  noche: { sky: [0.1, 0.14, 0.28], light: 0.3, sun: 0.12, star: 1, fog: "#0e1526", sunCol: "#8fa4ff", label: "🌙" }
};
export const timeLabel = (m: TimeOfDay) => TOD[m].label;
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export function createAmbience(scene: Scene, built: BuiltWorld, camera: () => Camera): Ambience {
  const h = built.habitat, rnd = seeded(5);
  let mode: TimeOfDay = h.tod, rainOn = false, rain = 0, muted = false;
  const baseFog = Color3.FromHexString(h.fog.color), baseSun = built.sun.diffuse.clone(), baseHemi = built.hemi.intensity, baseSunI = built.sun.intensity;
  const cur = { sky: new Color3(...TOD[mode].sky), light: TOD[mode].light, sun: TOD[mode].sun, star: TOD[mode].star, fog: baseFog.clone(), sunCol: baseSun.clone() };
  const dayElevation = built.sky.sunElevation;
  let elevation = mode === "noche" ? -0.3 : mode === "atardecer" ? 0.05 : dayElevation, dusk = mode === "atardecer" ? 1 : 0, clock = 0, wind = 0.3;

  // estrellas y luna
  const starMat = new StandardMaterial("stars", scene); starMat.disableLighting = true; starMat.emissiveColor = Color3.White(); starMat.fogEnabled = false; starMat.alpha = 0;
  const stars = MeshBuilder.CreateSphere("star", { diameter: 1.2, segments: 2 }, scene);
  const starM = new Float32Array(700 * 16);
  for (let i = 0; i < 700; i++) { const a = rnd() * 6.283, e = 0.08 + rnd() * 1.3, r = 395; Matrix.Translation(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r).copyToArray(starM, i * 16); }
  stars.thinInstanceSetBuffer("matrix", starM, 16, true); stars.material = starMat; stars.isPickable = false; stars.isVisible = false;
  const moonTex = new DynamicTexture("moon", { width: 128, height: 128 }, scene, false);
  { const g = moonTex.getContext() as CanvasRenderingContext2D, gr = g.createRadialGradient(64, 64, 6, 64, 64, 62); gr.addColorStop(0, "rgba(255,255,240,1)"); gr.addColorStop(0.28, "rgba(255,255,235,.95)"); gr.addColorStop(0.33, "rgba(220,230,255,.35)"); gr.addColorStop(1, "rgba(200,210,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); moonTex.update(); moonTex.hasAlpha = true; }
  const moonMat = new StandardMaterial("moon-mat", scene); moonMat.diffuseTexture = moonTex; moonMat.useAlphaFromDiffuseTexture = true; moonMat.disableLighting = true; moonMat.emissiveColor = Color3.White(); moonMat.fogEnabled = false;
  const moon = MeshBuilder.CreatePlane("moon", { size: 50 }, scene); moon.material = moonMat; moon.billboardMode = Mesh.BILLBOARDMODE_ALL; moon.position.set(-140, 190, -220); moon.isPickable = false; moon.isVisible = false;

  // lluvia: gotas como líneas finas alrededor del jugador
  const DROPS = 500, drops: number[][] = [];
  for (let i = 0; i < DROPS; i++) drops.push([(rnd() - 0.5) * 44, rnd() * 18, (rnd() - 0.5) * 44]);
  const dropMesh = MeshBuilder.CreateBox("rain", { width: 0.02, height: 0.75, depth: 0.02 }, scene);
  const dropMat = new StandardMaterial("rain-mat", scene); dropMat.disableLighting = true; dropMat.emissiveColor = Color3.FromHexString("#d5deea"); dropMat.alpha = 0.45; dropMat.fogEnabled = false;
  dropMesh.material = dropMat; dropMesh.isPickable = false; dropMesh.alwaysSelectAsActiveMesh = true;
  const dropBuf = new Float32Array(DROPS * 16);
  dropMesh.thinInstanceSetBuffer("matrix", dropBuf, 16, false); dropMesh.isVisible = false;

  // pterosaurios dando vueltas en lo alto
  const ptMat = new StandardMaterial("ptero", scene); ptMat.diffuseColor = Color3.FromHexString("#8a7460"); ptMat.emissiveColor = Color3.FromHexString("#3a3026"); ptMat.backFaceCulling = false; ptMat.specularColor = Color3.Black();
  const wingData = new VertexData(); wingData.positions = [0, 0, 0.5, 2.4, 0, -0.05, 0, 0, -0.6, 2.4, 0, -0.05, 2.9, 0, -0.75, 0, 0, -0.6]; wingData.indices = [0, 1, 2, 3, 4, 5];
  const n = [0, 0, 0] as number[]; VertexData.ComputeNormals(wingData.positions, wingData.indices, n); wingData.normals = n;
  const fliers = [0, 1, 2, 3].map((i) => {
    const root = new Mesh(`ptero-${i}`, scene);
    const body = MeshBuilder.CreateCylinder(`ptero-body-${i}`, { height: 1.3, diameterTop: 0, diameterBottom: 0.28, tessellation: 6 }, scene); body.rotation.x = Math.PI / 2; body.parent = root; body.material = ptMat;
    const head = MeshBuilder.CreateCylinder(`ptero-head-${i}`, { height: 1, diameterTop: 0, diameterBottom: 0.14, tessellation: 5 }, scene); head.rotation.x = Math.PI / 2; head.position.z = 1.05; head.parent = root; head.material = ptMat;
    const L = new Mesh(`ptero-l-${i}`, scene), R = new Mesh(`ptero-r-${i}`, scene); wingData.applyToMesh(L); wingData.applyToMesh(R); R.scaling.x = -1;
    L.parent = root; R.parent = root; L.material = ptMat; R.material = ptMat;
    [root, body, head, L, R].forEach((m) => { m.isPickable = false; });
    root.scaling.setAll(1.4 + rnd() * 0.9);
    return { root, L, R, ang: rnd() * 6.28, rad: 30 + rnd() * 45, h: 18 + rnd() * 16, sp: (5 + rnd() * 3) * (i % 2 ? 1 : -1), ph: rnd() * 6, cx: (rnd() - 0.5) * 30, cz: -10 + (rnd() - 0.5) * 30 };
  });

  // humo del volcán
  const smoke: Mesh[] = [];
  const V = h.mountains.volcano;
  if (built.smokeTop && V) {
    const st = new DynamicTexture("smoke", { width: 64, height: 64 }, scene, false);
    const g = st.getContext() as CanvasRenderingContext2D, gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, "rgba(120,116,112,.9)"); gr.addColorStop(0.6, "rgba(110,106,104,.45)"); gr.addColorStop(1, "rgba(100,100,100,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); st.update(); st.hasAlpha = true;
    for (let i = 0; i < 16; i++) {
      const m = new StandardMaterial(`smoke-${i}`, scene); m.diffuseTexture = st; m.useAlphaFromDiffuseTexture = true; m.disableLighting = true; m.emissiveColor = new Color3(0.8, 0.8, 0.8); m.fogEnabled = false;
      const p = MeshBuilder.CreatePlane(`smoke-${i}`, { size: 1 }, scene); p.material = m; p.billboardMode = Mesh.BILLBOARDMODE_ALL; p.isPickable = false; p.metadata = { t: i / 16 }; smoke.push(p);
    }
  }

  // sonido (todo generado, sin archivos)
  let ctx: AudioContext | null = null, master: GainNode | null = null, rainGain: GainNode | null = null, nightGain: GainNode | null = null, rumble: number | null = null;
  const startAudio = () => {
    if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; }
    try {
      const C = new (window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!)(); ctx = C;
      master = C.createGain(); master.gain.value = muted ? 0 : 0.7; master.connect(C.destination);
      const nb = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), d = nb.getChannelData(0); let last = 0;
      for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 + w * 0.15; }
      const src = (f: number, type: BiquadFilterType, q = 0.7) => { const s = C.createBufferSource(); s.buffer = nb; s.loop = true; const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); s.start(); return fl; };
      const wind = src(420, "bandpass", 0.5), wg = C.createGain(); wg.gain.value = 0.18; wind.connect(wg); wg.connect(master);
      const lfo = C.createOscillator(), lg = C.createGain(); lfo.frequency.value = 0.12; lg.gain.value = 0.1; lfo.connect(lg); lg.connect(wg.gain); lfo.start();
      if (built.water.meshes.length) { const wat = src(900, "lowpass", 0.4), wag = C.createGain(); wag.gain.value = 0.12; wat.connect(wag); wag.connect(master); }
      const rs = src(3500, "highpass", 0.5); rainGain = C.createGain(); rainGain.gain.value = 0; rs.connect(rainGain); rainGain.connect(master);
      const cr = C.createOscillator(), cg = C.createGain(), cl = C.createOscillator(), clg = C.createGain(); cr.frequency.value = 4300; cl.type = "square"; cl.frequency.value = 13; clg.gain.value = 0.5; cg.gain.value = 0;
      cl.connect(clg); clg.connect(cg.gain); cr.connect(cg); nightGain = C.createGain(); nightGain.gain.value = 0; cg.connect(nightGain); nightGain.connect(master); cr.start(); cl.start();
      rumble = window.setInterval(() => { // bramidos suaves y lejanos de la manada
        if (muted || C.state !== "running" || !master) return; const o = C.createOscillator(), gg = C.createGain(), f = C.createBiquadFilter(), t0 = C.currentTime;
        o.type = "sawtooth"; o.frequency.setValueAtTime(70 + Math.random() * 40, t0); o.frequency.exponentialRampToValueAtTime(45 + Math.random() * 20, t0 + 1.6); f.type = "lowpass"; f.frequency.value = 260;
        gg.gain.setValueAtTime(0, t0); gg.gain.linearRampToValueAtTime(0.12, t0 + 0.3); gg.gain.linearRampToValueAtTime(0, t0 + 1.7); o.connect(f); f.connect(gg); gg.connect(master); o.start(); o.stop(t0 + 1.8);
      }, 9000 + Math.random() * 6000);
    } catch { ctx = null; }
  };

  const tmp = new Color3();
  function update(dt: number): void {
    const t = Math.min(0.1, dt), k = 1 - Math.exp(-t * 2.2), T = TOD[mode];
    rain += ((rainOn ? 1 : 0) - rain) * (1 - Math.exp(-t * 0.8));
    cur.sky.r += (T.sky[0] - cur.sky.r) * k; cur.sky.g += (T.sky[1] - cur.sky.g) * k; cur.sky.b += (T.sky[2] - cur.sky.b) * k;
    cur.light += (T.light * (1 - 0.3 * rain) - cur.light) * k; cur.sun += (T.sun * (1 - 0.6 * rain) - cur.sun) * k; cur.star += (T.star - cur.star) * k;
    Color3.LerpToRef(cur.fog, T.fog ? Color3.FromHexString(T.fog) : baseFog, k, cur.fog);
    Color3.LerpToRef(cur.sunCol, T.sunCol ? Color3.FromHexString(T.sunCol) : baseSun, k, cur.sunCol);
    // el sol baja de verdad al atardecer y se esconde de noche (el cielo físico cambia solo de color)
    const kSlow = 1 - Math.exp(-t * 0.9);
    elevation += ((mode === "noche" ? -0.3 : mode === "atardecer" ? 0.05 : dayElevation) - elevation) * kSlow;
    dusk += ((mode === "atardecer" ? 1 : 0) - dusk) * kSlow;
    built.sky.setState(elevation, dusk, cur.star, rain);
    // viento con ráfagas (más fuerte con lluvia): mueve plantas, nubes y partículas
    clock += t; wind = 0.3 + 0.2 * Math.sin(clock * 0.13) + 0.12 * Math.sin(clock * 0.41 + 1) + 0.6 * rain;
    built.sky.update(t, wind);
    built.hemi.intensity = baseHemi * cur.light; built.sun.intensity = baseSunI * cur.sun; built.sun.diffuse.copyFrom(cur.sunCol);
    tmp.copyFrom(cur.fog); if (rain > 0.02) Color3.LerpToRef(tmp, Color3.FromHexString("#8d949c"), rain * 0.5 * (mode === "noche" ? 0.2 : 1), tmp);
    scene.fogColor.copyFrom(tmp); scene.fogDensity = h.fog.density * ((scene.metadata as { fogScale?: number } | null)?.fogScale ?? 1) * (1 + 1.4 * rain); scene.clearColor = new Color4(tmp.r, tmp.g, tmp.b, 1);
    stars.isVisible = moon.isVisible = cur.star > 0.02; starMat.alpha = cur.star; moonMat.alpha = cur.star;
    // lluvia
    dropMesh.isVisible = rain > 0.03;
    if (dropMesh.isVisible) {
      dropMat.alpha = 0.45 * rain; const c = camera().globalPosition;
      for (let i = 0; i < DROPS; i++) { const d = drops[i]; d[1] -= 20 * t; if (d[1] < 0) d[1] += 18; Matrix.TranslationToRef(c.x + d[0], c.y - 1.6 + d[1], c.z + d[2], M); M.copyToArray(dropBuf, i * 16); }
      dropMesh.thinInstanceBufferUpdated("matrix");
    }
    // pterosaurios
    const now = performance.now();
    for (const f of fliers) {
      f.ang += f.sp * t / f.rad; const dir = f.sp > 0 ? 1 : -1;
      f.root.position.set(f.cx + Math.cos(f.ang) * f.rad, f.h + Math.sin(now / 1700 + f.ph) * 2.5, f.cz + Math.sin(f.ang) * f.rad);
      f.root.rotation.set(0, Math.atan2(-Math.sin(f.ang) * dir, Math.cos(f.ang) * dir), -dir * 0.25);
      const flap = Math.sin(now / 260 + f.ph) * 0.5 * (Math.sin(now / 3000 + f.ph) > -0.3 ? 1 : 0.1); f.L.rotation.z = flap; f.R.rotation.z = -flap;
      f.root.setEnabled(mode !== "noche" || rain < 0.5);
    }
    // humo
    if (V && built.smokeTop) for (const [i, p] of smoke.entries()) {
      const u = p.metadata as { t: number }; u.t = (u.t + t / 40) % 1; const s = u.t;
      p.position.set(built.smokeTop.x + s * 70 + Math.sin(i) * 6, built.smokeTop.y + s * 110 * V.smoke + 6, built.smokeTop.z + Math.cos(i * 1.7) * 6);
      p.scaling.setAll((18 + s * 70) * (0.6 + 0.4 * V.smoke)); (p.material as StandardMaterial).alpha = Math.min(1, s * 6) * (1 - s) * 0.75 * V.smoke;
    }
    if (ctx && master && rainGain && nightGain) { master.gain.value = muted ? 0 : 0.7; rainGain.gain.value = 0.1 * rain; nightGain.gain.value = 0.012 * cur.star * (1 - rain); }
  }
  const M = new Matrix();

  return {
    get mode() { return mode; }, get wind() { return wind; }, get rainAmount() { return rain; }, get night() { return cur.star; }, get raining() { return rainOn; }, get muted() { return muted; },
    cycleTime: () => { const order: TimeOfDay[] = ["dia", "atardecer", "noche"]; mode = order[(order.indexOf(mode) + 1) % 3]; return mode; },
    toggleRain: () => (rainOn = !rainOn),
    toggleSound: () => { muted = !muted; startAudio(); return !muted; },
    startAudio, update,
    dispose: () => { if (rumble !== null) window.clearInterval(rumble); try { void ctx?.close(); } catch { /* nada */ } ctx = null; }
  };
}
