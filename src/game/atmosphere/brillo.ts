import { Constants, type PostProcess, type InternalTexture } from "@babylonjs/core";

/* Brillo suave (bloom) sin pasadas propias: la GPU reduce la imagen ya dibujada a copias más chicas (mipmaps, una operación de hardware) y el
   paso de nitidez que ya existía lee una de esas copias borrosas para aclarar un poco alrededor de lo muy claro: sol, nubes y reflejos del agua.
   Un bloom común necesita de 5 a 8 pasadas de pantalla. ?brillo=0 lo apaga. */
export const brilloActivo = (): boolean => new URLSearchParams(location.search).get("brillo") !== "0";

export const GLSL_BRILLO = `
uniform float uBrillo;
vec3 brillo(vec3 c, vec2 q){
  if (uBrillo <= 0.0) return c;
  vec3 g = texture2DLodEXT(textureSampler, q, 4.0).rgb;
  float l = max(g.r, max(g.g, g.b));
  g *= smoothstep(0.74, 1.0, l) * uBrillo;
  return c + g * (1.0 - c);
}`;

const listas = new WeakMap<InternalTexture, number>();

/** Pide a Babylon que genere los mipmaps de la textura de entrada de este paso al terminar de dibujarla. Devuelve false hasta que existen. */
export function prepararBrillo(p: PostProcess): boolean {
  const t = p.inputTexture?.texture;
  if (!t) return false;
  const n = listas.get(t) ?? 0;
  if (!n) {
    t.generateMipMaps = true;
    p.getEngine().generateMipmaps(t);
    p.getEngine().updateTextureSamplingMode(Constants.TEXTURE_LINEAR_LINEAR_MIPNEAREST, t);
    listas.set(t, 1);
  }
  return true;
}
