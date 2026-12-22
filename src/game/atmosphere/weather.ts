import { StandardMaterial } from "@babylonjs/core";
import type { GameContext } from "../context";
import { atmosState, canvasTexture, domeBand, makeCanvas, mulberry32, unlitMaterial } from "./state";

/**
 * Capa de nubarrones: cubre el cielo cuando llueve. Es una sola banda de esfera con textura chica,
 * apagada (sin dibujarse) mientras no llueve, para no costar nada en celulares.
 */
export async function setupWeather(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const S = atmosState(ctx);
  const rnd = mulberry32(913);

  const W = 512, H = 128;
  const { c, g } = makeCanvas(W, H);
  g.fillStyle = "#8d949c";
  g.fillRect(0, 0, W, H);
  // manchas claras y oscuras que se repiten en horizontal (sin costura)
  for (let i = 0; i < 70; i++) {
    const x = rnd() * W, y = rnd() * H, r = 25 + rnd() * 55, dark = rnd() < 0.5;
    for (const ox of [-W, 0, W]) {
      const gr = g.createRadialGradient(x + ox, y, 1, x + ox, y, r);
      gr.addColorStop(0, dark ? "rgba(60,66,76,.55)" : "rgba(190,196,204,.45)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect(x + ox - r, y - r, r * 2, r * 2);
    }
  }
  // opaco arriba y se desvanece hacia el horizonte, para que se vean las lomas lejanas
  g.globalCompositeOperation = "destination-in";
  const fade = g.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, "rgba(0,0,0,1)");
  fade.addColorStop(0.9, "rgba(0,0,0,1)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);

  const tex = canvasTexture(ctx.scene, "overcastTex", c);
  const mat = unlitMaterial(ctx, "overcastMat", tex);
  mat.disableDepthWrite = true;
  mat.alpha = 0;
  const mesh = domeBand("overcast", ctx.scene, ctx.world.sky3d ? 324 : 260, 0, 0.5, 32, 10);
  mesh.material = mat;
  mesh.alphaIndex = -6; // antes que las demás nubes
  mesh.setEnabled(false);

  ctx.onFrame((dt) => {
    const R = ctx.env.rain;
    const on = R > 0.02;
    mesh.setEnabled(on);
    if (!on) return;
    mat.alpha = Math.min(1, R * 1.1) * 0.95;
    // oscuro y gris; sigue el color del día/atardecer/noche
    const k = 0.78 - 0.18 * R;
    (mat as StandardMaterial).emissiveColor.set(S.dome.r * k, S.dome.g * k, S.dome.b * k);
    mesh.rotation.y += dt * 0.006;
  });

  ctx.onDispose(() => {
    tex.dispose();
    mat.dispose();
    mesh.dispose();
  });
}
