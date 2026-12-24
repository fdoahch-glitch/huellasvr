import { Color3, Matrix, Mesh, MeshBuilder, SolidParticleSystem, TransformNode, type InstancedMesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { canvasTexture, makeCanvas, mulberry32, unlitMaterial } from "./state";

/** Polvo/semillas flotando y mariposas. (Los «rayos de luz» —planos verticales aditivos— se quitaron: se veían como columnas blancas sueltas en el cielo.) */
export async function setupAtmos(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const { scene } = ctx;
  const rnd = mulberry32(31);
  const high = ctx.quality.k >= 0.6;
  const root = new TransformNode("atmos", scene);
  const disposables: { dispose(): void }[] = [root];

  // polvo / semillas alrededor del jugador
  const M = high ? 90 : 0;
  const mb: number[][] = [];
  for (let i = 0; i < M; i++) mb.push([(rnd() - 0.5) * 30, rnd() * 7, (rnd() - 0.5) * 30, rnd() * 6]);
  let sps: SolidParticleSystem | null = null;
  if (M > 0) {
    const { c: dc, g: g2 } = makeCanvas(32, 32);
    const r2 = g2.createRadialGradient(16, 16, 1, 16, 16, 15);
    r2.addColorStop(0, "rgba(255,245,215,1)");
    r2.addColorStop(1, "rgba(255,245,215,0)");
    g2.fillStyle = r2;
    g2.fillRect(0, 0, 32, 32);
    const dt = canvasTexture(scene, "motesTex", dc, false);
    const proto = MeshBuilder.CreatePlane("moteProto", { size: 0.06 }, scene);
    sps = new SolidParticleSystem("motes", scene, { updatable: true });
    sps.addShape(proto, M);
    proto.dispose();
    const mesh = sps.buildMesh();
    sps.billboard = true;
    const mat = unlitMaterial(ctx, "motesMat", dt);
    mat.alpha = 0.5;
    mat.disableDepthWrite = true;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    sps.updateParticle = (p) => {
      const d = mb[p.idx], i = p.idx;
      p.position.set(d[0] + Math.sin(d[3] * 0.4 + i) * 1.2, (d[1] + d[3] * 0.08) % 7, d[2] + Math.cos(d[3] * 0.35 + i * 2) * 1.2);
      return p;
    };
    sps.setParticles();
    disposables.push(sps, mat, dt);
  }

  // mariposas
  const wingMats = [unlitMaterial(ctx, "bfA", null, Color3.FromHexString("#fff1c9")), unlitMaterial(ctx, "bfB", null, Color3.FromHexString("#ffc23a"))];
  const wingSrc = wingMats.map((m, i) => {
    const w = MeshBuilder.CreatePlane(`wing${i}`, { width: 0.1, height: 0.12, sideOrientation: Mesh.DOUBLESIDE }, scene);
    w.bakeTransformIntoVertices(Matrix.Translation(0.05, 0, 0));
    w.material = m;
    w.isVisible = false;
    w.isPickable = false;
    disposables.push(w, m);
    return w;
  });
  const bf: { gp: TransformNode; L: InstancedMesh; R: InstancedMesh; x: number; z: number; ph: number; sp: number; h: number }[] = [];
  for (let i = 0; i < (high ? 9 : 0); i++) {
    const gp = new TransformNode(`bf${i}`, scene);
    gp.parent = root;
    const L = wingSrc[i % 2].createInstance(`bfL${i}`), R = wingSrc[i % 2].createInstance(`bfR${i}`);
    R.scaling.x = -1;
    L.rotation.x = R.rotation.x = Math.PI / 2;
    L.parent = R.parent = gp;
    L.isPickable = R.isPickable = false;
    bf.push({ gp, L, R, x: (rnd() - 0.5) * 24, z: -6 + (rnd() - 0.5) * 24, ph: rnd() * 6, sp: 0.5 + rnd() * 0.6, h: 0.8 + rnd() * 1.6 });
  }

  ctx.onFrame((dt, t) => {
    const night = ctx.env.mode === "noche" ? 0 : 1, rainK = 1 - Math.min(1, ctx.env.rain * 1.4), L = night * rainK;
    ctx.env.wind = t;
    if (sps) {
      const on = L > 0.1;
      sps.mesh.setEnabled(on);
      if (on) {
        const v = ctx.camera.globalPosition;
        sps.mesh.position.set(v.x, v.y - 2, v.z);
        for (const d of mb) d[3] += dt;
        sps.setParticles();
      }
    }
    for (const b of bf) {
      b.ph += dt * b.sp;
      const px = b.x + Math.sin(b.ph * 0.9) * 5, pz = b.z + Math.cos(b.ph * 0.7) * 5;
      b.gp.position.set(px, ctx.terrain.groundY(px, pz) + b.h + Math.sin(b.ph * 3) * 0.3, pz);
      b.gp.rotation.y = b.ph * 0.9 + 1.5;
      const f = Math.sin(t * 18 + b.ph * 9) * 0.9;
      b.L.rotation.z = f;
      b.R.rotation.z = -f;
      b.gp.setEnabled(L > 0.3);
    }
  });

  ctx.onDispose(() => {
    for (const d of disposables) d.dispose();
  });
}
