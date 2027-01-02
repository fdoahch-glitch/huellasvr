import { Color3, EquiRectangularCubeTexture, PBRMaterial, type AssetContainer, type BaseTexture } from "@babylonjs/core";
import type { GameContext } from "../context";
import { tinteLuz } from "../atmosphere/paletas";
import { panoramaEntorno } from "../world/cielos";
import { esMovil } from "../world/blenderWorld";

/* ---------- Piel de dinosaurio ----------
   La piel (escamas, arrugas y color según el hábitat de cada especie) ya viene horneada dentro de cada GLB:
   la crea Blender con scripts/skins/hornear_pieles_glb.py (GitHub Actions: dino-skins.yml) y reemplaza las 3 texturas
   del modelo (color, normal, metal/rugosidad). Por eso aquí no hay mapa de detalle ni texturas 2K aparte:
   menos GPU, menos descarga y se ve igual en celular. Aquí solo se afina el filtrado anisotrópico.
   ?skin=0 lo desactiva. Créditos y licencias: docs/creditos-texturas.md. */

const envPorEscena = new WeakMap<object, BaseTexture>();

/**
 * Luz de entorno solo para los dinosaurios (calidad alta). Aplicarla a los ~60 materiales del mundo costaba ~12 fps en el
 * Mali; limitada a 5 pieles (un solo muestreo de cubo pequeño de 64 px) da brillo suave en piel y ojos. ?ibl=0 la apaga.
 */
function entornoDinos(ctx: GameContext): BaseTexture | null {
  if (ctx.quality.name !== "alta" || !ctx.world.panorama || new URLSearchParams(location.search).get("ibl") === "0") return null;
  let t = envPorEscena.get(ctx.scene);
  if (!t) {
    try {
      t = new EquiRectangularCubeTexture(ctx.asset(panoramaEntorno(ctx)!), ctx.scene, 64);
      envPorEscena.set(ctx.scene, t);
      const e = t;
      ctx.onDispose(() => { e.dispose(); envPorEscena.delete(ctx.scene); });
    } catch (e) { console.warn("ibl dinos", e); return null; }
  }
  return t;
}

/* Tinte de la piel por la luz del lugar: el albedo de cada piel se multiplica por un color casi blanco que toma un 25 % del color
   del sol y del cielo del mundo y de la hora (cálido en Atacama y al atardecer, azulado de noche y en Aysén). Es un uniforme que
   ya existe (albedoColor): no hay shader, textura ni pasada nueva. ?tinte=0 lo apaga. */
interface PielTinte { m: PBRMaterial; base: Color3 }
const pielesPorEscena = new WeakMap<object, PielTinte[]>();
const tmpTinte = { r: 1, g: 1, b: 1 };
let ultimoTinte = { r: -1, g: -1, b: -1 };

export function actualizarTinteDinos(ctx: GameContext, sol: Color3, hemi: Color3): void {
  const lista = pielesPorEscena.get(ctx.scene);
  if (!lista || !lista.length) return;
  tinteLuz(sol, hemi, 0.25, tmpTinte);
  if (Math.abs(tmpTinte.r - ultimoTinte.r) + Math.abs(tmpTinte.g - ultimoTinte.g) + Math.abs(tmpTinte.b - ultimoTinte.b) < 0.002) return;
  ultimoTinte = { ...tmpTinte };
  for (const p of lista) p.m.albedoColor.set(p.base.r * tmpTinte.r, p.base.g * tmpTinte.g, p.base.b * tmpTinte.b);
}

/* Contraste con el entorno: en sus mundos el Arackar (arena clara sobre suelo claro), el Atacamatitan (naranja sobre tierra roja) y el
   Stegouros (marrón dorado sobre pasto seco) se confundían con el suelo. Se multiplica su albedo por un color más oscuro y frío (opuesto al
   del suelo): sube el contraste de valor y de matiz sin shaders ni texturas nuevas. En la portada no se aplica (allí hay fondo propio).
   ?contraste=0 lo apaga. */
const CONTRASTE: Record<string, [number, number, number]> = {
  arackar: [0.4, 0.5, 0.48],
  gonkoken: [0.5, 0.5, 0.44],   // salía casi blanco
  atacamatitan: [0.46, 0.62, 0.66],
  stegouros: [0.4, 0.54, 0.64]
};

function contrasteDe(ctx: GameContext, src: string): [number, number, number] | null {
  if (ctx.worldKey === "portada" || new URLSearchParams(location.search).get("contraste") === "0") return null;
  for (const k in CONTRASTE) if (src.includes(k)) return CONTRASTE[k];
  return null;
}

export function skinContainer(ctx: GameContext, container: AssetContainer, src: string, _len: number): void {
  if (new URLSearchParams(location.search).get("skin") === "0") return;
  try {
    const q = ctx.quality.name;
    const max = ctx.engine.getCaps().maxAnisotropy || 4;
    const A = Math.max(1, Math.min(max, q === "baja" ? 4 : q === "media" ? 8 : esMovil() ? 8 : 16));   // celular: 8x (16x no se distingue y gasta ancho de banda en el Mali)
    const cf = contrasteDe(ctx, src);
    for (const m of container.materials) {
      if (!(m instanceof PBRMaterial)) continue;
      if (cf) m.albedoColor.set(m.albedoColor.r * cf[0], m.albedoColor.g * cf[1], m.albedoColor.b * cf[2]);
      if (new URLSearchParams(location.search).get("tinte") !== "0") {
        let l = pielesPorEscena.get(ctx.scene);
        if (!l) { l = []; pielesPorEscena.set(ctx.scene, l); }
        ultimoTinte = { r: -1, g: -1, b: -1 };
        l.push({ m, base: m.albedoColor.clone() });
      }
      for (const t of m.getActiveTextures()) t.anisotropicFilteringLevel = A;
      // Celular: dos luces máximo. El PBR liviano (aligerarPbr) NO se aplica a las pieles: con metal 1 / rugosidad 1 y luz de entorno, quitar la conservación de energía
      // y la oclusión de radiancia las dejaba blancas y deslavadas (Stegouros en la compilación 107).
      if (esMovil()) m.maxSimultaneousLights = 2;
      const env = entornoDinos(ctx);
      if (env) { m.reflectionTexture = env; m.environmentIntensity = 0.32; }
    }
  } catch (e) {
    console.warn("skin", e);
  }
}
