import { Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import { applyClip, type Clip, type Model, type Track } from "./models";

/* ================= Caminata con las patas fijas al suelo =================
   Los clips "Walk" y "Run" que traen los modelos mueven las patas apoyadas a velocidades distintas entre sí, así que alguna siempre resbala.
   Aquí se rehacen UNA vez por especie, al cargar (CPU), y quedan guardados como pistas de animación normales:
   - el tronco, el cuello y la cola conservan la animación original;
   - cada pata sigue un recorrido calculado: mientras está apoyada retrocede en línea recta a la velocidad exacta con que avanza el cuerpo
     (por eso no resbala), y en el aire describe un arco. Muslo y pierna se resuelven con cinemática inversa de dos huesos;
   - los cuadrúpedos caminan en secuencia lateral (pata trasera, delantera del mismo lado, y luego el otro lado), como un elefante.
   Duración del paso: proporcional a la raíz del largo de la pata (péndulo), así el animal grande camina más lento sin ajustes a mano.
   Costo de GPU: ninguno. ?andar=0 vuelve a los clips originales. */

export interface Pata { foot: string; fase: number; lado: number; }
export interface Andar {
  /** Avance del cuerpo por segundo con timeScale 1, en unidades del modelo. */
  vel: number;
  /** Fracción del ciclo en que cada pata está apoyada. */
  apoyo: number;
  patas: Pata[];
}

interface Nodo { n: TransformNode; p: number; lp: Vector3; lq: Quaternion; ls: Vector3; wp: Vector3; wq: Quaternion }
interface Hueso { a: number; b: number; c: number; punta: number; medio: number; fijo: Quaternion | null; A0: Vector3; qc: Quaternion; fase: number; lado: number; polo: number; la: number; lb: number }

const N = 32;   // muestras por ciclo
const q1 = new Quaternion(), q2 = new Quaternion();

/** Giro más corto que lleva `a` hasta `b`. */
function arco(a: Vector3, b: Vector3): Quaternion {
  const u = a.normalizeToNew(), v = b.normalizeToNew(), d = Vector3.Dot(u, v);
  if (d > 0.999999) return Quaternion.Identity();
  const c = Vector3.Cross(u, v);
  return new Quaternion(c.x, c.y, c.z, 1 + d).normalize();
}

/** Recorrido del pie en el eje de avance: -1..1 (1 = adelante) y altura 0..1, según la fase propia de la pata (0 = momento en que pisa). */
function recorrido(f: number, apoyo: number): [number, number] {
  if (f < apoyo) return [1 - (2 * f) / apoyo, 0];
  const s = (f - apoyo) / (1 - apoyo), m = (-2 / apoyo) * (1 - apoyo);   // pendiente igual a la del apoyo en ambos extremos: el pie se posa sin golpe
  const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = 1 - h00, h11 = s ** 3 - s * s;
  return [-h00 + h10 * m + h01 + h11 * m, Math.sin(Math.PI * s) ** 1.5];
}

/**
 * Rehace "Walk" y "Run". `adelante`: dirección de avance en el espacio de `model.root`. El modelo debe estar en su pose de reposo.
 * `metros`: metros del juego por unidad del modelo para un adulto (para la duración del paso). Devuelve null si el esqueleto no sirve.
 */
/** Cadera, rodilla, tobillo y punta del pie (y articulación intermedia, si hay que enderezarla) de cada pata, según el esqueleto de cada modelo: traseras izq./der. y delanteras izq./der.
    `erguido`: patas de columna, con el paso más corto para no agacharse. `planta`: el hueso de la punta de las patas traseras está justo en la planta, y es lo que se apoya en el suelo (no el tobillo). */
const PATAS: Record<string, { raiz: RegExp; h: string[][]; erguido?: boolean; planta?: boolean }> = {
  arackar: { raiz: /(^|:)Bone_000$/, erguido: true, h: [["Bone_014", "Bone_013", "Bone_012", "Bone_010"], ["Bone_019", "Bone_018", "Bone_017", "Bone_015"], ["Bone_024", "Bone_023", "Bone_022", "Bone_020", "Bone_021"], ["Bone_029", "Bone_028", "Bone_027", "Bone_025", "Bone_026"]] },
  stegouros: { raiz: /(^|:)Root$/, h: [["bone_22", "1_Left_Limb_0", "1_Left_Limb_1", "1_Left_Limb_2"], ["bone_18", "1_Right_Limb_0", "1_Right_Limb_1", "1_Right_Limb_2"], ["0_Left_Limb_0", "0_Left_Limb_1", "0_Left_Limb_2", "0_Left_Limb_3"], ["0_Right_Limb_0", "0_Right_Limb_1", "0_Right_Limb_2", "0_Right_Limb_3"]] },
  // El esqueleto del Atacamatitan vino puesto al revés: "Thigh/Calf" son sus patas DELANTERAS (bajo el cuello) y "Upperarm/Forearm" las traseras (bajo la cola)
  atacamatitan: { raiz: /BoneRoot$/, erguido: true, h: [["L_Upperarm", "L_Forearm", "L_Hand", "L_Mid2"], ["R_Upperarm", "R_Forearm", "R_Hand", "R_Mid2"], ["L_Thigh", "L_Calf", "L_Foot", "L_ToeBase"], ["R_Thigh", "R_Calf", "R_Foot", "R_ToeBase"]] },
  // gonkoken y chilesaurus comparten nombres
  gonkoken: { raiz: /BoneRoot$/, erguido: true, planta: true, h: [["L_Thigh", "L_Calf", "L_Foot", "L_ToeBase"], ["R_Thigh", "R_Calf", "R_Foot", "R_ToeBase"], ["L_Upperarm", "L_Forearm", "L_Hand", "L_Mid2"], ["R_Upperarm", "R_Forearm", "R_Hand", "R_Mid2"]] },
  comun: { raiz: /BoneRoot$/, h: [["L_Thigh", "L_Calf", "L_Foot", "L_ToeBase"], ["R_Thigh", "R_Calf", "R_Foot", "R_ToeBase"], ["L_Upperarm", "L_Forearm", "L_Hand", "L_Mid2"], ["R_Upperarm", "R_Forearm", "R_Hand", "R_Mid2"]] }
};

function calcular(file: string, model: Model, adelante: Vector3, metros: number): Record<string, Andar> | null {
  if (new URLSearchParams(location.search).get("andar") === "0") return null;
  const def = PATAS[Object.keys(PATAS).find((k) => file.includes(k)) ?? "comun"];
  const orig = model.clips.get("Walk");
  const raiz = model.root.getDescendants(false, (n) => def.raiz.test(n.name))[0] as TransformNode | undefined;
  if (!orig || !raiz || !raiz.parent) return null;
  const marco = raiz.parent as TransformNode;

  const nodos: Nodo[] = [], ind = new Map<TransformNode, number>();
  const sumar = (n: TransformNode, p: number): void => {
    const i = nodos.length;
    ind.set(n, i);
    nodos.push({ n, p, lp: new Vector3(), lq: new Quaternion(), ls: new Vector3(1, 1, 1), wp: new Vector3(), wq: new Quaternion() });
    for (const h of n.getChildren((x) => x instanceof TransformNode) as TransformNode[]) sumar(h, i);
  };
  sumar(raiz, -1);
  const leer = (): void => { for (const k of nodos) { k.lp.copyFrom(k.n.position); if (k.n.rotationQuaternion) k.lq.copyFrom(k.n.rotationQuaternion); else Quaternion.FromEulerVectorToRef(k.n.rotation, k.lq); } };
  const mundo = (desde = 0): void => {
    for (let i = desde; i < nodos.length; i++) {
      const k = nodos[i], p = k.p < 0 ? null : nodos[k.p];
      if (!p) { k.wp.copyFrom(k.lp); k.wq.copyFrom(k.lq); continue; }
      k.lp.rotateByQuaternionToRef(p.wq, k.wp); k.wp.addInPlace(p.wp);
      p.wq.multiplyToRef(k.lq, k.wq);
    }
  };
  const busca = (s: string): number => nodos.findIndex((k) => k.n.name.endsWith(":" + s) || k.n.name === s);

  // ejes de avance y vertical dentro del marco del esqueleto
  model.root.computeWorldMatrix(true);
  const inv = marco.computeWorldMatrix(true).clone().invert(), deRaiz = model.root.getWorldMatrix();
  const aMarco = (v: Vector3): Vector3 => Vector3.TransformNormal(Vector3.TransformNormal(v, deRaiz), inv).normalize();
  const F = aMarco(adelante), U = aMarco(Vector3.Up());
  const unidad = Vector3.TransformNormal(F, marco.getWorldMatrix()).length() / Math.max(1e-9, Vector3.TransformNormal(adelante, deRaiz).length());   // unidades del modelo por unidad del marco

  leer(); mundo();
  const alto = (i: number): number => Vector3.Dot(nodos[i].wp, U);
  const cuatro = !/chilesaurus/.test(file);   // el Chilesaurus camina en dos patas
  const ids = (cuatro ? def.h : def.h.slice(0, 2)).map((l) => l.map(busca));
  if (ids.some((l) => l.some((i) => i < 0))) return null;
  const S = Vector3.Cross(U, F);   // costado
  const mk = ([a, b, c, punta, medio]: number[], fase: number, polo: number): Hueso => ({
    a, b, c, punta, medio: medio ?? -1, fijo: null, fase, polo, A0: nodos[c].wp.clone(), qc: nodos[c].wq.clone(), lado: Math.sign(Vector3.Dot(nodos[c].wp, S)) || 1,
    la: Vector3.Distance(nodos[a].wp, nodos[b].wp), lb: Vector3.Distance(nodos[b].wp, nodos[c].wp)
  });
  const caminar: number[] = [0, 0.5, 0.25, 0.75], correr: number[] = [0, 0.5, 0.5, 0];   // trasera izq., trasera der., delantera izq., delantera der.
  const mkPatas = (f: number[]): Hueso[] => {
    return ids.map((l, i) => mk(l, f[i], i < 2 ? 1 : -1));
  };
  // el pie apoyado queda bajo su cadera/hombro: si el modelo se esculpió con las patas abiertas a mitad de paso, se centra
  const reposo = new Map<number, { A: Vector3; H: Vector3; q: Quaternion; fijo: Quaternion | null }>();
  {
    const l = mkPatas(caminar);
    for (let k = 0; k + 1 < l.length; k += 2) {
      // algunos modelos se esculpieron con una pata en el aire: esa copia, en espejo, la altura y la posición del pie de su compañera
      const [p, r] = alto(l[k].punta) > alto(l[k + 1].punta) ? [l[k], l[k + 1]] : [l[k + 1], l[k]], dif = alto(p.punta) - alto(r.punta), esp = (v: Vector3): Vector3 => v.subtract(S.scale(2 * Vector3.Dot(v, S)));
      if (dif > (p.la + p.lb) * 0.1) {
        const W = (i: number): Vector3 => nodos[i].wp, sig = p.medio >= 0 ? p.medio : p.punta, sigR = r.medio >= 0 ? r.medio : r.punta;
        const g = arco(W(sig).subtract(W(p.c)), esp(W(sigR).subtract(W(r.c))));
        p.qc = g.multiply(p.qc);
        const gira = (v: Vector3, k: Quaternion): Vector3 => v.rotateByQuaternionToRef(k, new Vector3());
        let pie = gira(W(p.punta).subtract(W(p.c)), g);
        if (p.medio >= 0) {
          const g2 = arco(gira(W(p.punta).subtract(W(p.medio)), g), esp(W(r.punta).subtract(W(r.medio))));
          p.fijo = Quaternion.Inverse(p.qc).multiply(g2.multiply(g).multiply(nodos[p.medio].wq));
          pie = gira(W(p.medio).subtract(W(p.c)), g).add(gira(W(p.punta).subtract(W(p.medio)), g2.multiply(g)));
        }
        p.A0.addInPlace(U.scale(alto(r.punta) - Vector3.Dot(pie, U) - alto(p.c)));
      } else if (def.planta && k === 0) { for (const x of [p, r]) x.A0.addInPlace(U.scale(alto(r.punta) - alto(x.punta))); }
      else { const m = (alto(r.c) + alto(p.c)) / 2; for (const x of [p, r]) x.A0.addInPlace(U.scale(m - alto(x.c))); }
    }
    for (const p of l) reposo.set(p.c, { A: p.A0, H: nodos[p.a].wp.clone(), q: p.qc, fijo: p.fijo });
  }

  const hacer = (nombre: string, fases: number[], apoyo: number, zancada: number, ritmo: number, alza: number, quieto = false): Andar => {
    const patas = mkPatas(fases);
    for (const p of patas) {
      const r = reposo.get(p.c)!, dx = Vector3.Dot(r.A.subtract(r.H), F);
      p.qc = r.q;
      p.fijo = r.fijo;
      p.A0 = r.A.subtract(F.scale(dx * 0.75));
    }
    const largo = (patas[0].la + patas[0].lb + patas[1].la + patas[1].lb) / 2;
    const paso = largo * zancada;                                             // recorrido del pie apoyado
    const clip = model.clips.get(nombre) ?? orig;
    const T = quieto ? clip.duration : 2 * Math.PI * Math.sqrt((largo * unidad * metros) / 9.81) * ritmo;   // s

    // ¿en qué punto del clip original pisa la trasera izquierda? Así el vaivén del tronco queda acompasado con las patas nuevas.
    let mejor = -1e9, desf = 0;
    for (let i = 0; i < N && !quieto; i++) {
      applyClip(clip, (clip.duration * i) / N, 1); leer(); mundo();
      const x = Vector3.Dot(nodos[patas[0].c].wp.subtract(nodos[patas[0].a].wp), F);
      if (x > mejor) { mejor = x; desf = i / N; }
    }
    // huesos que no son de las patas: se muestrean tal cual; los de las patas se recalculan
    const dePata = new Set<number>();
    for (const p of patas) for (const i of [p.a, p.b, p.c, ...(p.fijo ? [p.medio] : [])]) dePata.add(i);
    const conPista = nodos.map((k, i) => ({ k, i })).filter(({ k, i }) => dePata.has(i) || clip.tracks.some((t) => t.target === k.n && t.prop === 1));
    const rot = new Map<number, Float32Array>();
    for (const { i } of conPista) rot.set(i, new Float32Array((N + 1) * 4));
    const pr = new Float32Array((N + 1) * 3);

    // cuánto hay que bajar el cuerpo para que la pata alcance los extremos del paso
    let baja = 0;
    for (const p of patas) {
      const H = reposo.get(p.c)!.H, L = (p.la + p.lb) * 0.985, v = Vector3.Dot(H.subtract(p.A0), U), x = paso / 2 + Math.abs(Vector3.Dot(p.A0.subtract(H), F));
      const lat = Math.abs(Vector3.Dot(p.A0.subtract(H), S)), max = Math.sqrt(Math.max(0, L * L - x * x - lat * lat));
      baja = Math.max(baja, v - max);
    }
    baja = Math.min(baja, largo * (def.erguido ? 0.07 : 0.14));

    for (let j = 0; j <= N; j++) {
      const f = (j % N) / N;
      applyClip(clip, clip.duration * ((f + desf) % 1), 1);
      leer(); mundo();
      // altura del cuerpo: la de reposo menos lo que haya que bajar, con un leve sube y baja de dos tiempos por ciclo
      const hv = Vector3.Dot(nodos[patas[0].a].wp.add(nodos[patas[1].a].wp), U) / 2, h0 = Vector3.Dot(reposo.get(patas[0].c)!.H.add(reposo.get(patas[1].c)!.H), U) / 2;
      const hx = Vector3.Dot(nodos[patas[0].a].wp.add(nodos[patas[1].a].wp), F) / 2, x0 = Vector3.Dot(reposo.get(patas[0].c)!.H.add(reposo.get(patas[1].c)!.H), F) / 2;
      const meta = quieto ? Math.min(h0, hv) - largo * 0.01 : h0 - baja - largo * 0.012 * (1 + Math.cos(4 * Math.PI * f));
      nodos[0].lp.addInPlace(U.scale(meta - hv)).addInPlace(F.scale(x0 - hx));
      mundo();
      for (const p of patas) {
        const a = nodos[p.a], b = nodos[p.b], c = nodos[p.c];
        const fp = (f - p.fase + 1) % 1, [x, y] = quieto ? [0, 0] : recorrido(fp, apoyo);
        const meta3 = p.A0.add(F.scale((x * paso) / 2)).addInPlace(U.scale(y * largo * alza));
        // dos huesos: rodilla en el plano de la pata, hacia adelante (trasera) o hacia atrás (codo)
        const HA = meta3.subtract(a.wp), lim = (p.la + p.lb) * 0.998;
        const d = Math.min(lim, Math.max(Math.abs(p.la - p.lb) * 1.02, HA.length()));
        const dir = HA.normalizeToNew();
        const polo = F.scale(p.polo), pp = polo.subtract(dir.scale(Vector3.Dot(polo, dir))).normalize();
        const ca = Math.min(1, Math.max(-1, (p.la * p.la + d * d - p.lb * p.lb) / (2 * p.la * d))), sa = Math.sqrt(1 - ca * ca);
        const K = a.wp.add(dir.scale(p.la * ca)).addInPlace(pp.scale(p.la * sa)), A = a.wp.add(dir.scale(d));
        const gira = (i: number, desde: Vector3, hacia: Vector3): void => {
          const k = nodos[i], g = arco(desde, hacia), W = g.multiply(k.wq);
          const pq = k.p < 0 ? Quaternion.Identity() : nodos[k.p].wq;
          Quaternion.InverseToRef(pq, q1); q1.multiplyToRef(W, k.lq); k.lq.normalize();
          mundo(i);
        };
        gira(p.a, b.wp.subtract(a.wp), K.subtract(a.wp));
        gira(p.b, c.wp.subtract(b.wp), A.subtract(b.wp));
        // planta: plana mientras apoya; al despegar cuelga de la punta y al posarse vuelve a plana
        const s = quieto ? 0 : fp < apoyo ? Math.max(0, (fp - apoyo * 0.82) / (apoyo * 0.18)) * 0.25 : Math.sin(Math.min(1, ((fp - apoyo) / (1 - apoyo)) * 1.15) * Math.PI) * 0.55 + 0.25 * Math.max(0, 1 - ((fp - apoyo) / (1 - apoyo)) * 3);
        Quaternion.RotationAxisToRef(S, s * 0.9, q2);
        const Wc = q2.multiply(p.qc);
        Quaternion.InverseToRef(nodos[c.p].wq, q1); q1.multiplyToRef(Wc, c.lq); c.lq.normalize();
        if (p.fijo) nodos[p.medio].lq.copyFrom(p.fijo);
        mundo(p.c);
      }
      for (const { k, i } of conPista) {
        const r = rot.get(i)!, o = j * 4;
        let { x, y, z, w } = k.lq;
        if (j && x * r[o - 4] + y * r[o - 3] + z * r[o - 2] + w * r[o - 1] < 0) { x = -x; y = -y; z = -z; w = -w; }   // mismo hemisferio: interpolación corta
        r[o] = x; r[o + 1] = y; r[o + 2] = z; r[o + 3] = w;
      }
      pr[j * 3] = nodos[0].lp.x; pr[j * 3 + 1] = nodos[0].lp.y; pr[j * 3 + 2] = nodos[0].lp.z;
    }
    const tracks: Track[] = conPista.map(({ k, i }) => ({ target: k.n, prop: 1, anim: null, keys: rot.get(i)!, n: N }));
    tracks.push({ target: raiz, prop: 0, anim: null, keys: pr, n: N });
    const nuevo: Clip = { name: nombre, duration: T, fps: 30, start: 0, tracks };
    model.clips.set(nombre, nuevo);
    return {
      vel: (paso * unidad) / (apoyo * T), apoyo,
      patas: patas.map((p) => ({ foot: nodos[p.c].n.name.split(":").pop() ?? "", fase: p.fase, lado: p.lado }))
    };
  };

  // pose de reposo para volver a ella al terminar
  const pose = nodos.map((k) => ({ p: k.n.position.clone(), q: k.n.rotationQuaternion?.clone() ?? null }));
  try {
    const walk = hacer("Walk", caminar, cuatro ? 0.7 : 0.62, cuatro ? (def.erguido ? 0.56 : 0.74) : 0.85, cuatro ? 0.86 : 0.7, 0.13);
    nodos.forEach((k, i) => { k.n.position.copyFrom(pose[i].p); const q = pose[i].q; if (q) k.n.rotationQuaternion = q.clone(); });
    const run = hacer("Run", correr, cuatro ? 0.52 : 0.42, cuatro ? (def.erguido ? 0.68 : 0.8) : 1.0, cuatro ? 0.6 : 0.42, 0.2);
    // quieto: el tronco conserva su respiración y las patas quedan plantadas
    const res: Record<string, Andar> = { Walk: walk, Run: run };
    for (const c of ["Idle", "Neck_Look"]) {
      if (!model.clips.has(c)) continue;
      nodos.forEach((k, i) => { k.n.position.copyFrom(pose[i].p); const q = pose[i].q; if (q) k.n.rotationQuaternion = q.clone(); });
      res[c] = hacer(c, caminar, 1, 0, 1, 0, true);
    }
    return res;
  } finally {
    nodos.forEach((k, i) => { k.n.position.copyFrom(pose[i].p); const q = pose[i].q; if (q) k.n.rotationQuaternion = q; });
  }
}

interface Guardado { ref: number; res: Record<string, Andar>; clips: { name: string; duration: number; tr: { hueso: string; prop: 0 | 1; keys: Float32Array }[] }[] }
const hechos = new Map<string, Guardado | null>();
const corto = (n: TransformNode): string => n.name.split(":").pop() ?? n.name;

/** Igual que `calcular`, pero una sola vez por archivo: los demás ejemplares reutilizan las pistas. `ref`: largo (m) con que se calculó. */
export function rehacerAndar(file: string, model: Model, adelante: Vector3, metros: number, largo: number): { ref: number; res: Record<string, Andar> } | null {
  let g = hechos.get(file);
  if (g === undefined) {
    g = null;
    try {
      const res = calcular(file, model, adelante, metros);
      if (res) {
        const clips = Object.keys(res).map((name) => {
          const c = model.clips.get(name)!;
          return { name, duration: c.duration, tr: c.tracks.map((t) => ({ hueso: corto(t.target), prop: t.prop as 0 | 1, keys: t.keys! })) };
        });
        g = { ref: largo, res, clips };
      }
    } catch (e) { console.warn("andar", file, e); }
    hechos.set(file, g);
    return g;
  }
  if (!g) return null;
  const por = new Map<string, TransformNode>();
  for (const n of model.root.getDescendants(false, (x) => x instanceof TransformNode) as TransformNode[]) if (!por.has(corto(n))) por.set(corto(n), n);
  for (const c of g.clips) {
    const tracks: Track[] = [];
    for (const t of c.tr) { const target = por.get(t.hueso); if (target) tracks.push({ target, prop: t.prop, anim: null, keys: t.keys, n: N }); }
    model.clips.set(c.name, { name: c.name, duration: c.duration, fps: 30, start: 0, tracks });
  }
  return g;
}
