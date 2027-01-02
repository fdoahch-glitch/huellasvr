import { Constants, Effect, PostProcess, Texture, type Camera } from "@babylonjs/core";
import { GLSL_LENTE, type Optica } from "./optica";
import { brilloActivo, GLSL_BRILLO, prepararBrillo } from "../atmosphere/brillo";

/**
 * Nitidez del modo visor. En el visor cada ojo se dibuja con pocos píxeles (≈0,9–1,4 MP en total) y la lente los agranda,
 * así que los bordes se ven escalonados y borrosos. Este paso por ojo hace dos cosas baratas:
 *  1. Suavizado de bordes (MSAA) en el destino del post-proceso (`samples`, 4x por defecto), que no depende del canvas ni de la calidad.
 *  2. Afilado que respeta bordes (4 lecturas, sin realce de ruido), con más fuerza que en pantalla normal porque en el visor se ve más grande.
 * 3. Escalador bicúbico (Catmull-Rom de 5 lecturas): la escena se dibuja a una fracción (?esc=0.667 ≈ 720p→1080p, ?esc=1 lo apaga)
 *    y se reconstruye al tamaño de salida; el afilado va DESPUÉS del escalador. El MSAA queda en la textura de baja resolución.
 * 4. Curvatura de la lente (optica.ts): la aplica el PRIMER paso al leer la escena, sin pasada propia.
 * Cada paso usa una textura del tamaño de SU ojo (adaptScaleToCurrentViewport). Antes cada ojo se dibujaba en una textura del ancho
 * de toda la pantalla, o sea con el doble de píxeles de los que luego se veían.
 * Si el gobernador de perf.ts ya no puede bajar más píxeles, llama a `nitidezLite(true)`: quita el MSAA y deja solo el afilado.
 * Se puede apagar con ?nitidez=0 y regular con ?nit=0.6 (fuerza) o ?msaa=0/2/4.
 */
const FRAG_UP = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uTex;
${GLSL_LENTE}
${GLSL_BRILLO}
void main(void){
  vec2 q = lente(vUV);
  vec2 p = q * uTex;
  vec2 c = floor(p - 0.5) + 0.5;
  vec2 f = p - c;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = -0.5 * f3 + f2 - 0.5 * f;
  vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.0;
  vec2 w2 = -1.5 * f3 + 2.0 * f2 + 0.5 * f;
  vec2 w3 = 0.5 * f3 - 0.5 * f2;
  vec2 wm = w1 + w2;
  vec2 o12 = w2 / wm;
  vec2 t0 = (c - 1.0) / uTex, t12 = (c + o12) / uTex, t3 = (c + 2.0) / uTex;
  vec3 r = texture2D(textureSampler, vec2(t12.x, t0.y)).rgb * (wm.x * w0.y)
         + texture2D(textureSampler, vec2(t0.x, t12.y)).rgb * (w0.x * wm.y)
         + texture2D(textureSampler, vec2(t12.x, t12.y)).rgb * (wm.x * wm.y)
         + texture2D(textureSampler, vec2(t3.x, t12.y)).rgb * (w3.x * wm.y)
         + texture2D(textureSampler, vec2(t12.x, t3.y)).rgb * (wm.x * w3.y);
  float wt = wm.x * w0.y + w0.x * wm.y + wm.x * wm.y + w3.x * wm.y + wm.x * w3.y;
  gl_FragColor = vec4(brillo(clamp(r / wt, 0.0, 1.0), q) * dentro(q), 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uPx;
uniform float uSharp;
#ifdef LENTE
${GLSL_LENTE}
#endif
void main(void){
  vec2 q = vUV;
  float borde = 1.0;
#ifdef LENTE
  q = lente(vUV);
  borde = dentro(q);
#endif
  vec3 c = texture2D(textureSampler, q).rgb;
  vec3 n = texture2D(textureSampler, q + vec2(0.0, uPx.y)).rgb;
  vec3 s = texture2D(textureSampler, q - vec2(0.0, uPx.y)).rgb;
  vec3 e = texture2D(textureSampler, q + vec2(uPx.x, 0.0)).rgb;
  vec3 w = texture2D(textureSampler, q - vec2(uPx.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 o = c + (c - (n + s + e + w) * 0.25) * uSharp;
  o = clamp(o, max(vec3(0.0), mn - 0.015), min(vec3(1.0), mx + 0.015));
  gl_FragColor = vec4(o * borde, 1.0);
}`;

const q = (): URLSearchParams => new URLSearchParams(location.search);
const activa = (): boolean => q().get("nitidez") !== "0";
const fuerza = (): number => { const v = parseFloat(q().get("nit") ?? ""); return Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : 0.7; };
/** MSAA 4x por defecto también en celular (?msaa=0/2/4 para comparar). Se recorta a lo que soporte la GPU (maxMSAASamples). */
let maxGpu = 4;
const msaaObjetivo = (): number => {
  const v = parseInt(q().get("msaa") ?? "", 10);
  const pedido = [0, 1, 2, 4, 8].includes(v) ? Math.max(1, v) : 4;
  return Math.max(1, Math.min(pedido, maxGpu));
};

const vivos = new Set<PostProcess>();   // pasos que llevan el MSAA (la textura donde se dibuja la escena)
let lite = false;

/** Fracción de resolución con que se dibuja la escena (1 = sin escalador). ?esc=0.8 por defecto en el visor. */
export function escalaRender(): number {
  const raw = q().get("esc");
  if (raw === "1" || !activa()) return 1;
  const v = parseFloat(raw ?? "");
  return Number.isFinite(v) ? Math.max(0.5, Math.min(1, v)) : 0.8;
}

/** Pasos de nitidez para el ojo `cam` (escalador + afilado, o solo afilado); vacío si está apagado por URL. */
export function crearNitidez(cam: Camera, lente: () => { o: Optica; lado: -1 | 1 }): PostProcess[] {
  if (!activa()) return [];
  Effect.ShadersStore["huellasNitidezFragmentShader"] = FRAG;
  Effect.ShadersStore["huellasEscaladorFragmentShader"] = FRAG_UP;
  maxGpu = Math.max(1, cam.getEngine().getCaps().maxMSAASamples || 1);   // sin soporte (WebGL1) → 1 = sin MSAA, solo afilado
  const r = escalaRender();
  const out: PostProcess[] = [];
  const ponerLente = (e: Effect): void => {
    const { o, lado } = lente();
    e.setFloat4("uLente", o.k1, o.k2, -lado * o.centro, o.abre);
    e.setFloat2("uTan", o.tx, o.ty);
  };
  let up: PostProcess | null = null;
  if (r < 0.999) {
    up = new PostProcess("escalador", "huellasEscalador", ["uTex", "uLente", "uTan", "uBrillo"], null, r, cam,
      Texture.BILINEAR_SAMPLINGMODE, undefined, false, null, Constants.TEXTURETYPE_UNSIGNED_BYTE);
    const u = up;
    u.adaptScaleToCurrentViewport = true;
    u.onApplyObservable.add((e) => { e.setFloat2("uTex", u.width, u.height); ponerLente(e); e.setFloat("uBrillo", brilloActivo() && !lite && prepararBrillo(u) ? 0.3 : 0); });
    out.push(u);
  }
  const pp = new PostProcess("nitidez", "huellasNitidez", ["uPx", "uSharp", "uLente", "uTan"], null, 1, cam,
    Texture.BILINEAR_SAMPLINGMODE, undefined, false, up ? null : "#define LENTE", Constants.TEXTURETYPE_UNSIGNED_BYTE);
  pp.adaptScaleToCurrentViewport = true;
  pp.onApplyObservable.add((e) => {
    if (!up) ponerLente(e);
    e.setFloat2("uPx", 1 / pp.width, 1 / pp.height);
    e.setFloat("uSharp", fuerza());
  });
  out.push(pp);
  const msaaPP = up ?? pp;
  msaaPP.samples = lite ? 1 : msaaObjetivo();
  msaaPP.onDisposeObservable.add(() => vivos.delete(msaaPP));
  vivos.add(msaaPP);
  return out;
}

/** Modo ligero (último recurso del gobernador): sin MSAA, solo escalador/afilado. Devuelve true si había algo que aligerar. */
export function nitidezLite(on: boolean): boolean {
  lite = on;
  for (const p of vivos) p.samples = on ? 1 : msaaObjetivo();
  return vivos.size > 0;
}
