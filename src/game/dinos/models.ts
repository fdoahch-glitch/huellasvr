import "@babylonjs/loaders/glTF";
import {
  LoadAssetContainerAsync,
  Quaternion,
  Vector3,
  TransformNode,
  type AbstractMesh,
  type Animation,
  type AnimationGroup,
  type AssetContainer,
  type Scene,
  type Skeleton
} from "@babylonjs/core";
import type { GameContext } from "../context";
import { skinContainer } from "./skin";

/* ---------- Animación manual (equivalente al AnimationMixer de three.js) ----------
   Se evalúan las pistas de cada clip a mano para poder: mezclar con fundido, animar a menor frecuencia
   lejos de la cámara, cambiar la velocidad (timeScale, incluso negativa) y copiar el estado entre LOD. */

const POS = 0, ROT = 1, SCL = 2;
type Prop = typeof POS | typeof ROT | typeof SCL;

/** Pista de un hueso: la del GLB (`anim`) o muestreada a intervalos iguales en `keys` (ver andar.ts). */
export interface Track { target: TransformNode; prop: Prop; anim: Animation | null; keys?: Float32Array; n?: number }
export interface Clip { name: string; duration: number; fps: number; start: number; tracks: Track[] }

const PROPS: Record<string, Prop> = { position: POS, rotationQuaternion: ROT, scaling: SCL };

export class Action {
  time = 0;
  weight = 0;
  goal = 0;
  rate = 1;
  timeScale = 1;
  constructor(readonly clip: Clip) {}
}

export class Animator {
  cur: Action | null = null;
  private actions = new Map<string, Action>();
  private active: Action[] = [];

  constructor(readonly clips: Map<string, Clip>) {
    for (const [name, clip] of clips) this.actions.set(name, new Action(clip));
  }

  get size(): number { return this.clips.size; }
  get curName(): string | null { return this.cur ? this.cur.clip.name : null; }
  action(name: string): Action | undefined { return this.actions.get(name); }

  /** Reproduce `name` (o Idle si no existe) con fundido cruzado. Devuelve la acción activa. */
  play(name: string, fade = 0.35): Action | null {
    const a = this.actions.get(name) ?? this.actions.get("Idle");
    if (!a || a === this.cur) return this.cur;
    if (this.cur) { this.cur.goal = 0; this.cur.rate = 1 / Math.max(fade, 1e-3); }
    a.time = 0;
    a.goal = 1;
    a.rate = 1 / Math.max(fade, 1e-3);
    if (!this.active.includes(a)) { a.weight = 0; this.active.push(a); }
    this.cur = a;
    return a;
  }

  /** Copia el estado de otro animador (cambio de LOD sin saltos). */
  adopt(from: Animator): void {
    this.active.length = 0;
    this.cur = null;
    if (!from.cur) return;
    const a = this.actions.get(from.cur.clip.name) ?? this.actions.get("Idle") ?? this.actions.values().next().value;
    if (!a) return;
    a.time = from.cur.time;
    a.timeScale = from.cur.timeScale;
    a.weight = 1;
    a.goal = 1;
    this.active.push(a);
    this.cur = a;
    this.apply();
  }

  update(dt: number): void {
    const act = this.active;
    for (let i = act.length - 1; i >= 0; i--) {
      const a = act[i];
      const d = a.clip.duration;
      a.time += dt * a.timeScale;
      if (d > 0) { a.time %= d; if (a.time < 0) a.time += d; }
      if (a.weight < a.goal) a.weight = Math.min(a.goal, a.weight + a.rate * dt);
      else if (a.weight > a.goal) a.weight = Math.max(a.goal, a.weight - a.rate * dt);
      if (a.goal === 0 && a.weight <= 0) act.splice(i, 1);
    }
    this.apply();
  }

  private apply(): void {
    let wsum = 0;
    for (const a of this.active) {
      if (a.weight <= 0) continue;
      wsum += a.weight;
      applyClip(a.clip, a.time, a.weight / wsum);
    }
  }
}

const mq = new Quaternion(), mq2 = new Quaternion(), mv = new Vector3();
function muestra(t: Track, u: number): Quaternion | Vector3 {
  const k = t.keys!, n = t.n!, x = Math.min(n - 1e-4, Math.max(0, u * n)), i = Math.floor(x), f = x - i;
  if (t.prop === ROT) {
    const a = i * 4, b = a + 4;
    mq.set(k[a] + (k[b] - k[a]) * f, k[a + 1] + (k[b + 1] - k[a + 1]) * f, k[a + 2] + (k[b + 2] - k[a + 2]) * f, k[a + 3] + (k[b + 3] - k[a + 3]) * f);
    mq.normalize();
    return mq2.copyFrom(mq);
  }
  const a = i * 3, b = a + 3;
  return mv.set(k[a] + (k[b] - k[a]) * f, k[a + 1] + (k[b + 1] - k[a + 1]) * f, k[a + 2] + (k[b + 2] - k[a + 2]) * f);
}

/** Aplica un clip en el instante `time` (s) con peso k (1 = reemplaza la pose). */
export function applyClip(clip: Clip, time: number, k: number): void {
  const frame = clip.start + time * clip.fps;
  const full = k >= 0.999;
  for (const t of clip.tracks) {
    const v = t.anim ? t.anim.evaluate(frame) : muestra(t, clip.duration > 0 ? time / clip.duration : 0);
    const n = t.target;
    if (t.prop === ROT) {
      const q = n.rotationQuaternion ?? (n.rotationQuaternion = new Quaternion());
      if (full) q.copyFrom(v as Quaternion);
      else Quaternion.SlerpToRef(q, v as Quaternion, k, q);
    } else {
      const dst = t.prop === POS ? n.position : n.scaling;
      if (full) dst.copyFrom(v as Vector3);
      else Vector3.LerpToRef(dst, v as Vector3, k, dst);
    }
  }
}

/* ---------- Especies: se carga el GLB una vez; cada dinosaurio es un clon ---------- */

export interface Species { file: string; container: AssetContainer }

const caches = new WeakMap<Scene, Map<string, Promise<Species>>>();

export function loadSpecies(ctx: GameContext, file: string, len: number): Promise<Species> {
  let m = caches.get(ctx.scene);
  if (!m) {
    m = new Map();
    caches.set(ctx.scene, m);
    const map = m;
    ctx.onDispose(() => {
      for (const p of map.values()) void p.then((s) => s.container.dispose(), () => undefined);
      map.clear();
    });
  }
  let p = m.get(file);
  if (!p) {
    p = LoadAssetContainerAsync(ctx.asset(file), ctx.scene, {
      pluginExtension: ".glb",
      pluginOptions: { gltf: { animationStartMode: 0 } }
    }).then((container) => {
      for (const g of container.animationGroups) g.stop();
      skinContainer(ctx, container, file, len);
      return { file, container };
    });
    m.set(file, p);
  }
  return p;
}

export interface Model {
  root: TransformNode;
  meshes: AbstractMesh[];
  skeletons: Skeleton[];
  clips: Map<string, Clip>;
  dispose(): void;
}

function isRootBone(target: TransformNode, skeletons: Skeleton[]): boolean {
  for (const sk of skeletons) {
    for (const b of sk.bones) if (b.getTransformNode() === target && !b.getParent()) return true;
  }
  return false;
}

/** Clona el modelo: comparte geometría, materiales y texturas; tiene su propio esqueleto y animaciones. */
export function instantiate(sp: Species, name: string, noRootMotion = false): Model {
  const ent = sp.container.instantiateModelsToScene((n) => `${name}:${n}`, false, { doNotInstantiate: true });
  const root = new TransformNode(name);
  for (const n of ent.rootNodes) n.parent = root;
  const meshes = root.getChildMeshes(false);
  for (const m of meshes) {
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.receiveShadows = true;
  }
  const clips = new Map<string, Clip>();
  ent.animationGroups.forEach((g: AnimationGroup, i: number) => {
    g.stop();
    const nm = sp.container.animationGroups[i]?.name ?? g.name;
    const tracks: Track[] = [];
    let fps = 30;
    for (const ta of g.targetedAnimations) {
      const prop = PROPS[ta.animation.targetProperty];
      const target = ta.target as TransformNode;
      if (prop === undefined || !target) continue;
      if (noRootMotion && prop === POS && isRootBone(target, ent.skeletons)) continue;
      fps = ta.animation.framePerSecond || fps;
      tracks.push({ target, prop, anim: ta.animation });
    }
    clips.set(nm, { name: nm, fps, start: g.from, duration: Math.max(0, (g.to - g.from) / fps), tracks });
    g.dispose();
  });
  return {
    root, meshes, skeletons: ent.skeletons, clips,
    dispose() {
      for (const s of ent.skeletons) s.dispose();
      root.dispose(false, false);
    }
  };
}

/** Caja envolvente en coordenadas del mundo, con el esqueleto en su pose actual. */
export function measure(root: TransformNode): { min: Vector3; max: Vector3 } {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  root.computeWorldMatrix(true);
  for (const m of root.getChildMeshes(false)) {
    if (m.getTotalVertices() === 0) continue;
    m.computeWorldMatrix(true);
    if (m.skeleton) {
      m.skeleton.prepare(true);
      m.refreshBoundingInfo({ applySkeleton: true, applyMorph: false });
      m.computeWorldMatrix(true);
    }
    const b = m.getBoundingInfo().boundingBox;
    min.minimizeInPlace(b.minimumWorld);
    max.maximizeInPlace(b.maximumWorld);
  }
  return { min, max };
}
