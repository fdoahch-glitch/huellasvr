import type { GameContext } from "../context";

/* Cielo fotográfico (HDRI CC0 de Poly Haven, ver docs/creditos-texturas.md), uno distinto por mundo.
   El archivo guarda solo el hemisferio de arriba (3072×768): ocupa casi la misma memoria que el panorama completo de 2048×1024 de antes y
   tiene 1,5 veces su nitidez. Al traer sus propias nubes ya no hacen falta las tres capas transparentes que se dibujaban encima del cielo
   en todos los mundos: se ahorran tres pasadas de relleno a pantalla completa. ?cielo=0 vuelve al anterior para comparar. */
interface Cielo { u: number }

/** `u`: columna de la imagen (0..1) donde está el sol; con ella se gira la cúpula para que coincida con la luz y las sombras del mundo. */
const CIELOS: Record<string, Cielo> = {
  atacamatitan: { u: 0.597 },
  arackar: { u: 0.61 },
  patagonia: { u: 0.637 },
  stegouros: { u: 0.6 },
  aysen: { u: 0.599 }
};

/** Parte de la imagen que queda bajo el horizonte: 48 de 2096 filas. */
export const CIELO_V0 = 48 / 2096;

export function cieloDe(ctx: GameContext): { img: string; env: string; u: number } | null {
  const c = CIELOS[ctx.worldKey];
  if (!c || new URLSearchParams(location.search).get("cielo") === "0") return null;
  return { img: `img/cielo_${ctx.worldKey}.jpg`, env: `img/cielo_${ctx.worldKey}_env.jpg`, u: c.u };
}

/** Panorama para la luz de entorno: la versión chica del mismo cielo (256×128), con el color del suelo en la mitad de abajo. */
export const panoramaEntorno = (ctx: GameContext): string | undefined => cieloDe(ctx)?.env ?? ctx.world.panorama;
