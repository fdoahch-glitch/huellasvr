import { Constants, Effect, PostProcess, Texture } from "@babylonjs/core";
import type { GameContext } from "../context";
import { brilloActivo, GLSL_BRILLO, prepararBrillo } from "./brillo";
import { atmosState, type CloudShadowHook } from "./state";

const SHADER = "huellasVisual";

/** Afilado que respeta bordes + saturacion +8 % y contraste +5 % (portado tal cual del original). */
const FRAGMENT = `
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uPx;
uniform float uSharp;
uniform float uSat;
uniform float uCon;
${GLSL_BRILLO}
void main(void){
  vec3 c = texture2D(textureSampler, vUV).rgb;
  vec3 n = texture2D(textureSampler, vUV + vec2(0.0, uPx.y)).rgb;
  vec3 s = texture2D(textureSampler, vUV - vec2(0.0, uPx.y)).rgb;
  vec3 e = texture2D(textureSampler, vUV + vec2(uPx.x, 0.0)).rgb;
  vec3 w = texture2D(textureSampler, vUV - vec2(uPx.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  float ct = clamp(max(max(mx.r - mn.r, mx.g - mn.g), mx.b - mn.b) * 2.0, 0.0, 1.0);
  vec3 o = c + (c - (n + s + e + w) * 0.25) * uSharp * (0.35 + 0.65 * ct);
  o = clamp(o, max(vec3(0.0), mn - 0.012), min(vec3(1.0), mx + 0.012));
  float l = dot(o, vec3(0.2126, 0.7152, 0.0722));
  o = mix(vec3(l), o, uSat);
  o = (o - 0.5) * uCon + 0.5;
  gl_FragColor = vec4(brillo(clamp(o, 0.0, 1.0), vUV), 1.0);
}`;

/** Activa/desactiva los efectos de pantalla completa (afilado + color final) que dependen de una sola camara. */
export function setPostEffectsEnabled(ctx: GameContext, on: boolean): void {
  const S = atmosState(ctx);
  S.postUser = on;
  S.postApply?.();
}

/** Conecta las sombras de nubes del suelo (uniformes del terreno). */
export function bindCloudShadows(ctx: GameContext, hook: CloudShadowHook | null): void {
  atmosState(ctx).cloudShadow = hook;
}

interface CloudShadowCtx { cloudShadow?: CloudShadowHook }

export async function setupVisual(ctx: GameContext): Promise<void> {
  const S = atmosState(ctx);
  const q = new URLSearchParams(location.search).get("post");
  const wanted = q === "1" || (q !== "0" && ctx.quality.name === "alta");
  let pp: PostProcess | null = null;
  const movil = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) || matchMedia("(pointer: coarse)").matches;
  let broken = false;
  let lite = false;

  const isStereo = (): boolean => !!(window as unknown as { __stereo?: boolean }).__stereo;

  const apply = (): void => {
    const run = wanted && !broken && S.postUser && !isStereo();
    if (run && !pp) {
      try {
        Effect.ShadersStore[`${SHADER}FragmentShader`] = FRAGMENT;
        const p = new PostProcess(
          SHADER, SHADER, ["uPx", "uSharp", "uSat", "uCon", "uBrillo"], null, 1, ctx.camera,
          Texture.BILINEAR_SAMPLINGMODE, ctx.engine, false, null, Constants.TEXTURETYPE_UNSIGNED_BYTE
        );
        p.samples = lite ? 1 : 4;
        p.onApplyObservable.add((effect) => {
          effect.setFloat2("uPx", 1 / p.width, 1 / p.height);
          effect.setFloat("uSharp", 0.45);
          effect.setFloat("uSat", 1.08);
          effect.setFloat("uCon", 1.05);
          effect.setFloat("uBrillo", movil && brilloActivo() && !lite && prepararBrillo(p) ? 0.3 : 0);   // en PC lo pone bloom.ts
        });
        pp = p;
      } catch (e) {
        broken = true;
        console.warn("visual: filtro apagado", e);
      }
    } else if (!run && pp) {
      pp.dispose(ctx.camera);
      pp = null;
    }
  };
  S.postApply = apply;
  S.postLite = (on: boolean): void => { lite = on; if (pp) pp.samples = on ? 1 : 4; };
  apply();

  const hook = (): CloudShadowHook | null => S.cloudShadow ?? (ctx as unknown as CloudShadowCtx).cloudShadow ?? null;
  let wasStereo = isStereo();
  ctx.onFrame((_dt, t) => {
    const st = isStereo();
    if (st !== wasStereo) { wasStereo = st; apply(); }
    // sombras de nubes: se apagan de noche y con lluvia
    const L = (ctx.env.mode === "noche" ? 0 : ctx.env.mode === "atardecer" ? 0.7 : 1) * (1 - Math.min(1, ctx.env.rain * 1.4));
    const h = hook();
    if (h) { h.setStrength(0.2 * L); h.setTime(t * 0.05); }
  });

  ctx.onDispose(() => {
    S.postApply = null;
    S.postLite = null;
    if (pp) pp.dispose(ctx.camera);
    pp = null;
  });
}
