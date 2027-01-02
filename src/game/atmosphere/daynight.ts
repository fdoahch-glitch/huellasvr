import { Color3, Material, Mesh, MeshBuilder, StandardMaterial, TransformNode, VertexBuffer, VertexData } from "@babylonjs/core";
import type { GameContext, TimeOfDay } from "../context";
import { atmosState, canvasTexture, makeCanvas, mulberry32, unlitMaterial } from "./state";
import { gradoObjetivo, SAT_BASE, SIN_GRADO, type Gradacion } from "./paletas";
import { actualizarTinteDinos } from "../dinos/skin";

interface TodDef {
  dome: [number, number, number];
  hemi: number;
  hc: string | null;
  sun: number;
  sc: string | null;
  fog: string | null;
  star: number;
  name: string;
}

export const TOD: Record<TimeOfDay, TodDef> = {
  dia: { dome: [1, 1, 1], hemi: 1, hc: null, sun: 1, sc: null, fog: null, star: 0, name: "☀️" },
  amanecer: { dome: [1, 0.8, 0.78], hemi: 0.78, hc: "#f6c1cf", sun: 0.72, sc: "#ffb08a", fog: "#cf9f9f", star: 0, name: "🌄" },
  atardecer: { dome: [1, 0.7, 0.54], hemi: 0.8, hc: "#ffc79a", sun: 0.8, sc: "#ff9a55", fog: "#c88c64", star: 0, name: "🌅" },
  noche: { dome: [0.035, 0.055, 0.14], hemi: 0.3, hc: "#7a90d4", sun: 0.12, sc: "#8fa4ff", fog: "#0e1526", star: 1, name: "🌙" }
};

const TODS: TimeOfDay[] = ["dia", "atardecer", "noche", "amanecer"];

interface SkyApi {
  dome: Mesh;
  setTint(rgb: [number, number, number]): void;
  setStars(v: number): void;
}

const emit = (ctx: GameContext): void => {
  ctx.events.dispatchEvent(new CustomEvent("tod", { detail: ctx.env }));
};

export function setTimeOfDay(ctx: GameContext, mode: TimeOfDay): void {
  if (!TOD[mode] || ctx.env.mode === mode) return;
  ctx.env.mode = mode;
  emit(ctx);
}

export function cycleTimeOfDay(ctx: GameContext): TimeOfDay {
  setTimeOfDay(ctx, TODS[(TODS.indexOf(ctx.env.mode) + 1) % TODS.length]);
  return ctx.env.mode;
}

export function toggleRain(ctx: GameContext): boolean {
  ctx.env.rainOn = !ctx.env.rainOn;
  emit(ctx);
  return ctx.env.rainOn;
}

export function toggleMute(ctx: GameContext): boolean {
  ctx.env.mute = !ctx.env.mute;
  emit(ctx);
  return ctx.env.mute;
}

const lerpC = (a: Color3, b: Color3, k: number): void => {
  a.r += (b.r - a.r) * k;
  a.g += (b.g - a.g) * k;
  a.b += (b.b - a.b) * k;
};

export async function setupDayNight(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const { scene, world } = ctx;
  const S = atmosState(ctx);
  const hex = (c: string): Color3 => Color3.FromHexString(c);

  if (world.tod && TOD[world.tod as TimeOfDay]) {
    ctx.env.mode = world.tod as TimeOfDay;
    emit(ctx);
  }
  const base = { fog: hex(world.fog.color), hc: hex(world.hemi.color), sc: hex(world.sun.color), dens: world.fog.density };
  const st = { hemi: 1, sun: 1, fog: base.fog.clone(), hc: base.hc.clone(), sc: base.sc.clone() };
  scene.fogColor = st.fog.clone();
  scene.fogDensity = base.dens;
  S.exposure = scene.imageProcessingConfiguration.exposure;
  const hemiI = ctx.lights.hemi.intensity, sunI = ctx.lights.sun.intensity;

  const disposables: { dispose(): void }[] = [];
  const root = new TransformNode("atmosRoot", scene);
  disposables.push(root);

  // estrellas
  const rnd = mulberry32(5), sp: number[] = [], R0 = world.sky3d ? 326 : 268;
  for (let i = 0; i < 900; i++) {
    const a = rnd() * 6.283, e = 0.08 + rnd() * 1.3;
    sp.push(Math.cos(a) * Math.cos(e) * R0, Math.sin(e) * R0, Math.sin(a) * Math.cos(e) * R0);
  }
  const stars = new Mesh("stars", scene);
  const vd = new VertexData();
  vd.positions = sp;
  vd.applyToMesh(stars);
  stars.isPickable = false;
  stars.alwaysSelectAsActiveMesh = true;
  stars.setEnabled(false);
  const starMat = unlitMaterial(ctx, "starsMat", null);
  starMat.pointsCloud = true;
  starMat.pointSize = 2.4;
  starMat.disableDepthWrite = true;
  starMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
  starMat.alpha = 0;
  stars.material = starMat;
  stars.parent = root;
  disposables.push(stars, starMat);

  // luna
  const { c: mc, g } = makeCanvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, "rgba(255,255,240,1)");
  gr.addColorStop(0.25, "rgba(255,255,235,.95)");
  gr.addColorStop(0.3, "rgba(220,230,255,.35)");
  gr.addColorStop(1, "rgba(200,210,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const moonTex = canvasTexture(scene, "moonTex", mc);
  const moon = MeshBuilder.CreatePlane("moon", { size: 40 }, scene);
  const moonMat = unlitMaterial(ctx, "moonMat", moonTex);
  moonMat.disableDepthWrite = true;
  moonMat.alpha = 0;
  moon.material = moonMat;
  moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
  moon.position.set(-110, 150, -170).scaleInPlace(world.sky3d ? 1.27 : 1);
  moon.isPickable = false;
  moon.setEnabled(false);
  moon.parent = root;
  disposables.push(moon, moonMat, moonTex);

  // lluvia
  const N = 520, rp = new Float32Array(N * 6), rb: number[][] = [];
  for (let i = 0; i < N; i++) rb.push([(Math.random() - 0.5) * 44, Math.random() * 18, (Math.random() - 0.5) * 44]);
  const rain = new Mesh("rain", scene);
  const rvd = new VertexData();
  rvd.positions = rp;
  rvd.indices = Array.from({ length: N * 2 }, (_, i) => i);
  rvd.applyToMesh(rain, true);
  rain.alwaysSelectAsActiveMesh = true;
  rain.isPickable = false;
  rain.setEnabled(false);
  const rainMat = new StandardMaterial("rainMat", scene);
  rainMat.disableLighting = true;
  rainMat.emissiveColor = hex("#d5deea");
  rainMat.diffuseColor = Color3.Black();
  rainMat.specularColor = Color3.Black();
  rainMat.fillMode = Material.LineListDrawMode;
  rainMat.fogEnabled = false;
  rainMat.disableDepthWrite = true;
  rainMat.alpha = 0.45;
  rainMat.imageProcessingConfiguration = S.noTone;
  rain.material = rainMat;
  disposables.push(rain, rainMat);

  const tmp = new Color3();
  // gradación de color por mundo y hora: se mueve suavemente dentro del mismo shader de imagen (sin costo de GPU)
  const gradoActual: Gradacion = JSON.parse(JSON.stringify(SIN_GRADO)), gradoMeta: Gradacion = JSON.parse(JSON.stringify(SIN_GRADO));
  let primerGrado = true;
  const conGrado = new URLSearchParams(location.search).get("grado") !== "0";
  const lerpN = (a: number, b: number, k: number): number => a + (b - a) * k;
  const lerpH = (a: number, b: number, k: number): number => ((a + (((b - a + 540) % 360) - 180) * k) % 360 + 360) % 360;
  const aplicarGrado = (k: number): void => {
    const cc = scene.imageProcessingConfiguration.colorCurves;
    if (!cc) return;
    gradoObjetivo(ctx.worldKey, ctx.env.mode, ctx.env.rain, gradoMeta);
    const kk = primerGrado ? 1 : k;
    primerGrado = false;
    const dif = Math.abs(gradoActual.luces.d - gradoMeta.luces.d) + Math.abs(gradoActual.sombras.d - gradoMeta.sombras.d) + Math.abs(gradoActual.global.d - gradoMeta.global.d)
      + Math.abs(gradoActual.sat - gradoMeta.sat) + Math.abs(gradoActual.exp - gradoMeta.exp) * 100
      + Math.abs(((gradoActual.luces.h - gradoMeta.luces.h + 540) % 360) - 180) * 0.05 + Math.abs(((gradoActual.sombras.h - gradoMeta.sombras.h + 540) % 360) - 180) * 0.05;
    if (dif < 0.02 && kk < 1) return; // ya llegó: no se toca ningún valor
    for (const f of ["luces", "sombras", "global"] as const) {
      gradoActual[f].h = lerpH(gradoActual[f].h, gradoMeta[f].h, kk);
      gradoActual[f].d = lerpN(gradoActual[f].d, gradoMeta[f].d, kk);
    }
    gradoActual.sat = lerpN(gradoActual.sat, gradoMeta.sat, kk);
    gradoActual.exp = lerpN(gradoActual.exp, gradoMeta.exp, kk);
    cc.highlightsHue = gradoActual.luces.h; cc.highlightsDensity = gradoActual.luces.d;
    cc.shadowsHue = gradoActual.sombras.h; cc.shadowsDensity = gradoActual.sombras.d;
    cc.globalHue = gradoActual.global.h; cc.globalDensity = gradoActual.global.d;
    cc.globalSaturation = SAT_BASE + gradoActual.sat;
    cc.globalExposure = gradoActual.exp * 100;
  };
  const rainFog = hex("#5d646b");
  const sky = (): SkyApi | undefined => (ctx as GameContext & { sky?: SkyApi }).sky;

  ctx.onFrame((dt) => {
    const k = 1 - Math.exp(-dt * 2.2), T = TOD[ctx.env.mode], b = base;
    ctx.env.rain += ((ctx.env.rainOn ? 1 : 0) - ctx.env.rain) * (1 - Math.exp(-dt * 0.8));
    const R = ctx.env.rain;

    tmp.set(T.dome[0], T.dome[1], T.dome[2]);
    lerpC(S.dome, tmp, k);
    const sk = sky();
    if (sk) {
      const gray = 1 - 0.62 * R, tk = world.skyTint ?? [1, 1, 1];
      sk.setTint([S.dome.r * gray * tk[0], S.dome.g * gray * tk[1], S.dome.b * (1 - 0.3 * R) * tk[2]]);
    }
    for (const c of S.clouds) {
      const m = c.mesh.material as StandardMaterial;
      const dark = 1 - (c === S.clouds[0] ? 0.5 : 0.55) * R;
      m.emissiveColor.set(S.dome.r * dark, S.dome.g * dark, S.dome.b * dark);
      m.alpha = c === S.clouds[0] ? 0.5 + 0.45 * R : Math.min(1, c.base * (1 + 0.6 * R));
    }

    st.hemi += (T.hemi * (1 - 0.42 * R) - st.hemi) * k;
    st.sun += (T.sun * (1 - 0.8 * R) - st.sun) * k;
    S.star += (T.star - S.star) * k;
    // nublado: toda la escena se oscurece
    scene.imageProcessingConfiguration.exposure = S.exposure * (1 - 0.34 * R);
    lerpC(st.hc, T.hc ? tmp.copyFrom(hex(T.hc)) : b.hc, k);
    lerpC(st.sc, T.sc ? tmp.copyFrom(hex(T.sc)) : b.sc, k);
    ctx.lights.hemi.intensity = hemiI * st.hemi;
    ctx.lights.hemi.diffuse.copyFrom(st.hc);
    ctx.lights.sun.intensity = sunI * st.sun;
    ctx.lights.sun.diffuse.copyFrom(st.sc);
    if (conGrado) aplicarGrado(k);
    actualizarTinteDinos(ctx, st.sc, st.hc);

    lerpC(st.fog, T.fog ? tmp.copyFrom(hex(T.fog)) : b.fog, k);
    scene.fogColor.copyFrom(st.fog);
    if (R > 0.02) {
      const f = R * 0.7 * (ctx.env.mode === "noche" ? 0.2 : 1);
      lerpC(scene.fogColor, rainFog, f);
    }
    scene.fogDensity = b.dens * (1 + 1.4 * R);   // la niebla está apagada (fogMode NONE); solo se usa el color

    const showStars = S.star > 0.02;
    sk?.setStars(S.star);
    stars.setEnabled(showStars && R < 0.97);
    moon.setEnabled(showStars);
    starMat.alpha = S.star * (1 - R); // las nubes tapan estrellas y luna
    moonMat.alpha = S.star * (1 - 0.9 * R);

    const raining = R > 0.03;
    rain.setEnabled(raining);
    if (raining) {
      rainMat.alpha = 0.45 * R;
      const v = ctx.camera.globalPosition;
      rain.position.set(v.x, v.y - 1.6, v.z);
      const a = rp;
      for (let i = 0; i < N; i++) {
        const d = rb[i];
        d[1] -= 20 * dt;
        if (d[1] < 0) d[1] += 18;
        a[i * 6] = d[0]; a[i * 6 + 1] = d[1]; a[i * 6 + 2] = d[2];
        a[i * 6 + 3] = d[0] + 0.05; a[i * 6 + 4] = d[1] + 0.75; a[i * 6 + 5] = d[2];
      }
      rain.updateVerticesData(VertexBuffer.PositionKind, a);
    }
  });

  ctx.onDispose(() => {
    scene.imageProcessingConfiguration.exposure = S.exposure;
    for (const d of disposables) d.dispose();
  });
}
