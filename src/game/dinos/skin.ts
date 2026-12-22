import { PBRMaterial, type AssetContainer } from "@babylonjs/core";
import type { GameContext } from "../context";

/* ---------- Piel de dinosaurio ----------
   La piel (escamas, arrugas y color según el hábitat de cada especie) ya viene horneada dentro de cada GLB:
   la crea Blender con scripts/skins/hornear_pieles_glb.py (GitHub Actions: dino-skins.yml) y reemplaza las 3 texturas
   del modelo (color, normal, metal/rugosidad). Por eso aquí no hay mapa de detalle ni texturas 2K aparte:
   menos GPU, menos descarga y se ve igual en celular. Aquí solo se afina el filtrado anisotrópico.
   ?skin=0 lo desactiva. Créditos y licencias: docs/creditos-texturas.md. */

export function skinContainer(ctx: GameContext, container: AssetContainer, _src: string, _len: number): void {
  if (new URLSearchParams(location.search).get("skin") === "0") return;
  try {
    const q = ctx.quality.name;
    const max = ctx.engine.getCaps().maxAnisotropy || 4;
    const A = Math.max(1, Math.min(max, q === "baja" ? 4 : q === "media" ? 8 : 16));
    for (const m of container.materials) {
      if (!(m instanceof PBRMaterial)) continue;
      for (const t of m.getActiveTextures()) t.anisotropicFilteringLevel = A;
    }
  } catch (e) {
    console.warn("skin", e);
  }
}
