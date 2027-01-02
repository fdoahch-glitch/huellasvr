import { Matrix, Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import type { Model } from "./models";

/* Capa de "vida" procedural sobre las animaciones del rig (cuello, cabeza, mandíbula, cola).
   Es aditiva y muy barata: unas pocas rotaciones por cuadro animado, sin tocar la GPU.
   Respiración, tail sway al estar quieto, miradas de cabeza, mandíbula al bramar y paso con ritmo irregular. */

interface Bone {
  node: TransformNode;
  axis: Vector3; // eje (en el marco del padre) de la rotación a aplicar
  /** +1 si un giro positivo sube la punta hacia delante, -1 si la baja. */
  up: number;
  axis2: Vector3 | null; // eje secundario (solo la cabeza: giro lateral)
  w: number; // peso a lo largo de la cadena
  lastOut: Quaternion | null;
  lastDelta: Quaternion | null;
}

/** Hacia dónde está el jugador respecto del cuerpo: giro (rad, hacia la izquierda +) y altura (rad). */
export interface Mira { giro: number; alza: number }

const UP = new Vector3(0, 1, 0);
const q1 = new Quaternion();
const q2 = new Quaternion();
const q3 = new Quaternion();
const M = new Matrix();

function depth(n: TransformNode): number {
  let d = 0;
  for (let p = n.parent; p; p = p.parent) d++;
  return d;
}

function find(root: TransformNode, re: RegExp): TransformNode[] {
  return root.getDescendants(false, (n) => re.test(n.name)) as TransformNode[];
}

/** Eje del marco del padre que corresponde al eje del mundo `a` (el modelo está en pose de reposo al crearse). */
function parentAxis(n: TransformNode, a: Vector3): Vector3 {
  const p = n.parent as TransformNode | null;
  const out = new Vector3();
  if (p && p.computeWorldMatrix) {
    p.computeWorldMatrix(true).invertToRef(M);
    Vector3.TransformNormalToRef(a, M, out);
    out.normalize();
  } else out.copyFrom(a);
  return out;
}

/** Prueba con la geometría real qué signo de giro sube la punta (un punto hacia `fwd`) de este hueso. */
function upSign(b: Bone, fwd: Vector3): number {
  const p = b.node.parent as TransformNode | null;
  if (!p) return 1;
  const w = p.computeWorldMatrix(true);
  w.invertToRef(M);
  const fl = Vector3.TransformNormal(fwd, M);
  Quaternion.RotationAxisToRef(b.axis, 0.3, q1);
  const r = new Vector3();
  fl.rotateByQuaternionToRef(q1, r);
  const wr = Vector3.TransformNormal(r, w);
  return wr.y > 0 ? 1 : -1;
}

export class Life {
  private tail: Bone[] = [];
  private neck: Bone[] = [];
  private head: Bone | null = null;
  private jaw: Bone | null = null;
  private t = Math.random() * 100;
  private calm = 1;
  private glance = 0;
  private glanceTo = 0;
  private glanceT = 3 + Math.random() * 4;
  private roarT = 0;
  readonly ok: boolean;

  /** `phase` y `vigor` diferencian a cada individuo. */
  constructor(model: Model, private phase: number, private vigor: number) {
    const root = model.root;
    root.computeWorldMatrix(true);
    const mk = (n: TransformNode, a: Vector3, w: number): Bone => ({ node: n, axis: parentAxis(n, a), axis2: null, up: 1, w, lastOut: null, lastDelta: null });
    const byDepth = (l: TransformNode[]): TransformNode[] => l.sort((a, b) => depth(a) - depth(b));
    const tail = byDepth(find(root, /Cola_\d+$/));
    tail.forEach((n, i) => this.tail.push(mk(n, UP, (0.35 + 0.65 * ((i + 1) / tail.length)) / tail.length)));
    const neck = byDepth(find(root, /Cuello_\d+$/));
    const head = find(root, /Cabeza$/)[0];
    const jaw = find(root, /Mandibula$/)[0];
    // eje lateral del cuello: perpendicular a la dirección base→cabeza y a la vertical
    let side = new Vector3(1, 0, 0);
    if (neck[0] && head) {
      const a = neck[0].getAbsolutePosition(), b = head.getAbsolutePosition();
      const f = new Vector3(b.x - a.x, 0, b.z - a.z);
      if (f.lengthSquared() > 1e-8) side = Vector3.Cross(UP, f.normalize()).normalize();
    }
    neck.forEach((n, i) => this.neck.push(mk(n, side, 1 / neck.length + i * 0.0)));
    for (const b of this.neck) b.axis2 = parentAxis(b.node, UP);
    // sentido hacia delante del animal (base del cuello → cabeza), para saber qué signo sube o baja la punta
    const fwd = new Vector3(-side.z, 0, side.x);
    if (head) { this.head = mk(head, side, 1); this.head.axis2 = parentAxis(head, UP); this.head.up = upSign(this.head, fwd); }
    if (jaw) { this.jaw = mk(jaw, side, 1); this.jaw.up = upSign(this.jaw, fwd); }
    this.ok = this.tail.length + this.neck.length > 0;
  }

  /** Inicia el bramido: mandíbula abierta y cabeza algo levantada durante `s` segundos. */
  roar(s: number): void { this.roarT = s; this.rt = s; }
  private rt = 1;
  private mK = 0;
  private mY = 0;
  private mP = 0;

  private rot(b: Bone, ang: number, ang2 = 0): void {
    const q = b.node.rotationQuaternion;
    if (!q) return;
    // deshace lo aplicado antes si la animación no lo sobrescribió (huesos sin pista)
    if (b.lastOut && b.lastDelta && q.x === b.lastOut.x && q.y === b.lastOut.y && q.z === b.lastOut.z && q.w === b.lastOut.w) {
      b.lastDelta.conjugateToRef(q2);
      q2.multiplyToRef(q, q);
    }
    Quaternion.RotationAxisToRef(b.axis, ang, q1);
    if (ang2 !== 0 && b.axis2) { Quaternion.RotationAxisToRef(b.axis2, ang2, q3); q3.multiplyToRef(q1, q1); }
    q1.multiplyToRef(q, q); // delta en el marco del padre
    (b.lastOut ??= new Quaternion()).copyFrom(q);
    (b.lastDelta ??= new Quaternion()).copyFrom(q1);
  }

  /** Aplica la capa. `dt`: segundos desde la última aplicación; `moving`: caminando/corriendo; `size`: largo (m). */
  apply(dt: number, moving: boolean, running: boolean, size: number, mira: Mira | null = null): void {
    this.t += dt;
    const t = this.t, ph = this.phase, vg = this.vigor;
    // 1 quieto → 0 en marcha (suave)
    this.calm += ((moving ? 0 : 1) - this.calm) * Math.min(1, dt * 2.5);
    const calm = this.calm;
    // más grande = más lento (ritmo ∝ 1/√largo)
    const hz = 0.7 / Math.sqrt(Math.max(2, size) / 2);
    // cola: ondulación que viaja hasta la punta; más amplia quieto, algo de vaivén caminando
    const tailAmp = (0.16 + 0.34 * calm) * (running ? 0.6 : 1) * vg;
    const nT = this.tail.length;
    for (let i = 0; i < nT; i++) {
      const b = this.tail[i];
      this.rot(b, tailAmp * b.w * 2.2 * Math.sin(t * hz * 2.2 + ph - i * 0.55) + 0.03 * b.w * Math.sin(t * 0.37 + ph * 2));
    }
    // respiración: cuello sube y baja lento; se acelera un poco al correr
    const br = Math.sin(t * (running ? 2.6 : 1.1 * (0.8 + vg * 0.2)) + ph);
    const nN = this.neck.length;
    // mirar al jugador: el cuello reparte el giro entre sus huesos y la cabeza pone el resto; lento en los grandes
    const vel = Math.min(1, dt * (4.2 / Math.sqrt(Math.max(1.5, size))));
    this.mK += ((mira ? 1 : 0) - this.mK) * vel;
    if (mira) { this.mY += (Math.max(-1.25, Math.min(1.25, mira.giro)) - this.mY) * vel; this.mP += (Math.max(-0.35, Math.min(0.4, mira.alza)) - this.mP) * vel; }
    const giro = this.mY * this.mK;
    for (let i = 0; i < nN; i++) this.rot(this.neck[i], 0.022 * br * this.neck[i].w * 1.3 * (0.7 + 0.3 * calm), giro * 0.72 / nN);
    // cabeza: miradas ocasionales a los lados cuando está quieta
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      this.glanceT = 3 + Math.random() * 6;
      this.glanceTo = Math.random() < 0.3 ? 0 : (Math.random() - 0.5) * 0.9;
    }
    this.glance += ((moving || mira ? 0 : this.glanceTo) - this.glance) * Math.min(1, dt * 1.6);
    // bramido: la cabeza se alza y la mandíbula se abre
    let pitch = 0;
    let jawOpen = 0.02 + 0.02 * Math.max(0, br);
    if (this.roarT > 0) {
      this.roarT -= dt;
      const k = Math.sin(Math.min(1, Math.max(0, 1 - this.roarT / this.rt)) * Math.PI);
      jawOpen = 0.02 + 0.45 * Math.min(1, k * 1.8);
      pitch = 0.22 * k;
    }
    if (this.head) this.rot(this.head, (pitch + this.mP * this.mK * 0.8) * this.head.up, this.glance * 0.9 + giro * (nN ? 0.28 : 0.6));
    if (this.jaw) this.rot(this.jaw, -jawOpen * this.jaw.up);
  }
}

