// Orientación del celular → rotación de la cámara (Babylon, mano izquierda, la cámara mira hacia +Z).
// Misma matemática que usa la versión original (three.js) y después se refleja el eje Z para Babylon.

export type Quat = [number, number, number, number]; // x, y, z, w

const DEG = Math.PI / 180;

function mul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ];
}
const axis = (x: number, y: number, z: number, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};

/** Cuaternión de la cámara para unos valores alpha/beta/gamma (grados) y el ángulo de pantalla (0, 90, 180, 270). */
export function deviceQuaternion(alpha: number, beta: number, gamma: number, screenDeg: number): Quat {
  // Euler YXZ (alpha sobre Y, beta sobre X, -gamma sobre Z), igual que DeviceOrientationControls.
  let q = mul(mul(axis(0, 1, 0, alpha * DEG), axis(1, 0, 0, beta * DEG)), axis(0, 0, 1, -gamma * DEG));
  q = mul(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);          // la cámara mira por la parte trasera del celular
  q = mul(q, axis(0, 0, 1, -screenDeg * DEG));               // compensar pantalla girada
  // Reflejo del eje Z: de mano derecha (three.js, mira a -Z) a mano izquierda (Babylon, mira a +Z).
  return [-q[0], -q[1], q[2], q[3]];
}

/** Dirección hacia donde mira la cámara (vector +Z rotado). */
export function forwardOf(q: Quat): [number, number, number] {
  const [x, y, z, w] = q;
  return [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
}

/** Giro horizontal (rotation.y de Babylon) hacia donde mira la cámara. */
export function yawOf(q: Quat): number {
  const f = forwardOf(q);
  return Math.atan2(f[0], f[2]);
}

/** Aplica primero un giro horizontal (calibración) a la orientación del celular. */
export function withYawOffset(q: Quat, yaw: number): Quat {
  return mul(axis(0, 1, 0, yaw), q);
}

/** Un evento sirve si trae datos reales (los navegadores bloqueados mandan null o todo en cero). */
export function isUsableOrientation(alpha: number | null, beta: number | null, gamma: number | null): boolean {
  if (alpha === null && beta === null && gamma === null) return false;
  return !(alpha === 0 && beta === 0 && (gamma === 0 || gamma === null));
}
