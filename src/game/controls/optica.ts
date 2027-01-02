import { Matrix, type Camera } from "@babylonjs/core";

/**
 * Óptica del visor: dónde está el centro de cada lente sobre la pantalla y cuánto deforma.
 * Sin esto la imagen de cada ojo se centraba en la mitad de su media pantalla (≈75 mm de separación en un celular de 6,44")
 * mientras las lentes están a ≈63 mm: los ojos tenían que abrirse hacia afuera y los tamaños no se sentían reales.
 * - Centro: se desplaza la proyección de cada ojo (solo cambia una matriz, sin costo de GPU).
 * - Curvatura: la escena se dibuja un poco más abierta y el escalador que YA existía la lee deformada (sin pasada nueva).
 * Ajustable con el visor puesto (mirar hacia abajo) y por dirección: ?sep=63 (mm), ?curva=0|1|2, ?optica=0 apaga todo.
 */
const K_SEP = "huellasLentesMm", K_CURVA = "huellasCurva";
export const SEP_MIN = 54, SEP_MAX = 76;
/** Coeficientes [k1, k2] en tangentes, como los perfiles Cardboard. «Fuerte» es el perfil publicado del Cardboard v1; «suave», la mitad. */
export const CURVAS = [
  { nombre: "sin", k1: 0, k2: 0 },
  { nombre: "suave", k1: 0.22, k2: 0.078 },
  { nombre: "fuerte", k1: 0.441, k2: 0.156 }
] as const;

const q = new URLSearchParams(location.search);
export const opticaActiva = q.get("optica") !== "0";
const num = (clave: string, url: string, def: number, a: number, b: number): number => {
  let raw = q.get(url);
  try { raw ??= localStorage.getItem(clave); } catch { /* sin almacenamiento */ }
  const v = parseFloat(raw ?? "");
  return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : def;
};
const aj = { sep: num(K_SEP, "sep", 63, SEP_MIN, SEP_MAX), curva: Math.round(num(K_CURVA, "curva", 1, 0, 2)) };
const guardar = (k: string, v: number): void => { try { localStorage.setItem(k, String(v)); } catch { /* sin almacenamiento */ } };

export const separacion = (): number => aj.sep;
export function cambiarSeparacion(d: number): void { aj.sep = Math.max(SEP_MIN, Math.min(SEP_MAX, aj.sep + d)); guardar(K_SEP, aj.sep); }
export const nombreCurva = (): string => CURVAS[aj.curva].nombre;
export function siguienteCurva(): void { aj.curva = (aj.curva + 1) % CURVAS.length; guardar(K_CURVA, aj.curva); }

/** Milímetros por píxel CSS: 1/160" nominal; los celulares reales tienen ≈7 % menos densidad que la nominal (874 px → 149 mm en 6,44"). */
const MM_POR_PX = (25.4 / 160) * 1.07;

export interface Optica {
  /** Centro de la lente en la imagen del ojo, hacia la nariz (0 = centro, 1 = borde). */
  centro: number;
  k1: number;
  k2: number;
  /** Cuánto más abierta se dibuja la escena para que la deformación no deje bordes negros arriba y abajo. */
  abre: number;
  /** Tangentes de medio campo que ocupa media pantalla del ojo (horizontal y vertical). */
  tx: number;
  ty: number;
}

export function optica(anchoCss: number, aspecto: number, fov: number): Optica {
  const ty = Math.tan(fov / 2), tx = ty * aspecto;
  if (!opticaActiva) return { centro: 0, k1: 0, k2: 0, abre: 1, tx, ty };
  const W = anchoCss * MM_POR_PX;
  // pantallas grandes (PC, tableta) no van dentro de un visor: el desplazamiento se limita
  const centro = Math.max(-0.12, Math.min(0.25, 1 - (2 * aj.sep) / Math.max(1, W)));
  const { k1, k2 } = q.get("nitidez") === "0" ? CURVAS[0] : CURVAS[aj.curva], r2 = ty * ty;
  return { centro, k1, k2, abre: 1 + k1 * r2 + k2 * r2 * r2, tx, ty };
}

const MATRICES = [new Matrix(), new Matrix()];   // una por ojo: la cámara guarda la referencia
/** Proyección del ojo con el centro de la lente desplazado. `lado`: -1 izquierdo, 1 derecho (la nariz queda al lado contrario). */
export function proyectar(eye: Camera, o: Optica, lado: -1 | 1): void {
  const P = MATRICES[lado < 0 ? 0 : 1];
  Matrix.PerspectiveFovRHToRef(2 * Math.atan(o.ty * o.abre), o.tx / o.ty, eye.minZ, eye.maxZ, P, true, eye.getEngine().isNDCHalfZRange);
  P.setRowFromFloats(2, lado * o.centro, P.m[9], P.m[10], P.m[11]);
  eye.freezeProjectionMatrix(P);
}

/** GLSL: coordenada de la escena que corresponde a un punto de la pantalla vista a través de la lente. */
export const GLSL_LENTE = `
uniform vec4 uLente;   // k1, k2, centro x (-1..1), apertura
uniform vec2 uTan;
vec2 lente(vec2 uv){
  vec2 c = vec2(uLente.z, 0.0);
  vec2 d = uv * 2.0 - 1.0 - c;
  vec2 t = d * uTan;
  float r2 = dot(t, t);
  return (d * (1.0 + r2 * (uLente.x + uLente.y * r2)) / uLente.w + c) * 0.5 + 0.5;
}
float dentro(vec2 uv){ vec2 b = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv); return b.x * b.y; }
`;
