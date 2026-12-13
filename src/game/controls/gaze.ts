import { Mesh, Quaternion, Ray, Vector3, VertexData } from "@babylonjs/core";
import type { DinoAgent, GameContext, Hotspot } from "../context";
import { flatMaterial } from "./locomotion";
import { emitDinoTap, eyePos, forward3, getState, groundHit, hideWelcome, pickDino, type GroundHit } from "./state";

const N = 40;
const SEG = 36;
const R0 = 0.036, R1 = 0.052;

/** Anillo (o arco horario desde las 12 en punto) en el plano XY. */
function ringData(sweep: number): VertexData {
  const n = Math.max(1, Math.ceil((SEG * Math.abs(sweep)) / (Math.PI * 2)));
  const pos: number[] = [], idx: number[] = [], nor: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 - (i / n) * sweep, c = Math.cos(a), s = Math.sin(a);
    pos.push(c * R0, s * R0, 0, c * R1, s * R1, 0);
    nor.push(0, 0, 1, 0, 0, 1);
    if (i < n) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const v = new VertexData();
  v.positions = pos; v.indices = idx; v.normals = nor;
  return v;
}

type Target =
  | { key: string; secs: number; kind: "hot"; h: Hotspot }
  | { key: string; secs: number; kind: "dino"; dino: DinoAgent }
  | { key: string; secs: number; kind: "ground"; g: GroundHit };

/** gaze-dwell (solo en modo visor): mirada fija sobre el suelo, un dinosaurio o un botón 3D los activa. */
export async function setupGaze(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const o = new Vector3(), d = new Vector3();
  const ray = new Ray(o, d, 200);

  const base = new Mesh("gazeBase", ctx.scene);
  ringData(Math.PI * 2).applyToMesh(base);
  const dot = new Mesh("gazeDot", ctx.scene);
  {
    const v = new VertexData(), pos = [0, 0, 0], idx: number[] = [], nor = [0, 0, 1];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; pos.push(Math.cos(a) * 0.008, Math.sin(a) * 0.008, 0); nor.push(0, 0, 1); idx.push(0, 1 + i, 1 + ((i + 1) % 16)); }
    v.positions = pos; v.indices = idx; v.normals = nor; v.applyToMesh(dot);
  }
  const arc = new Mesh("gazeArc", ctx.scene);
  const arcs: VertexData[] = [];
  for (let k = 1; k <= N; k++) arcs.push(ringData((k / N) * Math.PI * 2));
  arcs[0].applyToMesh(arc, true);
  const baseMat = flatMaterial(ctx, "gazeBaseMat", "#ffffff", 0.3);
  const dotMat = flatMaterial(ctx, "gazeDotMat", "#ffffff", 1);
  const arcMat = flatMaterial(ctx, "gazeArcMat", "#ffd45a", 0.95);
  const parts: [Mesh, number][] = [[base, 0], [dot, 1], [arc, 2]];
  base.material = baseMat; dot.material = dotMat; arc.material = arcMat;
  for (const [m, i] of parts) { m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.alphaIndex = 999 + i; m.isVisible = false; }
  let arcShown = 0;

  let key: string | null = null, prog = 0, cool = 0;
  let anchor: { x: number; z: number } | null = null;
  const lastOn = new Set<Hotspot>();
  const q = new Quaternion();

  const setArc = (k: number): void => {
    arc.isVisible = k > 0 && st.stereo;
    if (k > 0 && k !== arcShown) { arcs[k - 1].applyToMesh(arc, true); arcShown = k; }
  };

  ctx.onFrame((dt) => {
    const stereo = st.stereo;
    for (const [m] of parts) m.isVisible = m === arc ? stereo && arc.isVisible : stereo;
    if (!stereo) {
      st.gazeGround = null; key = null; prog = 0; anchor = null; arc.isVisible = false;
      for (const h of lastOn) h.on(false);
      lastOn.clear();
      return;
    }
    eyePos(ctx, o); forward3(ctx, d);
    // el retículo flota 1,5 m delante de la vista
    if (ctx.camera.rotationQuaternion) q.copyFrom(ctx.camera.rotationQuaternion);
    for (const [m] of parts) { m.position.copyFrom(o).addInPlace(d.scale(1.5)); m.rotationQuaternion = q; }

    let best: Target | null = null, bt = 1e9;
    ray.origin = o; ray.direction = d;
    ctx.hotspots.forEach((h, i) => {
      if (!h.mesh || h.mesh.isDisposed() || !h.mesh.isEnabled()) return;
      const r = ray.intersectsMesh(h.mesh, false);
      if (r.hit && r.distance < bt) { bt = r.distance; best = { key: "h" + i, secs: h.secs, kind: "hot", h }; }
    });
    const gh = ctx.world.hub ? null : groundHit(ctx, o, d);
    st.gazeGround = gh;
    const gT = gh ? gh.t : 1e9;
    const hit = pickDino(ctx, o, d);
    if (hit && hit.t < bt && hit.t < gT + 0.3) { bt = hit.t; best = { key: "d" + hit.dino.id, secs: 2.5, kind: "dino", dino: hit.dino }; }
    if (!best && gh) best = { key: "g", secs: 3, kind: "ground", g: gh };

    const cur = best as Target | null;
    const now = new Set<Hotspot>();
    if (cur && cur.kind === "hot") now.add(cur.h);
    for (const h of lastOn) if (!now.has(h)) h.on(false);
    for (const h of now) if (!lastOn.has(h)) h.on(true);
    lastOn.clear(); now.forEach((h) => lastOn.add(h));

    let tgt = cur;
    if (cool > 0) { cool -= dt; tgt = null; }
    if (!tgt) { key = null; prog = 0; anchor = null; setArc(0); return; }
    if (tgt.key !== key || (tgt.kind === "ground" && anchor && Math.hypot(tgt.g.x - anchor.x, tgt.g.z - anchor.z) > 1.6)) {
      key = tgt.key; prog = 0; anchor = tgt.kind === "ground" ? { x: tgt.g.x, z: tgt.g.z } : null;
    }
    prog += dt / tgt.secs;
    setArc(Math.min(N, Math.floor(prog * N)));
    if (prog >= 1) {
      prog = 0; key = null; setArc(0); cool = 0.9;
      if (tgt.kind === "hot") tgt.h.go();
      else if (tgt.kind === "dino") emitDinoTap(ctx, tgt.dino);
      else { ctx.nav.walkTo(tgt.g.x, tgt.g.z); hideWelcome(ctx); }
    }
  });

  ctx.onDispose(() => {
    for (const h of lastOn) h.on(false);
    for (const [m] of parts) { m.dispose(); }
    baseMat.dispose(); dotMat.dispose(); arcMat.dispose();
  });
}
