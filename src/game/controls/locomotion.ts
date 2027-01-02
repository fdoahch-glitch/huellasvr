import { Color3, Constants, Mesh, MeshBuilder, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { getGuard } from "./guard";
import { reportMove } from "./gait";
import { eyePos, forward3, getState, groundHit, hideWelcome, pickDino } from "./state";
import { hyp } from "../world/hyp";

const TAP_PX = 12;
const WALK_SPEED = 2.5;   // m/s: paso de caminata tranquila; se acelera y frena suavemente

/** Material plano sin luz ni niebla, siempre por encima del suelo (depthTest apagado como en el original). */
export function flatMaterial(ctx: GameContext, name: string, color: string, alpha: number): StandardMaterial {
  const m = new StandardMaterial(name, ctx.scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.FromHexString(color);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.alpha = alpha;
  m.backFaceCulling = false;
  m.fogEnabled = false;
  m.depthFunction = Constants.ALWAYS;
  return m;
}

function ringMesh(ctx: GameContext, name: string, r0: number, r1: number, seg: number): Mesh {
  const outer: Vector3[] = [], inner: Vector3[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    outer.push(new Vector3(Math.cos(a) * r1, 0, Math.sin(a) * r1));
    inner.push(new Vector3(Math.cos(a) * r0, 0, Math.sin(a) * r0));
  }
  return MeshBuilder.CreateRibbon(name, { pathArray: [inner, outer], sideOrientation: Mesh.DOUBLESIDE }, ctx.scene);
}

/** locomotion: tocar/clic en el suelo = caminar hasta allí; marcador de destino; rellena ctx.nav. */
export async function setupLocomotion(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const hub = !!ctx.world.hub;
  const guard = getGuard(ctx);

  const marker = ringMesh(ctx, "marker", 0.2, 0.24, 28);
  marker.material = flatMaterial(ctx, "markerMat", "#f1e6cf", 0.4);
  marker.isPickable = false;
  marker.isVisible = false;

  let target: { x: number; z: number } | null = null;
  let walking = false;
  let speed = 0;   // velocidad actual: sube hasta WALK_SPEED y baja al llegar
  const nav = ctx.nav;
  nav.enabled = true;
  Object.defineProperty(nav, "walking", { configurable: true, get: () => walking });
  nav.walkTo = (x, z) => {
    if (hub || !nav.enabled) return;
    if (ctx.world.terrain ? !ctx.terrain.walkOK(x, z) : false) return;
    target = { x, z };
    walking = true;
    hideWelcome(ctx);
  };

  const o = new Vector3(), d = new Vector3();
  const canvas = ctx.canvas;

  /** Rayo del puntero (en píxeles CSS del canvas) hacia el mundo. */
  const rayAt = (clientX: number, clientY: number): Vector3 => {
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * ctx.engine.getRenderWidth();
    const y = ((clientY - r.top) / r.height) * ctx.engine.getRenderHeight();
    const ray = ctx.scene.createPickingRay(x, y, null, ctx.camera);
    o.copyFrom(ray.origin);
    return d.copyFrom(ray.direction).normalize();
  };

  let dn: { x: number; y: number; id: number } | null = null;
  const onDown = (e: PointerEvent): void => { dn = { x: e.clientX, y: e.clientY, id: e.pointerId }; };
  const onUp = (e: PointerEvent): void => {
    const s = dn; dn = null;
    if (!s || s.id !== e.pointerId || hub || st.stereo || !nav.enabled) return;
    if (hyp(e.clientX - s.x, e.clientY - s.y) > TAP_PX) return;
    rayAt(e.clientX, e.clientY);
    if (pickDino(ctx, o, d)) return;   // tocar un dinosaurio abre su ficha, no camina
    const g = groundHit(ctx, o, d, 0.3, true);
    if (g) nav.walkTo(g.x, g.z);
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);

  // ratón: el marcador sigue al puntero; en pantalla táctil, al centro de la vista
  let hover: { x: number; y: number } | null = null;
  const onMove = (e: PointerEvent): void => { hover = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : null; };
  canvas.addEventListener("pointermove", onMove);
  const onLeave = (): void => { hover = null; };
  canvas.addEventListener("pointerleave", onLeave);

  ctx.onFrame((dt) => {
    if (hub) { marker.isVisible = false; return; }

    if (target) {
      const p = ctx.rig.position;
      const dx = target.x - p.x, dz = target.z - p.z, dist = hyp(dx, dz);
      speed += (WALK_SPEED - speed) * Math.min(1, dt * 2.5);
      if (dist < 0.05) { target = null; walking = false; }
      else {
        // frena suavemente al acercarse al destino
        const v = Math.min(speed, Math.max(0.3, dist * 2));
        const step = Math.min(dist, v * dt);
        const q = guard.resolve(p.x + (dx / dist) * step, p.z + (dz / dist) * step, p.x, p.z);
        const moved = hyp(q[0] - p.x, q[1] - p.z);
        p.x = q[0]; p.z = q[1];
        reportMove(ctx, moved);
        if (moved < step * 0.15) { target = null; walking = false; speed = 0; }   // bloqueado
      }
    } else {
      speed += (0 - speed) * Math.min(1, dt * 4);
    }

    let g = null;
    if (st.stereo) g = st.gazeGround;
    else {
      if (hover) rayAt(hover.x, hover.y);
      else { eyePos(ctx, o); forward3(ctx, d); }
      g = groundHit(ctx, o, d, 0.3);
    }
    // El aro del suelo solo aparece cuando la mirada ya se detuvo ahí, con el ratón, o para mostrar a dónde se camina.
    if (st.stereo ? st.gazeProg < 0.25 : !hover) g = null;
    if (!g && target) g = { x: target.x, y: ctx.world.terrain ? ctx.terrain.groundY(target.x, target.z) : 0, z: target.z, t: 0 };
    if (g && (st.stereo || !ctx.world.terrain || ctx.terrain.terrainOK(g.x, g.z))) {
      marker.position.set(g.x, g.y + 0.05, g.z);
      marker.isVisible = true;
    } else marker.isVisible = false;
  });

  ctx.onDispose(() => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerleave", onLeave);
    marker.material?.dispose();
    marker.dispose();
    nav.walkTo = () => undefined;
  });
}
