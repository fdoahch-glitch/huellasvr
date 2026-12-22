import { Effect, PostProcess, type Camera } from "@babylonjs/core";

/**
 * Corrección de lente para visores tipo Cardboard (opcional: ?lente=1).
 * Las lentes del visor deforman la imagen en "cojín"; aquí se dibuja con la deformación contraria ("barril") por ojo.
 * Es un post-proceso a pantalla completa, es decir, cuesta GPU: por eso va apagado por defecto y solo se activa con ?lente=1
 * (k1/k2 se pueden ajustar con ?lk1= y ?lk2=). Hay que comprobar en el visor real que no baje de 60 fps.
 */
const FRAG = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uK;
void main(void){
  vec2 c = vUV * 2.0 - 1.0;
  float r2 = dot(c, c);
  vec2 d = c / (1.0 + uK.x * r2 + uK.y * r2 * r2);
  vec2 uv = d * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  gl_FragColor = texture2D(textureSampler, uv);
}`;

export const lenteActiva = (): boolean => new URLSearchParams(location.search).get("lente") === "1";

export function crearLente(cam: Camera): PostProcess {
  Effect.ShadersStore["huellasLenteFragmentShader"] = FRAG;
  const q = new URLSearchParams(location.search);
  const k1 = parseFloat(q.get("lk1") ?? "") || 0.34, k2 = parseFloat(q.get("lk2") ?? "") || 0.1;
  const pp = new PostProcess("lente", "huellasLente", ["uK"], null, 1, cam);
  pp.onApply = (e) => { e.setFloat2("uK", k1, k2); };
  return pp;
}
