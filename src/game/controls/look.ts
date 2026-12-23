import { Quaternion } from "@babylonjs/core";
import type { GameContext } from "../context";
import { gaitRoll } from "./gait";
import { getState } from "./state";

type Q = [number, number, number, number];

/** Producto de Hamilton a·b (aplica b primero), igual que three.js. */
function qmul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
const qx = (a: number): Q => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qy = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qz = (a: number): Q => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const RAD = Math.PI / 180;
const Q_FLOOR: Q = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

function screenAngle(): number {
  const legacy = (window as Window & { orientation?: number }).orientation ?? 0;
  return Number(screen.orientation?.angle ?? legacy) || 0;
}

/** Orientación del dispositivo → cámara (mismo cálculo que DeviceOrientationControls: sin gimbal lock). */
function deviceQuat(alpha: number, beta: number, gamma: number): Q {
  let q = qmul(qmul(qy(alpha * RAD), qx(beta * RAD)), qz(-gamma * RAD));
  q = qmul(q, Q_FLOOR);
  return qmul(q, qz(-screenAngle() * RAD));
}

/** Cámara de mirada: arrastrar con ratón/dedo + giroscopio, aplicado a ctx.camera. */
export async function setupLook(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const cam = ctx.camera;
  const canvas = ctx.canvas;
  const cq = new Quaternion();
  cam.rotationQuaternion = cq;
  canvas.style.touchAction = "none";

  let pid: number | null = null, lx = 0, ly = 0;
  const locked = (): boolean => !!ctx.world.hub && !st.stereo;
  const down = (e: PointerEvent): void => {
    if (pid !== null || locked() || (e.pointerType === "mouse" && e.button !== 0)) return;
    pid = e.pointerId; lx = e.clientX; ly = e.clientY;
  };
  const move = (e: PointerEvent): void => {
    if (e.pointerId !== pid) return;
    const k = Math.PI / Math.max(1, canvas.clientHeight);   // 2π·Δ/alto · 0,5, como look-controls
    st.yaw += (e.clientX - lx) * k;
    st.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, st.pitch + (e.clientY - ly) * k));
    lx = e.clientX; ly = e.clientY;
  };
  const up = (e: PointerEvent): void => { if (e.pointerId === pid) pid = null; };
  canvas.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);

  ctx.onFrame(() => {
    if (locked()) { st.yaw = 0; st.pitch = 0; cq.copyFromFloats(0, 0, 0, 1); return; }
    let q = qmul(qy(st.yaw), qx(st.pitch));
    if (st.magic && st.dev) q = qmul(q, deviceQuat(st.dev.alpha, st.dev.beta, st.dev.gamma));
    if (gaitRoll) q = qmul(q, qz(gaitRoll));   // leve inclinación de cabeza al caminar
    cq.copyFromFloats(q[0], q[1], q[2], q[3]);
  });

  ctx.onDispose(() => {
    canvas.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  });
}
