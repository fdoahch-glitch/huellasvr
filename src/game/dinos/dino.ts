import { Frustum, MeshBuilder, Plane, Quaternion, TransformNode, Vector3, type AbstractMesh, type Mesh } from "@babylonjs/core";
import type { DinoAgent, GameContext } from "../context";
import type { DinoInstance } from "../config";
import type { Fx } from "./fx";
import type { InfoCard } from "./card";
import { dinoStep } from "./steps";
import { narrar } from "../atmosphere/voz";
import { getState } from "../controls/state";
import { GAIT, type HerdState, type HerdWater } from "./herd";
import { Animator, applyClip, instantiate, loadSpecies, measure, type Model } from "./models";
import { createPanel, type Panel } from "./panel";
import { Life, type Mira } from "./life";
import { rehacerAndar, type Andar } from "./andar";
import { hyp } from "../world/hyp";

/** Cámara y pirámide de visión, calculadas una vez por cuadro. */
export class View {
  x = 0;
  z = 0;
  fx = 0;
  fz = -1;
  private planes = Array.from({ length: 6 }, () => new Plane(0, 0, 0, 0));
  private ok = false;

  constructor(private ctx: GameContext) {}

  update(): void {
    const cam = this.ctx.scene.activeCamera ?? this.ctx.camera;
    const p = cam.globalPosition;
    this.x = p.x;
    this.z = p.z;
    const d = cam.getForwardRay(1).direction;
    const l = hyp(d.x, d.z) || 1;
    this.fx = d.x / l;
    this.fz = d.z / l;
    Frustum.GetPlanesToRef(cam.getTransformationMatrix(), this.planes);
    this.ok = true;
  }

  /** Esfera contra la pirámide de visión (con margen incluido en r). */
  sphereVisible(x: number, y: number, z: number, r: number): boolean {
    if (!this.ok) return true;
    for (const pl of this.planes) {
      if (pl.normal.x * x + pl.normal.y * y + pl.normal.z * z + pl.d < -r) return false;
    }
    return true;
  }
}

export interface DinoSys {
  ctx: GameContext;
  fx: Fx;
  view: View;
  herd: HerdState;
  water: HerdWater | null;
  card: InfoCard;
  sun: { x: number; z: number; k: number };
  lod: boolean;
  loaded(ok: boolean): void;
  /** Cuántos animales se están acercando a mirar al jugador. */
  visitas: number;
}

interface Variant { model: Model; holder: TransformNode; anim: Animator; life: Life | null; pies: Map<string, TransformNode | null> }
type State = "idle" | "walk" | "look" | "drink" | "rest";
const now = (): number => performance.now();
let ultimaVibra = 0;

// Distancias (m) a las que un dinosaurio cambia al modelo liviano y vuelve al completo. En celular el modelo completo
// (decenas de miles de triángulos por dinosaurio) solo se usa de cerca, porque la GPU Mali es el límite.
const MOVIL = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
const LOD_BAJA = MOVIL ? 20 : 48;   // + media longitud del dino (pad): Stegouros ~21 m, Atacamatitán ~29 m
const LOD_VUELVE = MOVIL ? 15 : 34;

// curvas de apoyo del Gonkoken por archivo, en escala unitaria
const footCache = new Map<string, Record<string, number[]>>();

function hash01(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

export class Dino implements DinoAgent {
  readonly id: string;
  readonly name: string;
  readonly root: TransformNode;
  readonly length: number;
  radius: number;
  ready = false;
  hit: Mesh | null = null;
  height = 0;
  sizeX = 0;
  sizeZ = 0;

  get x(): number { return this.root.position.x; }
  get z(): number { return this.root.position.z; }

  private body: TransformNode;
  private full: Variant | null = null;
  private low: Variant | null = null;
  private isLow = false;
  private base = 0;
  private gshadow: TransformNode | null = null;
  private gcontact: TransformNode | null = null;
  private tag: Panel | null = null;
  private tagH = 0;
  private disposed = false;
  private visible = true;
  private warming = false;

  private homeX: number;
  private homeZ: number;
  private state: State = "idle";
  private timer = 1 + Math.random() * 3;
  private tx = 0;
  private tz = 0;
  private heading = Math.random() * 6.28;
  private goal: "visit" | "drink" | "rest" | "flee" | null = null;
  private sacc = 0;
  private running = false;
  private angDiff = 0;
  // movimiento con peso: velocidad y giro propios, que suben y bajan según el tamaño
  private spd = 0;
  private wy = 0;
  private andar: Record<string, Andar> | null = null;
  private escala = 1;
  private ritmo = 1;
  private fasePrev = -1;
  // atención: cuándo mira al jugador
  private curioso = false;
  private mirando = false;
  private tMira = 1 + Math.random() * 3;
  private mira: Mira = { giro: 0, alza: 0 };
  private yaNoto = false;
  private visitando = false;
  private quiereVer = false;
  private drankStamp = -1;
  private tSale = 0;
  private curves: Record<string, number[]> | null = null;

  private lodN = 0;
  private accDt = 0;
  private skipN: number;
  private lpx: number;
  private lpz: number;
  private acc = 0;
  private dacc = 0;
  private side = 1;
  private yS: number | undefined;
  private offS = 0;
  private pitch = 0;
  private ax = new Vector3();
  // variación por individuo: tamaño, velocidad y fase propia (estable para el mismo dinosaurio)
  private speedVar = 1;
  private phase = 0;
  private tt = 0;

  constructor(private sys: DinoSys, private def: DinoInstance, x: number, z: number) {
    const scene = sys.ctx.scene;
    this.id = def.id;
    this.name = def.name;
    // La manada tiene individuos algo distintos entre sí (±9 % de tamaño, ±12 % de ritmo); los ejemplares de ficha no cambian.
    const h = hash01(`${def.id}:${def.idx ?? 0}`), h2 = hash01(`${def.id}:${def.idx ?? 0}:v`);
    this.phase = h * 6.283;
    this.curioso = h2 > 0.5;
    if (def.herd) { this.speedVar = 0.88 + h2 * 0.26; }
    this.length = def.length * (def.herd ? 0.91 + h * 0.18 : 1);
    this.radius = this.length * 0.42 + 0.4;
    this.homeX = x;
    this.homeZ = z;
    this.lpx = x;
    this.lpz = z;
    this.skipN = def.idx ?? 0;
    this.root = new TransformNode(`dino:${def.id}:${def.idx ?? 0}`, scene);
    this.root.position.set(x, sys.ctx.terrain.groundY(x, z), z);
    this.root.rotationQuaternion = Quaternion.Identity();
    this.body = new TransformNode(this.root.name + ":body", scene);
    this.body.parent = this.root;
  }

  /** Rehace la caminata del modelo con las patas fijas al suelo (una vez por archivo). */
  private rehacer(file: string, model: Model, s: number): ReturnType<typeof rehacerAndar> {
    return rehacerAndar(file, model, new Vector3(-Math.sin(this.base), 0, Math.cos(this.base)), s, this.length);
  }

  private mkLife(model: Model): Life | null {
    try { const l = new Life(model, this.phase, this.speedVar); return l.ok ? l : null; } catch { return null; }
  }

  /** Bramido: abre la mandíbula y alza la cabeza `s` segundos (lo llama el audio al sonar su voz). */
  roar(s: number): void {
    this.full?.life?.roar(s);
    this.low?.life?.roar(s);
  }

  private get v(): Variant | null { return this.isLow ? this.low : this.full; }
  private get cur(): ReturnType<Animator["play"]> { return this.v ? this.v.anim.cur : null; }

  private anim(name: string, fade = 0.35): void { this.v?.anim.play(name, fade); }

  async load(): Promise<void> {
    const sys = this.sys, ctx = sys.ctx, d = this.def;
    try {
      const sp = await loadSpecies(ctx, d.file, d.length);
      if (this.disposed) return;
      const model = instantiate(sp, `${this.root.name}:m`);
      const { min, max } = measure(model.root);
      const sx = max.x - min.x, sy = max.y - min.y, sz = max.z - min.z;
      const s = this.length / Math.max(sx, sz);
      // si el cuerpo es largo en X, se gira 90° para que el "frente" quede sobre Z
      this.base = (sx > sz ? Math.PI / 2 : 0) + (d.flip ? Math.PI : 0);
      this.escala = s;
      const paso = this.rehacer(d.file, model, s);
      if (paso) { this.andar = paso.res; this.ritmo = Math.sqrt(paso.ref / this.length); }
      const anim = new Animator(model.clips);
      if (d.id === "gonkoken" && !this.andar) this.curves = this.buildCurves(d.file, model, sy, s);
      const holder = new TransformNode(this.root.name + ":h", ctx.scene);
      holder.parent = this.body;
      holder.scaling.setAll(s);
      holder.position.set(-((min.x + max.x) / 2) * s, -min.y * s, -((min.z + max.z) / 2) * s);
      model.root.parent = holder;
      this.full = { model, holder, anim, life: this.mkLife(model), pies: new Map() };
      this.height = sy * s;
      this.sizeX = sx * s;
      this.sizeZ = sz * s;
      this.radius = Math.max(this.sizeX, this.sizeZ) * 0.42 + 0.4;
      this.anim(this.state === "walk" ? "Walk" : "Idle");

      // cartel de nombre (la manada no lo muestra)
      if (!d.herd) {
        this.tagH = this.height + 0.9 + d.length * 0.08;
        this.tag = createPanel(ctx.scene, this.root.name + ":tag", { title: d.name, width: Math.max(1.6, d.length * 0.2), aspect: 0.24 });
      }

      // zona sensible (invisible) para mirar/tocar
      const rr = Math.max(this.sizeX, this.sizeZ) * 0.4;
      const hit = MeshBuilder.CreateCylinder(this.root.name + ":hit", { diameter: rr * 2, height: this.height, tessellation: 12, subdivisions: 1 }, ctx.scene);
      hit.parent = this.root;
      hit.position.y = this.height / 2;
      hit.visibility = 0;
      hit.isPickable = true;
      hit.metadata = { dino: this, dinoHit: true };
      this.hit = hit;

      // sombra fantasma: óvalo suave que gira con el cuerpo y se desplaza lejos del sol
      const gs = new TransformNode(this.root.name + ":gs", ctx.scene);
      gs.parent = this.root;
      const inst = sys.fx.shadowSource().createInstance(this.root.name + ":shadow");
      inst.parent = gs;
      inst.isPickable = false;
      inst.rotation.x = -Math.PI / 2;
      inst.position.y = 0.05;
      const L = Math.max(this.sizeX, this.sizeZ), Wd = Math.min(this.sizeX, this.sizeZ);
      inst.scaling.set(Math.max(Wd * 1.5, L * 0.5), L * 1.18, 1);
      const off = Math.min(this.height * 0.3, L * 0.22);
      gs.position.set(sys.sun.x * off * sys.sun.k, 0, sys.sun.z * off * sys.sun.k);
      this.gshadow = gs;

      // sombra de contacto pintada: bajo las patas, sigue al cuerpo sin desplazarse con el sol (oscurece el pie y lo asienta en el suelo)
      if (new URLSearchParams(location.search).get("contacto") !== "0") {
        const gc = new TransformNode(this.root.name + ":gc", ctx.scene);
        gc.parent = this.root;
        const ci = sys.fx.contactSource().createInstance(this.root.name + ":contact");
        ci.parent = gc;
        ci.isPickable = false;
        ci.rotation.x = -Math.PI / 2;
        ci.position.y = 0.07;
        ci.scaling.set(Math.max(Wd * 1.05, L * 0.28), L * 0.92, 1);
        this.gcontact = gc;
      }

      this.ready = true;
      sys.loaded(true);
      void this.loadLow(sx > sz);
    } catch (e) {
      console.warn("dino", d.id, e);
      sys.loaded(false);
    }
  }

  /** LOD de malla: el modelo completo solo de cerca; de lejos, su versión liviana con la misma animación. */
  private async loadLow(fullXLong: boolean): Promise<void> {
    const d = this.def, ctx = this.sys.ctx;
    if (!this.sys.lod || ctx.world.hub || /\/lo_/.test(d.file)) return;
    try {
      const sp = await loadSpecies(ctx, d.file.replace("models/", "models/lo_"), d.length);
      if (this.disposed) return;
      const lo = instantiate(sp, `${this.root.name}:lo`);
      const { min, max } = measure(lo.root);
      const sx = max.x - min.x, sz = max.z - min.z;
      if (lo.clips.size === 0 || (sx > sz) !== fullXLong) { lo.dispose(); return; }
      const s2 = this.length / Math.max(sx, sz);
      if (this.andar) this.rehacer(d.file.replace("models/", "models/lo_"), lo, s2);
      const holder = new TransformNode(this.root.name + ":hl", ctx.scene);
      holder.parent = this.body;
      holder.scaling.setAll(s2);
      holder.position.set(-((min.x + max.x) / 2) * s2, -min.y * s2, -((min.z + max.z) / 2) * s2);
      lo.root.parent = holder;
      holder.setEnabled(false);
      this.low = { model: lo, holder, anim: new Animator(lo.clips), life: this.mkLife(lo), pies: new Map() };
    } catch {
      this.low = null;
    }
  }

  private setLod(low: boolean): void {
    if (!this.low || !this.full || this.isLow === low) return;
    const from = low ? this.full : this.low, to = low ? this.low : this.full;
    to.anim.adopt(from.anim);
    from.holder.setEnabled(false);
    to.holder.setEnabled(true);
    if (this.silu) for (const m of to.model.meshes) m.layerMask = 0x0fffffff | (to === this.silu.v ? this.silu.capa : 0);
    this.isLow = low;
    this.accDt = 0;
  }

  /** Mide a qué altura queda el punto más bajo del cuerpo a lo largo del ciclo (en escala unitaria). */
  private buildCurves(file: string, model: Model, hgt: number, s: number): Record<string, number[]> | null {
    let unit = footCache.get(file);
    if (!unit) {
      try {
        unit = {};
        const N = 14, lim = hgt * 0.15 / s;
        const y0 = measure(model.root).min.y;
        for (const name of ["Walk", "Run"]) {
          const clip = model.clips.get(name);
          if (!clip) continue;
          const arr: number[] = [];
          for (let k = 0; k < N; k++) {
            applyClip(clip, (clip.duration * k) / N, 1);
            arr.push(Math.max(-lim, Math.min(lim, measure(model.root).min.y - y0)));
          }
          unit[name] = arr;
        }
        footCache.set(file, unit);
      } catch {
        return null;
      }
    }
    const out: Record<string, number[]> = {};
    for (const k of Object.keys(unit)) out[k] = unit[k].map((v) => v * s);
    return out;
  }

  /** Muestra todo (cuerpo, ambos LOD, cartel) para precalentar shaders; con false restaura. */
  warmShow(on: boolean): void {
    this.warming = on;
    if (!this.full) return;
    if (on) {
      this.body.setEnabled(true);
      this.full.holder.setEnabled(true);
      this.low?.holder.setEnabled(true);
      this.tag?.mesh.setEnabled(true);
    } else {
      this.full.holder.setEnabled(!this.isLow);
      this.low?.holder.setEnabled(this.isLow);
      this.body.setEnabled(this.visible);
    }
  }

  inspect(): void {
    if (!this.ready) return;
    this.state = "look";
    this.timer = 12;
    this.anim("Neck_Look");
    const voz = narrar(this.sys.ctx, this.id);
    if (!voz || !getState(this.sys.ctx).stereo) this.sys.card.show(this, Math.max(this.sizeX, this.sizeZ));
    this.sys.ctx.events.dispatchEvent(new CustomEvent("dino-inspect", { detail: this.id }));
  }

  /** Encuentro inicial: aparece ya caminando en (x, z) y cruza hasta (tx, tz). */
  encuentro(x: number, z: number, tx: number, tz: number): void {
    const o = this.root.position;
    this.soltarVisita();
    o.set(x, this.sys.ctx.terrain.groundY(x, z), z);
    this.lpx = x; this.lpz = z;
    this.tx = tx; this.tz = tz;
    this.heading = Math.atan2(tx - x, tz - z);
    this.state = "walk";
    this.goal = null;
    this.running = false;
    this.spd = (this.andar?.Walk?.vel ?? 0) * this.escala * this.ritmo;
    this.tSale = this.tt;
    this.fasePrev = -1;
    this.anim("Walk", 0.01);
    this.settle(0.016);
  }

  /** ¿Se está dibujando (dentro de la vista)? */
  get enPantalla(): boolean { return this.visible; }

  private silu: { v: Variant; capa: number } | null = null;

  /** Empieza a proyectar su silueta (silueta.ts): devuelve las mallas que la dibujan y apaga el óvalo. */
  siluetaIni(capa: number): AbstractMesh[] {
    const v = this.low ?? this.full;
    if (!v) return [];
    this.silu = { v, capa };
    this.gshadow?.setEnabled(false);
    return v.model.meshes.filter((m) => m.getTotalVertices() > 0);
  }

  siluetaFin(): void {
    const s = this.silu;
    if (!s) return;
    this.silu = null;
    this.gshadow?.setEnabled(true);
    for (const m of s.v.model.meshes) m.layerMask = 0x0fffffff;
    if (s.v !== this.v) s.v.holder.setEnabled(false);
  }

  /** Antes de cada dibujo de la silueta: el modelo liviano copia la pose del que se ve y queda visible solo para la cámara de la sombra. */
  siluetaPose(): void {
    const s = this.silu, v = this.v;
    if (!s || !v) return;
    const oculto = s.v !== v;
    if (oculto) { s.v.anim.adopt(v.anim); s.v.holder.setEnabled(true); }
    for (const m of s.v.model.meshes) m.layerMask = oculto ? s.capa : 0x0fffffff | s.capa;
    this.root.computeWorldMatrix(true);
    for (const k of s.v.model.skeletons) k.prepare(true);
  }

  closeCard(): void {
    if (this.sys.card.dino === this) this.sys.card.close();
    else this.onCardClosed();
  }

  /** La ficha se cerró: el dinosaurio vuelve a lo suyo. */
  onCardClosed(): void {
    if (this.state === "look") { this.state = "idle"; this.timer = 1; this.anim("Idle"); }
  }

  private turnTo(target: number, t: number, rate: number): void {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283185;
    while (d < -Math.PI) d += 6.283185;
    this.angDiff = Math.abs(d);
    // el giro arranca y frena de a poco: un animal grande tarda más en empezar a girar
    const meta = Math.max(-rate, Math.min(rate, d * 1.8));
    this.wy += (meta - this.wy) * Math.min(1, t * (3.6 / Math.sqrt(Math.max(1, this.length))));
    this.heading += this.wy * t;
  }

  /** Giro máximo (rad/s): un Atacamatitan de 10 m tarda unos 7 s en dar media vuelta; un Stegouros, menos de 3. */
  private get giroMax(): number { return 1.5 / Math.sqrt(Math.max(1, this.length)); }

  private soltarVisita(): void {
    if (!this.visitando) return;
    this.visitando = false;
    this.sys.visitas = Math.max(0, this.sys.visitas - 1);
  }

  /** Nota al jugador: levanta la cabeza, lo sigue con la mirada un rato, vuelve a lo suyo y, si es curioso, se acerca. */
  private atender(t: number): void {
    const V = this.sys.view, o = this.root.position, dx = V.x - o.x, dz = V.z - o.z, dist = hyp(dx, dz), L = this.length;
    let g = Math.atan2(dx, dz) - this.heading;
    while (g > Math.PI) g -= 6.283185;
    while (g < -Math.PI) g += 6.283185;
    this.mira.giro = g;
    this.mira.alza = Math.atan2(this.sys.ctx.camera.globalPosition.y - (o.y + this.height * 0.85), Math.max(1, dist - L * 0.45));
    const puede = (this.state === "look" || (dist < 12 + L * 1.3 && Math.abs(g) < 2.2)) && !this.running;
    if (this.state === "look") { this.mirando = true; return; }
    if (!puede) { this.mirando = false; return; }
    this.tMira -= t;
    if (!this.yaNoto) {
      this.yaNoto = true;
      this.mirando = true;
      this.tMira = 4 + Math.random() * 3;
      if (this.state === "idle") this.timer = Math.max(this.timer, 2.5 + Math.random() * 2);
      if (this.curioso && this.def.herd && this.sys.visitas < 2) this.quiereVer = true;
      return;
    }
    if (this.tMira <= 0) {
      this.mirando = !this.mirando;
      this.tMira = this.mirando ? 3 + Math.random() * 4 : 5 + Math.random() * 9;
    }
  }

  /** Huella, polvo, sonido y temblor en el instante y el lugar exactos en que se posa cada pata. */
  private pisar(v: Variant, dist: number): void {
    const c = v.anim.cur, A = c ? this.andar?.[c.clip.name] : undefined;
    if (!c || !A || c.clip.duration <= 0) return;
    const f = c.time / c.clip.duration, p = this.fasePrev;
    this.fasePrev = f;
    if (p < 0 || p === f) return;
    const sys = this.sys, ctx = sys.ctx, L = this.length;
    if (!sys.fx.ready || dist > 30 + L * 5) return;
    for (const pata of A.patas) {
      const antes = (p - pata.fase + 1) % 1, ahora = (f - pata.fase + 1) % 1;
      if (ahora >= antes) continue;   // todavía no completa su vuelta
      let n = v.pies.get(pata.foot);
      if (n === undefined) { n = (v.model.root.getDescendants(false, (x) => x.name.endsWith(":" + pata.foot))[0] as TransformNode | undefined) ?? null; v.pies.set(pata.foot, n); }
      if (!n) continue;
      n.computeWorldMatrix(true);
      const q = n.getAbsolutePosition(), gy = ctx.terrain.groundY(q.x, q.z);
      if (L >= 1.5) dinoStep(ctx, q.x, gy, q.z, L, this.running, dist);
      if (dist > 26) continue;
      sys.fx.print(q.x, gy, q.z, this.heading, Math.max(0.16, L * 0.062));
      if (L >= 3 && (this.running || Math.random() < 0.5)) sys.fx.dust(q.x, gy, q.z, Math.max(0.3, L * 0.07));
      // Háptica: un golpe corto en el celular cuando un dinosaurio grande pisa cerca (solo Android; no hace nada en otros).
      if (L >= 7 && dist < 14 && now() - ultimaVibra > 450) { ultimaVibra = now(); try { navigator.vibrate?.(Math.min(40, 12 + L)); } catch { /* sin vibración */ } }
    }
  }

  update(t: number): void {
    if (!this.ready || !this.full) return;
    const sys = this.sys, ctx = sys.ctx, o = this.root.position, V = sys.view, L = this.length;
    this.tt += t;
    {
      const dx = o.x - V.x, dz = o.z - V.z, dd = hyp(dx, dz), behind = dx * V.fx + dz * V.fz < -L * 0.7;
      const pad = L * 0.5;
      if (this.low && (this.lodN = (this.lodN + 1) % 8) === 0) {
        this.setLod(this.state === "look" ? false : this.isLow ? dd > LOD_VUELVE + pad : dd > LOD_BAJA + pad);
      }
      // fuera de la pantalla: no se dibuja (con margen) y casi no se anima
      const vis = this.warming || V.sphereVisible(o.x, o.y + this.height * 0.5, o.z, 0.5 * Math.hypot(this.sizeX, this.sizeZ, this.height) + 2.5);
      if (vis !== this.visible) { this.visible = vis; this.body.setEnabled(vis); }
      const step = !vis ? 8 : dd < 26 + pad && !behind ? 1 : dd < 70 + pad && !behind ? 2 : 4;
      this.accDt += t;
      this.skipN++;
      if (step === 1 || this.skipN % step === 0) {
        const v = this.v;
        if (v) {
          v.anim.update(this.accDt);
          v.life?.apply(this.accDt, this.state === "walk", this.running, L, this.mirando ? this.mira : null);
          if (this.state === "walk") this.pisar(v, dd);
        }
        this.accDt = 0;
      }
      if (this.tag) {
        const m = this.tag.mesh;
        m.setEnabled(vis);
        if (vis) {
          m.position.set(o.x, o.y + this.tagH, o.z);
          m.rotation.y = Math.atan2(V.x - o.x, V.z - o.z);
        }
      }
    }
    if (this.gshadow) this.gshadow.rotation.y = this.heading;
    if (this.gcontact) this.gcontact.rotation.y = this.heading;

    {
      const mdx = o.x - this.lpx, mdz = o.z - this.lpz, md = hyp(mdx, mdz);
      this.lpx = o.x;
      this.lpz = o.z;
      if (!this.andar && sys.fx.ready && md > 0.002 && md < 2) {
        const gy = ctx.terrain.groundY(o.x, o.z), ang = Math.atan2(mdx, mdz);
        this.acc += md;
        this.dacc += md;
        if (L >= 2.5 && this.acc > L * 0.45) {
          this.acc = 0;
          this.side = -this.side;
          sys.fx.print(o.x - (mdz / md) * this.side * L * 0.09, gy, o.z + (mdx / md) * this.side * L * 0.09, ang, Math.max(0.35, L * 0.11));
        }
        this.sacc += md;
        if (L >= 1.5 && this.sacc > Math.max(0.8, L * (this.running ? 0.5 : 0.36))) {
          this.sacc = 0;
          dinoStep(ctx, o.x, gy, o.z, L, this.running, hyp(o.x - V.x, o.z - V.z));
        }
        if (L >= 1.5 && this.dacc > Math.max(0.9, L * 0.4) && (this.running || Math.random() < 0.35)) {
          this.dacc = 0;
          sys.fx.dust(o.x, gy, o.z, Math.max(0.5, L * 0.16));
          // Háptica: un golpe corto en el celular cuando un dinosaurio grande pisa cerca (solo Android; no hace nada en otros).
          if (L >= 8 && hyp(o.x - V.x, o.z - V.z) < 14 && now() - ultimaVibra > 450) { ultimaVibra = now(); try { navigator.vibrate?.(Math.min(40, 12 + L)); } catch { /* sin vibración */ } }
        }
      }
    }

    this.atender(t);
    const rp = ctx.rig.position, d = this.def, H = ctx.world.herd, HS = sys.herd;
    if (this.state === "look") {
      // el cuerpo solo gira si el jugador quedó muy atrás; si no, basta con el cuello
      if (Math.abs(this.mira.giro) > 1.2 || Math.abs(this.wy) > 0.05) this.turnTo(Math.abs(this.mira.giro) > 0.9 ? Math.atan2(V.x - o.x, V.z - o.z) : this.heading, t, this.giroMax * 0.7);
      this.timer -= t;
      if (this.timer <= 0) { this.state = "idle"; this.timer = 1.5; this.anim("Idle"); }
    } else if (this.state === "drink") {
      const W = sys.water;
      if (W) this.turnTo(W.fdx !== undefined && W.fdz !== undefined ? Math.atan2(W.fdx, W.fdz) : Math.atan2(W.x - o.x, W.z - o.z), t, this.giroMax * 0.8);
      this.timer -= t;
      if (this.timer <= 0) { this.state = "idle"; this.timer = 1 + Math.random() * 2; this.anim("Idle"); }
    } else if (this.state === "rest") {
      this.timer -= t;
      if (this.timer <= 0) { this.state = "idle"; this.timer = 0.5 + Math.random() * 2; this.anim("Idle"); }
    } else if (this.state === "idle") {
      this.timer -= t;
      if (this.timer <= 0) {
        const a = Math.random() * 6.283, r = Math.random() * d.roam;
        this.tx = this.homeX + Math.cos(a) * r;
        this.tz = this.homeZ + Math.sin(a) * r;
        this.goal = null;
        this.running = false;
        if (d.herd && H) {
          const W = sys.water, n = HS.count, id = d.idx ?? 0;
          if (this.quiereVer) {
            // curiosidad: lo vio, lo miró un rato y se acerca (dos a la vez como máximo)
            this.quiereVer = false;
            this.visitando = true;
            sys.visitas++;
            const b = Math.atan2(o.x - rp.x, o.z - rp.z) + (Math.random() - 0.5) * 0.9, rd = 3 + L * 0.5;
            this.goal = "visit";
            this.tx = rp.x + Math.sin(b) * rd;
            this.tz = rp.z + Math.cos(b) * rd;
          } else if (HS.mode !== "drink" && (id % 3 === 0 || d.young || (id % 4 === 1 && HS.mode === "rest")) && Math.random() < 0.65) {
            const b = Math.random() * 6.283, rd = 3.2 + L * 0.45 + Math.random() * 3;
            this.goal = "visit";
            this.tx = rp.x + Math.cos(b) * rd;
            this.tz = rp.z + Math.sin(b) * rd;
            this.running = !!d.young && Math.random() < 0.4;
          } else if (HS.mode === "drink" && W && this.drankStamp !== HS.stamp) {
            this.goal = "drink";
            if (W.pond) {
              const th = (id - n / 2) * 0.17 + Math.atan2(-W.z + H.center.z, -W.x + H.center.x) + 0.3 * (Math.random() - 0.5);
              this.tx = W.x + Math.cos(th) * (W.rx + 1.3);
              this.tz = W.z + Math.sin(th) * (W.rz + 1.3);
            } else {
              const fdx = W.fdx ?? 0, fdz = W.fdz ?? 0;
              const lat = ((id % 8) - 3.5) * (W.w / 8) + (Math.random() - 0.5) * 2, al = (Math.random() - 0.5) * 5;
              this.tx = W.x - fdz * lat + fdx * al;
              this.tz = W.z + fdx * lat + fdz * al;
            }
            this.running = hyp(o.x - this.tx, o.z - this.tz) > 14 && (!!d.young || L < 8 || Math.random() < 0.4);
          } else if (HS.mode === "drink" || (HS.mode === "rest" && (id * 7 + HS.stamp) % 3 !== 0)) {
            this.goal = "rest";
            this.tx = o.x;
            this.tz = o.z;
          } else {
            const b = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * H.spread;
            this.tx = H.center.x + Math.cos(b) * rr;
            this.tz = H.center.z + Math.sin(b) * rr;
            this.running = (!!d.young && Math.random() < 0.5) || (L < 8 && Math.random() < 0.2);
          }
        }
        if (this.goal === "rest") {
          this.state = "rest";
          this.timer = 9 + Math.random() * 10;
          this.anim(Math.random() < 0.35 ? "Neck_Look" : "Idle");
          return this.settle(t);
        }
        if (!ctx.terrain.terrainOK(this.tx, this.tz)) { this.tx = this.homeX; this.tz = this.homeZ; }
        this.state = "walk";
        this.tSale = this.tt;
        this.fasePrev = -1;
        this.anim(this.running ? "Run" : "Walk", 0.35 + L * 0.03);
      }
    } else if (this.state === "walk") {
      const dx = this.tx - o.x, dz = this.tz - o.z, dist = hyp(dx, dz);
      const G = GAIT[d.id] ?? { walk: 0.1, run: 0.3 };
      // paso con ritmo irregular: cada individuo oscila lento (±7 %) alrededor de su velocidad propia
      const sv = this.speedVar * (1 + 0.07 * Math.sin(this.tt * 0.8 + this.phase) + 0.03 * Math.sin(this.tt * 2.3 + this.phase * 3));
      const A = this.andar?.[this.running ? "Run" : "Walk"];
      const base = A ? A.vel * this.escala * this.ritmo : L * (this.running ? G.run : G.walk);   // m/s con la animación a velocidad 1
      const rGiro = base / this.giroMax;   // radio de la curva: no puede alcanzar un punto que quede dentro
      const llega = this.andar ? Math.max(0.35, L * 0.12) : 0.25;
      if (dist < llega || (this.goal === "drink" && dist < 0.9) || (dist < rGiro * 1.3 && this.angDiff > 0.9 && this.tt - this.tSale > 3)) {
        this.soltarVisita();
        if (this.goal === "drink") {
          this.state = "drink";
          this.timer = 7 + Math.random() * 7;
          this.drankStamp = HS.stamp;
          this.anim("Neck_Look");
        } else {
          if (this.goal === "visit") { this.mirando = true; this.tMira = 5 + Math.random() * 4; }
          this.state = "idle";
          this.timer = 3 + Math.random() * 5;
          this.anim("Idle");
        }
        this.running = false;
      } else {
        this.turnTo(Math.atan2(dx, dz), t, this.giroMax * (this.running ? 1.4 : 1));
        // arranca y frena con inercia (más lento cuanto más grande) y afloja el paso en las curvas cerradas
        const meta = base * sv * (this.angDiff < 0.5 ? 1 : Math.max(0.45, 1.15 - this.angDiff * 0.35)) * (this.goal === "flee" ? 1 : Math.min(1, 0.3 + dist / (1 + L * 0.35)));
        const ac = (base / (0.45 + L * 0.11)) * t;
        this.spd += Math.max(-ac * 1.6, Math.min(ac, meta - this.spd));
        const speed = this.spd;
        const nx = o.x + Math.sin(this.heading) * speed * t, nz = o.z + Math.cos(this.heading) * speed * t, lim = L * 0.5 + 1.3;
        const dn = hyp(nx - rp.x, nz - rp.z);
        if (dn < lim && dn < hyp(o.x - rp.x, o.z - rp.z)) {
          // no se mete en el jugador
          this.state = "idle";
          this.timer = 2 + Math.random() * 3;
          this.anim("Neck_Look");
          this.running = false;
          this.mirando = true;
          this.tMira = 4;
          this.soltarVisita();
          return this.settle(t);
        }
        o.x = nx;
        o.z = nz;
        const c = this.cur;
        if (c) c.timeScale = A ? (speed / base) * this.ritmo : (speed / base) * (!this.running && G.walkRev ? -1 : 1);
      }
    }
    if (this.state !== "walk") { this.spd = Math.max(0, this.spd - t * 2); if (this.state !== "look" && this.state !== "drink") this.wy *= Math.max(0, 1 - t * 4); }
    this.settle(t);
  }

  /** Si forma parte de la manada que deambula (los ejemplares de ficha no se mueven). */
  get roams(): boolean { return !!this.def.herd && this.ready; }

  /**
   * Casco de seguridad de la cámara: si el ojo (x, y, z) queda dentro del cuerpo ensanchado `m` metros, devuelve el empuje
   * horizontal [dx, dz] que lo saca por el borde más cercano; null si está fuera. Así la cabeza o el cuello jamás
   * atraviesan la pantalla y no se ve el interior del modelo. El cuerpo se aproxima por una elipse orientada según su rumbo.
   */
  pushOut(x: number, y: number, z: number, m: number): [number, number] | null {
    if (!this.ready || !this.full) return null;
    const o = this.root.position;
    if (y > o.y + this.height + 0.35) return null;   // ojo por encima del lomo: nada que atravesar
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const dx = x - o.x, dz = z - o.z;
    const u = dx * fx + dz * fz, v = dx * fz - dz * fx;
    const A = Math.max(this.sizeX, this.sizeZ) * 0.54 + m, B = Math.min(this.sizeX, this.sizeZ) * 0.54 + m;
    const k = (u / A) * (u / A) + (v / B) * (v / B);
    if (k >= 1) return null;
    let u2: number, v2: number;
    if (k < 1e-6) { u2 = A; v2 = 0; }
    else { const s = 1 / Math.sqrt(k); u2 = u * s; v2 = v * s; }
    return [(u2 - u) * fx + (v2 - v) * fz, (u2 - u) * fz - (v2 - v) * fx];
  }

  /** Desplazamiento suave para separarlo de otro dinosaurio (no entra en agua/terreno inválido). */
  nudge(dx: number, dz: number): void {
    const o = this.root.position, ter = this.sys.ctx.terrain;
    const nx = o.x + dx, nz = o.z + dz;
    if (ter.ready && !ter.terrainOK(nx, nz)) return;
    o.x = nx;
    o.z = nz;
  }

  /** Estampida breve: corre alejándose del jugador unos metros y después retoma su vida. */
  stampede(px: number, pz: number): void {
    if (!this.ready || this.state === "look") return;
    const ctx = this.sys.ctx, o = this.root.position;
    let dx = o.x - px, dz = o.z - pz;
    const l = hyp(dx, dz) || 1;
    dx /= l; dz /= l;
    const a = (Math.random() - 0.5) * 0.9, c = Math.cos(a), s = Math.sin(a), run = 26 + Math.random() * 16;
    let tx = o.x + (dx * c - dz * s) * run, tz = o.z + (dx * s + dz * c) * run;
    if (!ctx.terrain.terrainOK(tx, tz)) { tx = this.homeX; tz = this.homeZ; }
    this.tx = tx;
    this.tz = tz;
    this.goal = "flee";
    this.running = true;
    this.state = "walk";
    this.tSale = this.tt;
    this.fasePrev = -1;
    this.soltarVisita();
    this.anim("Run");
    if (Math.random() < 0.4) this.roar(1.2);
  }

  /** Apoya en el suelo siguiendo la pendiente y orienta el cuerpo. */
  private settle(t: number): void {
    const ctx = this.sys.ctx, o = this.root.position, L = this.length;
    if (ctx.terrain.ready) {
      const hx = Math.sin(this.heading), hz = Math.cos(this.heading), r = L * 0.3, X = o.x, Z = o.z;
      const gF = ctx.terrain.groundY(X + hx * r, Z + hz * r), gB = ctx.terrain.groundY(X - hx * r, Z - hz * r), gC = ctx.terrain.groundY(X, Z);
      const gy = Math.min(gC, gF, gB);
      this.yS = this.yS === undefined ? gy : this.yS + (gy - this.yS) * Math.min(1, t * 9);
      let off = 0;
      const c = this.cur, cv = c && this.curves ? this.curves[c.clip.name] : undefined;
      if (c && cv && c.clip.duration > 0) {
        const du = c.clip.duration, ph = (((c.time % du) + du) % du) / du * cv.length, i0 = Math.floor(ph) % cv.length, i1 = (i0 + 1) % cv.length, f = ph - Math.floor(ph);
        off = -(cv[i0] + (cv[i1] - cv[i0]) * f);
      }
      this.offS += (off - this.offS) * Math.min(1, t * 14);
      o.y = this.yS + this.offS - (this.id === "gonkoken" ? L * 0.012 : 0);
      const sl = Math.max(-0.3, Math.min(0.3, Math.atan2(gF - gB, 2 * r))) * 0.8;
      this.pitch += (sl - this.pitch) * Math.min(1, t * 5);
      this.ax.set(hz, 0, -hx);
      Quaternion.RotationAxisToRef(this.ax, -this.pitch, this.root.rotationQuaternion as Quaternion);
    }
    this.body.rotation.y = this.heading + this.base;
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.soltarVisita();
    this.tag?.dispose();
    this.full?.model.dispose();
    this.low?.model.dispose();
    this.root.dispose(false, false);
  }
}
