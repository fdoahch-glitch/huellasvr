import { PointerEventTypes } from "@babylonjs/core";
import type { DinoAgent, GameContext } from "../context";
import { buildDinoList, realMode } from "../config";
import { createInfoCard } from "./card";
import { Dino, View, type DinoSys } from "./dino";
import { createFx } from "./fx";
import { createHerd, herdWater } from "./herd";

export { createPanel, stonePlate } from "./panel";
export type { Panel, PanelOpts } from "./panel";
export { setupShowcase } from "./showcase";
export type { ShowcaseHandle, ShowcaseOpts } from "./showcase";

const systems = new WeakMap<GameContext, Dino[]>();

function dinoHome(d: { x: number; z: number }): { x: number; z: number } {
  return { x: d.x, z: d.z };
}

/** Dirección del sol (hacia donde caen las sombras) y cuánto se desplaza la sombra fantasma. */
function sunShadow(pos: string): { x: number; z: number; k: number } {
  const a = pos.trim().split(/\s+/).map(Number);
  const l = Math.hypot(a[0] || 0, a[2] || 0) || 1;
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
    if (!ctx.world.herd || dinos.length < 3) return;
    cool -= dt;
    const px = ctx.rig.position.x, pz = ctx.rig.position.z;
    let n = 0;
    for (const d of dinos) if (d.ready && Math.hypot(d.x - px, d.z - pz) < 7 + d.length * 0.5) n++;
    crowdT = n >= 3 ? crowdT + dt : Math.max(0, crowdT - dt * 2);
    if (crowdT > 14 && cool <= 0) {
      crowdT = 0;
      cool = 70;
      for (const d of dinos) if (d.ready && Math.hypot(d.x - px, d.z - pz) < 45) d.stampede(px, pz);
    }
  });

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
  }
}
