import { modelFile, modelPlugin } from "../modelSource";
import {
  AbstractMesh, AnimationGroup, AssetContainer, Color3, Frustum, DynamicTexture, Mesh, MeshBuilder, Scene, SceneLoader,
  StandardMaterial, TransformNode, Vector3
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { Habitat, SpeciesId } from "../domain/habitats";
import type { HabitatTerrain } from "../worlds/common/HabitatTerrain";
import { WALK_RADIUS } from "../worlds/common/ProceduralWorld";

/**
 * Manadas con comportamiento (traído de la versión original):
 * - varios adultos y crías de tamaño real, solo la especie de ese mundo;
 * - la manada pasa por un ciclo: pastar → ir a beber → descansar;
 * - algunos (sobre todo las crías) se acercan curiosos al jugador, sin atravesarlo;
 * - el avance del cuerpo coincide con el paso de las patas (sin resbalar ni "correr en el lugar");
 * - se apoyan en el suelo midiendo el relieve en las patas delanteras, el centro y las traseras.
 */

// Velocidad natural de cada animación (m/s por metro de largo), medida en los pies de cada modelo.
export const GAIT: Record<SpeciesId, { walk: number; run: number; walkRev?: boolean }> = {
  atacamatitan: { walk: 0.10, run: 0.50 },
  arackar: { walk: 0.16, run: 0.72 },
  gonkoken: { walk: 0.08, run: 1.0 },
  stegouros: { walk: 0.22, run: 0.6, walkRev: true },   // su animación de caminar viene invertida
  chilesaurus: { walk: 0.45, run: 2.2 }
};
// true si el modelo mira hacia el lado contrario de su eje largo (comprobado caminando en pantalla).
const FLIP: Record<SpeciesId, boolean> = { atacamatitan: true, arackar: false, gonkoken: true, chilesaurus: true, stegouros: true };
const FILES: Record<SpeciesId, string> = { atacamatitan: "atacamatitan.glb", arackar: "arackar.glb", gonkoken: "gonkoken.glb", chilesaurus: "chilesaurus.glb", stegouros: "stegouros.glb" };

type Clip = "Idle" | "Walk" | "Run" | "Neck_Look";
type State = "idle" | "walk" | "drink" | "rest" | "look";
type Mode = "graze" | "drink" | "rest";

export interface HerdDino {
  index: number; species: SpeciesId; length: number; young: boolean;
  node: TransformNode; hit: Mesh;
}
export interface Herd {
  dinos: HerdDino[];
  inspect: (dino: HerdDino) => void;
  isDinoMesh: (mesh: AbstractMesh) => boolean;
  dinoOf: (mesh: AbstractMesh) => HerdDino | null;
  update: (dt: number) => void;
  /** Para pruebas: estado, rumbo y hacia dónde apunta la cabeza (si el modelo tiene hueso "Head"). */
  debug: () => { species: SpeciesId; state: string; x: number; z: number; heading: number; headDot: number | null }[];
  dispose: () => void;
}

interface Agent extends HerdDino {
  body: TransformNode; base: number; groups: Record<Clip, AnimationGroup | undefined>; all: AnimationGroup[];
  cur: AnimationGroup | null; prev: AnimationGroup | null; fade: number; paused: boolean;
  state: State; timer: number; heading: number; target: Vector3; goal: string | null; running: boolean;
  home: Vector3; angDiff: number; drank: number; sizeX: number; sizeZ: number; height: number;
}

let shadowTexture: DynamicTexture | null = null;
function shadowMaterial(scene: Scene): StandardMaterial {
  if (!shadowTexture || shadowTexture.getScene() !== scene) {
    shadowTexture = new DynamicTexture("dino-shadow", { width: 128, height: 128 }, scene, false);
    const g = shadowTexture.getContext() as CanvasRenderingContext2D, gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(0.6, "rgba(0,0,0,0.28)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); shadowTexture.update(); shadowTexture.hasAlpha = true;
  }
  const m = new StandardMaterial("dino-shadow-mat", scene);
  m.diffuseTexture = shadowTexture; m.useAlphaFromDiffuseTexture = true; m.disableLighting = true; m.emissiveColor = Color3.Black(); m.zOffset = -2;
  return m;
}

export async function createHerd(scene: Scene, habitat: Habitat, terrain: HabitatTerrain, player: () => Vector3, qualityFactor: number): Promise<Herd> {
  const H = habitat.herd, ground = (x: number, z: number) => terrain.heightAt(x, z);
  const base = new URL(`${import.meta.env.BASE_URL}models/lo/`, document.baseURI).href;
  const containers = new Map<SpeciesId, AssetContainer>();
  for (const m of H.members) if (!containers.has(m.species)) containers.set(m.species, await SceneLoader.LoadAssetContainerAsync(base, modelFile(FILES[m.species]), scene, null, modelPlugin));
  const shadowMat = shadowMaterial(scene);
  const hitMat = new StandardMaterial("dino-hit", scene); hitMat.alpha = 0;
  const agents: Agent[] = [];
  let index = 0;
  for (const member of H.members) {
    const container = containers.get(member.species)!, maxL = Math.max(...member.sizes);
    const want = Math.max(6, Math.round(member.n * Math.max(0.6, qualityFactor)));
    for (let i = 0; i < want; i++) {
      const L = i < member.sizes.length ? member.sizes[i] : +(member.sizes[i % member.sizes.length] * (0.82 + ((i * 37) % 17) / 70)).toFixed(2);
      // posición inicial: anillo alrededor del centro de la manada, sin caer encima del jugador ni en el agua
      const a = index * 2.4 + 0.7, r = 6 + (index % 6) * 2;
      let x = H.center[0] + Math.cos(a) * r, z = H.center[1] + Math.sin(a) * r;
      const need = L * 0.7 + 4, dd = Math.hypot(x, z); if (dd < need) { const k = need / Math.max(dd, 0.1); x *= k; z *= k; }
      for (let t = 0; t < 12 && terrain.inWater(x, z); t++) { x = x * 0.8 + H.center[0] * 0.2; z = z * 0.8 + H.center[1] * 0.2 + 1; }
      agents.push(spawn(container, member.species, L, L < maxL * 0.5, new Vector3(x, 0, z), index++));
    }
  }

  function spawn(container: AssetContainer, species: SpeciesId, L: number, young: boolean, at: Vector3, idx: number): Agent {
    const entries = container.instantiateModelsToScene((n) => `${n}-${species}-${idx}`, false, { doNotInstantiate: true });
    const node = new TransformNode(`dino-${species}-${idx}`, scene), body = new TransformNode(`dino-body-${idx}`, scene);
    body.parent = node;
    const model = entries.rootNodes[0] as TransformNode; model.parent = body;
    // tamaño, eje largo y apoyo en el suelo (pose de reposo)
    model.computeWorldMatrix(true);
    const meshes = model.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const m of meshes) { m.computeWorldMatrix(true); const b = m.getBoundingInfo().boundingBox; min.minimizeInPlace(b.minimumWorld); max.maximizeInPlace(b.maximumWorld); }
    const size = max.subtract(min), longest = Math.max(size.x, size.z), k = L / longest;
    model.scaling.scaleInPlace(k);
    model.position.set(-(min.x + max.x) / 2 * k, -min.y * k, -(min.z + max.z) / 2 * k);
    const b3 = (size.x > size.z ? Math.PI / 2 : 0) + (FLIP[species] ? Math.PI : 0);
    const groups: Record<Clip, AnimationGroup | undefined> = { Idle: undefined, Walk: undefined, Run: undefined, Neck_Look: undefined };
    for (const g of entries.animationGroups) { g.stop(); const name = g.name.split("-")[0] as Clip; if (name in groups && !groups[name]) groups[name] = g; }
    // caja invisible para tocarlo o mirarlo (las mallas animadas no sirven para eso)
    const hit = MeshBuilder.CreateBox(`dino-hit-${idx}`, { width: size.x * k * 0.9, height: size.y * k * 0.9, depth: size.z * k * 0.9 }, scene);
    hit.parent = body; hit.position.y = size.y * k * 0.45; hit.material = hitMat; hit.isPickable = true; hit.metadata = { dinoIndex: idx };
    const shadow = MeshBuilder.CreateDisc(`dino-shadow-${idx}`, { radius: 0.5, tessellation: 24 }, scene);
    shadow.rotation.x = Math.PI / 2; shadow.position.y = 0.06; shadow.scaling.setAll(Math.max(size.x, size.z) * k * 1.05); shadow.material = shadowMat; shadow.parent = node; shadow.isPickable = false;
    node.position.set(at.x, ground(at.x, at.z), at.z);
    const agent: Agent = {
      index: idx, species, length: L, young, node, hit, body, base: -b3, groups, all: entries.animationGroups,
      cur: null, prev: null, fade: 1, paused: false, state: "idle", timer: 1 + Math.random() * 3, heading: Math.random() * 6.28,
      target: at.clone(), goal: null, running: false, home: at.clone(), angDiff: 0, drank: -1,
      sizeX: size.x * k, sizeZ: size.z * k, height: size.y * k
    };
    play(agent, "Idle", 0);
    return agent;
  }

  function play(a: Agent, clip: Clip, fade = 0.35): void {
    const g = a.groups[clip] ?? a.groups.Idle; if (!g || g === a.cur) return;
    if (a.prev && a.prev !== g) a.prev.stop();
    a.prev = a.cur; a.cur = g; a.fade = fade > 0 ? 0 : 1;
    g.start(true, 1); g.setWeightForAllAnimatables(a.fade);
    if (a.paused) g.pause();
    if (a.prev && a.fade >= 1) { a.prev.stop(); a.prev = null; }
  }

  // ciclo de la manada
  let mode: Mode = "graze", stamp = 0, modeTimer = 10;
  const sequence: Mode[] = ["graze", "drink", "rest"], duration: Record<Mode, number> = { graze: 28, drink: 40, rest: 22 };
  const W = H.water;

  const turnTo = (a: Agent, target: number, t: number, rate: number) => {
    let d = target - a.heading; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; a.angDiff = Math.abs(d);
    a.heading += Math.sign(d) * Math.min(Math.abs(d), rate * t);
  };

  function chooseTarget(a: Agent): void {
    const o = a.node.position, id = a.index, n = agents.length, p = player();
    const ang = Math.random() * 6.283, rr = Math.random() * 3;
    a.target.set(a.home.x + Math.cos(ang) * rr, 0, a.home.z + Math.sin(ang) * rr); a.goal = null; a.running = false;
    if (mode !== "drink" && (id % 3 === 0 || a.young || (id % 4 === 1 && mode === "rest")) && Math.random() < 0.65) {
      const b = Math.random() * 6.283, rd = 3.2 + a.length * 0.45 + Math.random() * 3;
      a.goal = "visit"; a.target.set(p.x + Math.cos(b) * rd, 0, p.z + Math.sin(b) * rd); a.running = a.young && Math.random() < 0.4;
    } else if (mode === "drink" && a.drank !== stamp) {
      a.goal = "drink";
      if (W.pond) { const th = (id - n / 2) * 0.17 + Math.atan2(-W.z + H.center[1], -W.x + H.center[0]) + 0.3 * (Math.random() - 0.5); a.target.set(W.x + Math.cos(th) * (W.pond.rx + 1.3), 0, W.z + Math.sin(th) * (W.pond.rz + 1.3)); }
      else { const lat = ((id % 8) - 3.5) * (W.w / 8) + (Math.random() - 0.5) * 2, al = (Math.random() - 0.5) * 5; a.target.set(W.x + lat, 0, W.z - al * 0.4); }
      a.running = Vector3.Distance(o, a.target) > 14 && (a.young || a.length < 8 || Math.random() < 0.4);
    } else if (mode === "drink" || (mode === "rest" && (id * 7 + stamp) % 3 !== 0)) {
      a.goal = "rest"; a.target.set(o.x, 0, o.z);
    } else {
      const b = Math.random() * 6.283, r2 = Math.sqrt(Math.random()) * H.spread; a.target.set(H.center[0] + Math.cos(b) * r2, 0, H.center[1] + Math.sin(b) * r2);
      a.running = (a.young && Math.random() < 0.5) || (a.length < 8 && Math.random() < 0.2);
    }
    // no salir del área ni meterse al agua (salvo para beber en la orilla)
    const d = Math.hypot(a.target.x, a.target.z), lim = WALK_RADIUS + 8; if (d > lim) a.target.scaleInPlace(lim / d);
    if (a.goal !== "drink" && terrain.inWater(a.target.x, a.target.z)) a.target.copyFrom(a.home);
  }

  function update(dt: number): void {
    const t = Math.min(0.1, dt);
    modeTimer -= t;
    if (modeTimer <= 0) { mode = sequence[(sequence.indexOf(mode) + 1) % sequence.length]; stamp++; modeTimer = duration[mode] + Math.random() * 6; }
    const p = player();
    // los dinosaurios fuera de la vista no calculan su animación (ahorra procesador); siguen caminando y pensando
    const cam = scene.activeCamera, planes = cam ? Frustum.GetPlanes(cam.getTransformationMatrix()) : null;
    for (const a of agents) {
      const visible = !planes || Vector3.DistanceSquared(a.node.position, p) < 64 || a.hit.isInFrustum(planes);
      if (visible === a.paused) {
        a.paused = !visible;
        for (const g of [a.cur, a.prev]) if (g) { if (a.paused) g.pause(); else g.play(true); }
      }
    }
    for (const a of agents) {
      // mezcla suave entre animaciones
      if (a.prev) { a.fade = Math.min(1, a.fade + t / 0.35); a.cur?.setWeightForAllAnimatables(a.fade); a.prev.setWeightForAllAnimatables(1 - a.fade); if (a.fade >= 1) { a.prev.stop(); a.prev = null; } }
      const o = a.node.position;
      if (a.state === "look") {
        turnTo(a, Math.atan2(p.x - o.x, p.z - o.z), t, 2.2);
        a.timer -= t; if (a.timer <= 0) { a.state = "idle"; a.timer = 1.5; play(a, "Idle"); }
      } else if (a.state === "drink") {
        turnTo(a, W.pond ? Math.atan2(W.x - o.x, W.z - o.z) : Math.PI, t, 1.2);
        a.timer -= t; if (a.timer <= 0) { a.state = "idle"; a.timer = 1 + Math.random() * 2; play(a, "Idle"); }
      } else if (a.state === "rest") {
        a.timer -= t; if (a.timer <= 0) { a.state = "idle"; a.timer = 0.5 + Math.random() * 2; play(a, "Idle"); }
      } else if (a.state === "idle") {
        a.timer -= t;
        if (a.timer <= 0) {
          chooseTarget(a);
          if (a.goal === "rest") { a.state = "rest"; a.timer = 9 + Math.random() * 10; play(a, Math.random() < 0.35 ? "Neck_Look" : "Idle"); }
          else { a.state = "walk"; play(a, a.running ? "Run" : "Walk"); }
        }
      } else if (a.state === "walk") {
        const dx = a.target.x - o.x, dz = a.target.z - o.z, dist = Math.hypot(dx, dz);
        if (dist < 0.25 || (a.goal === "drink" && dist < 0.9)) {
          if (a.goal === "drink") { a.state = "drink"; a.timer = 7 + Math.random() * 7; a.drank = stamp; play(a, "Neck_Look"); }
          else { a.state = "idle"; a.timer = 3 + Math.random() * 5; play(a, "Idle"); }
          a.running = false;
        } else {
          turnTo(a, Math.atan2(dx, dz), t, 1.4);
          const G = GAIT[a.species], natural = a.length * (a.running ? G.run : G.walk), ts = a.angDiff < 0.6 ? 1 : 0.45, speed = natural * ts;
          const nx = o.x + Math.sin(a.heading) * speed * t, nz = o.z + Math.cos(a.heading) * speed * t, lim = a.length * 0.5 + 1.3;
          const dNew = Math.hypot(nx - p.x, nz - p.z);
          if (dNew < lim && dNew < Math.hypot(o.x - p.x, o.z - p.z)) { a.state = "idle"; a.timer = 2 + Math.random() * 3; play(a, "Neck_Look"); a.running = false; }
          else { o.x = nx; o.z = nz; if (a.cur) a.cur.speedRatio = ts * (!a.running && G.walkRev ? -1 : 1); }
        }
      }
      if (a.state !== "walk" && a.cur) a.cur.speedRatio = 1;
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading), r = a.length * 0.3;
      o.y = Math.min(ground(o.x, o.z), ground(o.x + hx * r, o.z + hz * r), ground(o.x - hx * r, o.z - hz * r));
      a.body.rotation.y = a.heading + a.base;
    }
  }

  const byMesh = (mesh: AbstractMesh) => { const idx = (mesh.metadata as { dinoIndex?: number } | null)?.dinoIndex; return idx === undefined ? null : agents.find((a) => a.index === idx) ?? null; };
  return {
    dinos: agents,
    inspect: (dino) => { const a = agents.find((x) => x.index === dino.index); if (!a) return; a.state = "look"; a.timer = 12; play(a, "Neck_Look"); },
    isDinoMesh: (mesh) => byMesh(mesh) !== null,
    dinoOf: byMesh,
    update,
    debug: () => agents.map((a) => {
      const head = a.node.getChildTransformNodes(false).find((n) => /head/i.test(n.name)) ?? null;
      let headDot: number | null = null;
      if (head) { const w = head.getAbsolutePosition(), dx = w.x - a.node.position.x, dz = w.z - a.node.position.z, l = Math.hypot(dx, dz) || 1; headDot = (dx * Math.sin(a.heading) + dz * Math.cos(a.heading)) / l; }
      return { species: a.species, state: a.state, x: a.node.position.x, z: a.node.position.z, heading: a.heading, headDot };
    }),
    dispose: () => {
      for (const a of agents) { a.all.forEach((g) => { g.stop(); g.dispose(); }); a.node.dispose(false, true); }
      containers.forEach((c) => c.dispose());
      hitMat.dispose(); shadowMat.dispose();
    }
  };
}
