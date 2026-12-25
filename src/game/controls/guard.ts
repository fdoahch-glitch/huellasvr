import { Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { WORLD_RADIUS } from "./state";
import { hyp } from "../world/hyp";

export interface Guard {
  /** Devuelve la posición permitida más cercana al destino (se desliza por los bordes). */
  resolve(nx: number, nz: number, lx: number, lz: number): [number, number];
}

const guards = new WeakMap<GameContext, Guard>();

export function getGuard(ctx: GameContext): Guard {
  let g = guards.get(ctx);
  if (g) return g;
  const T = !!ctx.world.terrain;
  const lim = (): number => (T ? ctx.world.walk || WORLD_RADIUS : WORLD_RADIUS);
  const ok = (x: number, z: number, lx?: number, lz?: number): boolean => {
    if (T) { if (!ctx.terrain.walkOK(x, z)) return false; }
    else if (hyp(x, z) > WORLD_RADIUS) return false;
    if (T && lx !== undefined && lz !== undefined) {
      const st = hyp(x - lx, z - lz);
      if (st > 0.0005 && Math.abs(ctx.terrain.groundY(x, z) - ctx.terrain.groundY(lx, lz)) / st > 1.1) return false;   // muy empinado = pared
    }
    return true;
  };
  g = {
    resolve(nx, nz, lx, lz) {
      const R = lim(), r = hyp(nx, nz);
      if (r > R) { nx *= R / r; nz *= R / r; }
      if (!ok(nx, nz, lx, lz)) {
        if (ok(nx, lz, lx, lz)) nz = lz;
        else if (ok(lx, nz, lx, lz)) nx = lx;
        else { nx = lx; nz = lz; }
      }
      for (const d of ctx.dinos) {
        const rr = d.radius, dx = nx - d.x, dz = nz - d.z, dist = hyp(dx, dz);
        if (dist < rr && dist > 0.0001) {
          const px = d.x + (dx / dist) * rr, pz = d.z + (dz / dist) * rr;
          if (ok(px, pz, lx, lz)) { nx = px; nz = pz; } else { nx = lx; nz = lz; }
        }
      }
      return [nx, nz];
    }
  };
  guards.set(ctx, g);
  return g;
}

/** walkguard: valida el movimiento del rig frente a límites, pendientes y dinosaurios, y lo pega al suelo. */
export async function setupGuard(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const guard = getGuard(ctx);
  const p = ctx.rig.position;
  const last = new Vector3().copyFrom(p);
  const T = !!ctx.world.terrain;
  ctx.onFrame((dt) => {
    const dx = p.x - last.x, dz = p.z - last.z, step = hyp(dx, dz);
    if (step > 0.00001 && step <= 4) {   // más de 4 m de golpe = teletransporte ya validado
      const q = guard.resolve(p.x, p.z, last.x, last.z);
      p.x = q[0]; p.z = q[1];
    }
    if (T && ctx.terrain.ready) p.y += (ctx.terrain.groundY(p.x, p.z) - p.y) * Math.min(1, dt * 12);
    else if (!T) p.y = 0;
    last.copyFrom(p);
  });
}
