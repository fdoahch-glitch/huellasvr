import { Constants, Effect, PostProcess, Texture, type Camera } from "@babylonjs/core";

/**
 * Nitidez del modo visor. En el visor cada ojo se dibuja con pocos píxeles (≈0,9–1,4 MP en total) y la lente los agranda,
 * así que los bordes se ven escalonados y borrosos. Este paso por ojo hace dos cosas baratas:
 *  1. Suavizado de bordes (MSAA) en el destino del post-proceso (`samples`), que no depende del canvas ni de la calidad.
 *  2. Afilado que respeta bordes (4 lecturas, sin realce de ruido), con más fuerza que en pantalla normal porque en el visor se ve más grande.
 * Si el gobernador de perf.ts ya no puede bajar más píxeles, llama a `nitidezLite(true)`: quita el MSAA y deja solo el afilado.
 * Se puede apagar con ?nitidez=0 y regular con ?nit=0.6 (fuerza) o ?msaa=0/2/4.
 */
const FRAG = `
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uPx;
uniform float uSharp;
void main(void){
  vec3 c = texture2D(textureSampler, vUV).rgb;
  vec3 n = texture2D(textureSampler, vUV + vec2(0.0, uPx.y)).rgb;
  vec3 s = texture2D(textureSampler, vUV - vec2(0.0, uPx.y)).rgb;
  vec3 e = texture2D(textureSampler, vUV + vec2(uPx.x, 0.0)).rgb;
  vec3 w = texture2D(textureSampler, vUV - vec2(uPx.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 o = c + (c - (n + s + e + w) * 0.25) * uSharp;
  o = clamp(o, max(vec3(0.0), mn - 0.015), min(vec3(1.0), mx + 0.015));
  gl_FragColor = vec4(o, 1.0);
}`;

const MOVIL = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
const q = (): URLSearchParams => new URLSearchParams(location.search);
const activa = (): boolean => q().get("nitidez") !== "0";
const fuerza = (): number => { const v = parseFloat(q().get("nit") ?? ""); return Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : 0.7; };
const msaaObjetivo = (): number => { const v = parseInt(q().get("msaa") ?? "", 10); return [0, 1, 2, 4].includes(v) ? Math.max(1, v) : MOVIL ? 2 : 4; };

const vivos = new Set<PostProcess>();
let lite = false;

/** Un paso de nitidez para el ojo `cam`; devuelve null si está apagado por URL. */
export function crearNitidez(cam: Camera): PostProcess | null {
  if (!activa()) return null;
  Effect.ShadersStore["huellasNitidezFragmentShader"] = FRAG;
  const pp = new PostProcess("nitidez", "huellasNitidez", ["uPx", "uSharp"], null, 1, cam,
    Texture.BILINEAR_SAMPLINGMODE, undefined, false, null, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  pp.samples = lite ? 1 : msaaObjetivo();
  pp.onApplyObservable.add((e) => {
    e.setFloat2("uPx", 1 / pp.width, 1 / pp.height);
    e.setFloat("uSharp", fuerza());
  });
  pp.onDisposeObservable.add(() => vivos.delete(pp));
  vivos.add(pp);
  return pp;
}

/** Modo ligero (último recurso del gobernador): sin MSAA, solo afilado. Devuelve true si había algo que aligerar. */
export function nitidezLite(on: boolean): boolean {
  lite = on;
  for (const p of vivos) p.samples = on ? 1 : msaaObjetivo();
  return vivos.size > 0;
}
