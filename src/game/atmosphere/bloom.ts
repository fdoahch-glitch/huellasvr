import { DefaultRenderingPipeline } from "@babylonjs/core";
import type { GameContext } from "../context";

/**
 * Resplandor suave (bloom) de lo emisivo: disco del sol, estrellas, destellos del agua. Solo en PC (calidad alta, sin visor):
 * es un pase de pantalla extra y en el visor/celular (Mali, 16,6 ms) no cabe. Se apaga solo al entrar al visor y vuelve al salir.
 * Con imageProcessingEnabled=false el tone mapping y las curvas de color siguen dentro de los materiales (el cielo no cambia).
 * ?bloom=0 lo apaga para comparar.
 */
export function setupBloom(ctx: GameContext): void {
  const movil = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) || matchMedia("(pointer: coarse)").matches;
  if (ctx.world.hub || movil || ctx.quality.name !== "alta") return;
  if (new URLSearchParams(location.search).get("bloom") === "0") return;
  const p = new DefaultRenderingPipeline("bloom", false, ctx.scene, [ctx.camera]);
  p.imageProcessingEnabled = false;
  p.fxaaEnabled = false;
  p.bloomEnabled = true;
  p.bloomThreshold = 0.85;
  p.bloomWeight = 0.22;
  p.bloomKernel = 48;
  p.bloomScale = 0.5;
  const alEntrar = (): void => { p.bloomEnabled = false; };
  const alSalir = (): void => { p.bloomEnabled = true; };
  ctx.events.addEventListener("enter-vr", alEntrar);
  ctx.events.addEventListener("exit-vr", alSalir);
  ctx.onDispose(() => {
    ctx.events.removeEventListener("enter-vr", alEntrar);
    ctx.events.removeEventListener("exit-vr", alSalir);
    p.dispose();
  });
}
