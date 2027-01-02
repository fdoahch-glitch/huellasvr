import { PointerEventTypes, Vector3 } from "@babylonjs/core";
import type { DinoAgent, GameContext } from "../context";
import { buildDinoList, realMode } from "../config";
import { createInfoCard } from "./card";
import { crearSilueta } from "./silueta";
import { Dino, View, type DinoSys } from "./dino";
import { createFx, type Fx } from "./fx";
import { createHerd, herdWater } from "./herd";
import { getGuard } from "../controls/guard";
import { forwardFlat } from "../controls/state";
import { callar } from "../atmosphere/voz";
import { atmosState } from "../atmosphere/state";
import { hyp } from "../world/hyp";

export { createPanel, stonePlate } from "./panel";
export type { Panel, PanelOpts } from "./panel";
export { setupShowcase } from "./showcase";
export type { ShowcaseHandle, ShowcaseOpts } from "./showcase";

const systems = new WeakMap<GameContext, Dino[]>();
const fxs = new WeakMap<GameContext, Fx>();
const siluetas = new WeakMap<GameContext, { warm(on: boolean): void }>();

function dinoHome(d: { x: number; z: number }): { x: number; z: number } {
  return { x: d.x, z: d.z };
}

/** Dirección del sol (hacia donde caen las sombras) y cuánto se desplaza la sombra fantasma. */
function sunShadow(pos: string): { x: number; z: number; k: number } {
  const a = pos.trim().split(/\s+/).map(Number);
  const l = hyp(a[0] || 0, a[2] || 0) || 1;
  return { x: -(a[0] || 0) / l, z: -(a[2] || 0) / l, k: Math.min(1.2, l / Math.max(6, a[1] || 0)) };
}

let gpuHooked = false;

/** Libera la GPU al ocultar/cerrar la página (los móviles la conservan y la memoria se acumula). */
function hookGpuRelease(ctx: GameContext): void {
  if (gpuHooked) return;
  gpuHooked = true;
  let released = false;
  const hide = (): void => {
    if (released) return;
    released = true;
    try {
      const gl = (ctx.engine as unknown as { _gl?: WebGL2RenderingContext })._gl;
      ctx.engine.dispose();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { /* ya liberado */ }
  };
  const show = (e: PageTransitionEvent): void => { if (e.persisted && released) location.reload(); };
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  ctx.onDispose(() => {
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    gpuHooked = false;
  });
}

export async function setupDinos(ctx: GameContext): Promise<void> {
  const list = buildDinoList(ctx.world, ctx.quality, realMode());
  const total = list.length;
  const dinos: Dino[] = [];
  systems.set(ctx, dinos);
  const events = ctx.events;

  const params = new URLSearchParams(location.search);
  let loaded = 0;
  const fx = createFx(ctx);
  const silueta = crearSilueta(ctx, dinos);
  if (silueta) siluetas.set(ctx, silueta);
  fxs.set(ctx, fx);
  const view = new View(ctx);
  let card!: ReturnType<typeof createInfoCard>;
  const sys: DinoSys = {
    ctx,
    fx,
    view,
    herd: createHerd(ctx, total || 5),
    water: herdWater(ctx),
    get card() { return card; },
    sun: sunShadow(ctx.world.sun.pos),
    lod: params.get("lod") !== "0",
    visitas: 0,
    loaded() {
      loaded++;
      events.dispatchEvent(new CustomEvent("dino-loaded", { detail: { loaded, total } }));
    }
  };
  card = createInfoCard(ctx, (d) => (d as Dino).onCardClosed());
  ctx.card = card;

  // Estampida breve: si el jugador pasa mucho rato rodeado de la manada, esta sale corriendo y le deja el paso libre.
  let crowdT = 0, cool = 20;
  ctx.onFrame((dt) => {
    view.update();
    for (const d of dinos) d.update(dt);
    separate(dinos, dt);
    keepCameraOut(ctx, dinos, dt);
    if (!ctx.world.herd || dinos.length < 3) return;
    cool -= dt;
    const px = ctx.rig.position.x, pz = ctx.rig.position.z;
    let n = 0;
    for (const d of dinos) if (d.ready && hyp(d.x - px, d.z - pz) < 7 + d.length * 0.5) n++;
    crowdT = n >= 3 ? crowdT + dt : Math.max(0, crowdT - dt * 2);
    if (crowdT > 14 && cool <= 0) {
      crowdT = 0;
      cool = 70;
      for (const d of dinos) if (d.ready && hyp(d.x - px, d.z - pz) < 45) d.stampede(px, pz);
    }
  });

  // Encuentro: al entrar al mundo, el adulto más grande cruza caminando por delante. Sus pasos se oyen por un lado antes de que entre en la vista.
  const alEmpezar = (): void => {
    events.removeEventListener("check-sensors", alEmpezar);
    if (!ctx.world.herd || params.get("encuentro") === "0") return;
    const d = dinos.filter((q) => q.ready).sort((a, b) => b.length - a.length)[0];
    if (!d) return;
    const f = forwardFlat(ctx, new Vector3()), p = ctx.rig.position, D = Math.max(5, d.length * 0.8 + 2.2);
    for (const s of [1, -1]) {
      const en = (k: number, lado: number): [number, number] => [p.x + f.x * k - f.z * lado * s, p.z + f.z * k + f.x * lado * s];
      const a = en(D * 0.95, D * 1.5), b = en(D, 0), c = en(D * 1.25, -D * 1.15);
      if (![a, b, c].every(([x, z]) => ctx.terrain.walkOK(x, z) && ctx.terrain.terrainOK(x, z))) continue;
      d.encuentro(a[0], a[1], c[0], c[1]);
      return;
    }
  };
  events.addEventListener("check-sensors", alEmpezar);

  // un toque sobre un dinosaurio abre su ficha
  const obs = ctx.scene.onPointerObservable.add((pi) => {
    if (pi.type !== PointerEventTypes.POINTERTAP) return;
    const sc = ctx.scene;
    if (card.visible && card.mesh) {
      const onCard = sc.pick(sc.pointerX, sc.pointerY, (m) => m === card.mesh, false, sc.activeCamera);
      if (onCard?.hit) return;
    }
    const p = sc.pick(sc.pointerX, sc.pointerY, (m) => !!m.metadata?.dinoHit, false, sc.activeCamera);
    if (p?.hit && p.distance < 80 && p.pickedMesh?.metadata?.dino) {
      events.dispatchEvent(new CustomEvent("dino-tap", { detail: p.pickedMesh.metadata.dino as DinoAgent }));
    }
  });
  const onTap = (e: Event): void => {
    const d = (e as CustomEvent<DinoAgent>).detail as Dino | undefined;
    d?.inspect();
  };
  events.addEventListener("dino-tap", onTap);

  hookGpuRelease(ctx);
  ctx.onDispose(() => {
    ctx.scene.onPointerObservable.remove(obs);
    events.removeEventListener("dino-tap", onTap);
    events.removeEventListener("check-sensors", alEmpezar);
    callar();
    card.dispose();
    for (const d of dinos.splice(0)) d.dispose();
    ctx.dinos.length = 0;
    ctx.card = undefined;
    systems.delete(ctx);
  });

  if (total === 0) return;
  await new Promise<void>((res) => ctx.terrain.whenReady(res));

  const placed: { x: number; z: number; r?: number }[] = [];
  const loads = list.map(async (def) => {
    let p = dinoHome(def);
    if (ctx.world.terrain) {
      p = ctx.terrain.flatNear(p.x, p.z, def.roam + def.length * 0.5, placed);
      placed.push({ x: p.x, z: p.z, r: def.length * 0.4 });
    }
    const d = new Dino(sys, def, p.x, p.z);
    dinos.push(d);
    await d.load();
    if (d.ready) ctx.dinos.push(d);
  });
  await Promise.all(loads);
}

/**
 * Precalentamiento durante la pantalla de carga: compila TODOS los shaders y sube a la GPU todas las texturas y mallas
 * dibujando cuadros con cada malla forzada como visible (sin recorte por cámara ni por LOD), para que en juego no haya
 * compilaciones ni subidas que provoquen tirones. El bucle de dibujo normal aún no corre en este momento.
 */
export async function warmUp(ctx: GameContext): Promise<void> {
  const dinos = systems.get(ctx) ?? [];
  const sc = ctx.scene;
  atmosState(ctx).prepararMateriales?.();   // los shaders se compilan ya con el estado final de los materiales
  const fx = fxs.get(ctx);
  fx?.warm(true);
  const sil = siluetas.get(ctx);
  sil?.warm(true);
  for (const d of dinos) d.warmShow(true);
  const forzadas = sc.meshes.filter((m) => !m.alwaysSelectAsActiveMesh);
  for (const m of forzadas) m.alwaysSelectAsActiveMesh = true;
  try {
    await sc.whenReadyAsync();
    for (let i = 0; i < 3; i++) {
      sc.render();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    // espera a que la GPU termine lo subido (evita que el primer cuadro de juego pague esa cuenta)
    try { (ctx.engine._gl as WebGL2RenderingContext).finish(); } catch { /* sin acceso directo */ }
  } finally {
    for (const m of forzadas) m.alwaysSelectAsActiveMesh = false;
    for (const d of dinos) d.warmShow(false);
    fx?.warm(false);
    sil?.warm(false);
  }
}

/**
 * Separación entre dinosaurios de la manada: si dos cuerpos se solapan, se empujan en sentidos opuestos
 * (el más liviano cede más). Barato: pares con rechazo por distancia y empuje acotado por cuadro.
 */
function separate(dinos: Dino[], dt: number): void {
  const n = dinos.length;
  for (let i = 0; i < n; i++) {
    const a = dinos[i];
    if (!a.roams) continue;
    for (let j = i + 1; j < n; j++) {
      const b = dinos[j];
      if (!b.roams) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const min = (a.radius + b.radius) * 0.8;
      if (Math.abs(dx) > min || Math.abs(dz) > min) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : Math.cos(i * 2.4), nz = d > 1e-4 ? dz / d : Math.sin(i * 2.4);
      // empuje proporcional al solape, con tope por cuadro para que no haya saltos
      const push = Math.min((min - d) * Math.min(1, dt * 3), 1.5 * Math.min(dt, 0.05) * 6);
      const ma = a.radius * a.radius, mb = b.radius * b.radius, wa = mb / (ma + mb), wb = ma / (ma + mb);
      a.nudge(-nx * push * wa, -nz * push * wa);
      b.nudge(nx * push * wb, nz * push * wb);
    }
  }
}

/** Distancia mínima (m) entre el ojo del jugador y el cuerpo de un dinosaurio: se acercan a olfatear, pero la cámara nunca entra. */
const CAMARA_HOLGURA = 0.75;

/**
 * Saca la cámara de cualquier cuerpo que la alcance (el dinosaurio avanza, gira el cuello o el jugador camina hacia él).
 * Vale para todos los mundos y especies. Suave si el solape es leve; inmediato si es profundo.
 */
function keepCameraOut(ctx: GameContext, dinos: Dino[], dt: number): void {
  if (ctx.world.hub) return;
  const p = ctx.rig.position, ey = p.y + ctx.camera.position.y;
  for (const d of dinos) {
    const push = d.pushOut(p.x, ey, p.z, CAMARA_HOLGURA);
    if (!push) continue;
    const len = hyp(push[0], push[1]);
    const k = len > 0.35 ? 1 : Math.min(1, dt * 14);
    const q = getGuard(ctx).resolve(p.x + push[0] * k, p.z + push[1] * k, p.x, p.z);
    p.x = q[0];
    p.z = q[1];
  }
}
