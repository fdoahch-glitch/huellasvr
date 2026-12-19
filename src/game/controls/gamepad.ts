import { Vector3 } from "@babylonjs/core";
import type { GameContext } from "../context";
import { getGuard } from "./guard";
import { reportMove } from "./gait";
import { emitDinoTap, eyePos, forward3, forwardFlat, getState, hideWelcome, isVisorActive, pickDino } from "./state";

const dz = (v: number): number => { const a = Math.abs(v); return a < 0.18 ? 0 : (Math.sign(v) * (a - 0.18)) / 0.82; };

/**
 * gamepad: Xbox / PlayStation / genéricos. Stick izq. camina, der. mira, A inspecciona, B cierra ficha,
 * X cambia la hora, Y la lluvia, Start/RB visor, Select 1,2 s vuelve al inicio.
 * Eventos emitidos en ctx.events: "cycle-time", "toggle-rain", "close-card", "go-home".
 */
export async function setupGamepad(ctx: GameContext): Promise<void> {
  const st = getState(ctx);
  const guard = getGuard(ctx);
  const prev: Record<number, boolean> = {};
  let hold = 0;
  let toastTimer = 0;
  const fw = new Vector3(), o = new Vector3(), d = new Vector3();
  const emit = (name: string): void => { ctx.events.dispatchEvent(new CustomEvent(name)); };

  const toast = (m: string): void => {
    let t = document.getElementById("padToast");
    if (!t) { t = document.createElement("div"); t.id = "padToast"; document.body.appendChild(t); }
    t.textContent = m;
    t.classList.add("on");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t?.classList.remove("on"), 3200);
  };
  const onConn = (e: GamepadEvent): void => {
    toast("🎮 Mando conectado: " + (e.gamepad.id || "").replace(/\(.*?\)/g, "").slice(0, 34) + " · stick izq. camina · stick der. mira · A inspecciona");
  };
  const onDisc = (): void => toast("🎮 Mando desconectado");
  window.addEventListener("gamepadconnected", onConn);
  window.addEventListener("gamepaddisconnected", onDisc);

  const pad = (): Gamepad | null => {
    const l = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of l) if (g && g.connected && g.buttons && g.buttons.length) return g;
    return null;
  };

  ctx.onFrame((dtS) => {
    const g = pad();
    if (!g) return;
    const t = Math.min(dtS, 0.06), dt = dtS * 1000;
    const B = (i: number): boolean => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.6));
    const edge = (i: number): boolean => { const n = B(i), r = n && !prev[i]; prev[i] = n; return r; };
    const lx = dz(g.axes[0] || 0), ly = dz(g.axes[1] || 0);
    let rx = dz(g.axes[2] || 0), ry = dz(g.axes[3] || 0);
    if (g.mapping !== "standard" && g.axes.length >= 5 && Math.abs(g.axes[2] || 0) < 0.01 && Math.abs(g.axes[5] || 0) > 0.05) { rx = dz(g.axes[2] || 0); ry = dz(g.axes[5] || 0); }
    const A = edge(0), Bk = edge(1), X = edge(2), Y = edge(3), RB = edge(5), ST = edge(9);
    edge(12); edge(13); edge(14); edge(15);

    if (ST || RB) { if (isVisorActive()) st.exit(); else void st.enter(); }
    if (ctx.world.hub) return;   // la selección de la portada con el mando la lleva el shell

    if (rx || ry) {
      st.yaw -= rx * 2.4 * t;
      st.pitch = Math.max(-1.35, Math.min(1.35, st.pitch - ry * 1.9 * t));
    }
    if (lx || ly) {
      forwardFlat(ctx, fw);
      const run = B(7) || B(10) ? 2.1 : 1, sp = 2.1 * run * t;
      const mx = (fw.x * -ly + -fw.z * lx) * sp, mz = (fw.z * -ly + fw.x * lx) * sp;
      const p = ctx.rig.position;
      const q = guard.resolve(p.x + mx, p.z + mz, p.x, p.z);
      reportMove(ctx, Math.hypot(q[0] - p.x, q[1] - p.z));
      p.x = q[0]; p.z = q[1];
      hideWelcome(ctx);
    }
    if (A) {
      const hit = pickDino(ctx, eyePos(ctx, o), forward3(ctx, d));
      if (hit) emitDinoTap(ctx, hit.dino); else emit("close-card");
    }
    if (Bk) emit("close-card");
    if (X) emit("cycle-time");
    if (Y) emit("toggle-rain");
    if (B(8)) { hold += dt; if (hold > 1200) { hold = -1e9; emit("go-home"); } } else hold = 0;
  });

  ctx.onDispose(() => {
    window.removeEventListener("gamepadconnected", onConn);
    window.removeEventListener("gamepaddisconnected", onDisc);
    window.clearTimeout(toastTimer);
  });
}
