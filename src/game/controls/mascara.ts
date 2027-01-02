import { Effect, Mesh, ShaderMaterial, VertexData, Vector2, type Camera, type Scene } from "@babylonjs/core";

/**
 * Máscara de área oculta del modo visor. La lente de cartón solo deja ver un círculo de cada mitad de pantalla; las esquinas
 * se sombreaban igual. Aquí se dibuja primero (sin color) un anillo pegado al plano cercano que escribe profundidad mínima
 * en las esquinas: la GPU descarta ahí todos los fragmentos de la escena antes de sombrearlos (prueba de profundidad temprana).
 * Costo: 1 malla de ~130 triángulos. Las esquinas quedan con el color de fondo (la lente no las muestra; si se nota el borde, subir el radio o ?mascara=0).
 * ?mascara=0 la apaga; ?mascara=1.15 cambia el radio (en alturas de medio ojo; menor = más ahorro, pero se ve el recorte si la lente es ancha).
 */
const BIT = 0x10000000;
const VS = `
precision highp float;
attribute vec3 position;
uniform float uAsp;
uniform vec2 uLen;
void main(void){ float k = mix(1.0, uLen.y, position.z); gl_Position = vec4(position.x * k * mix(1.0, uAsp, position.z) + uLen.x * position.z, position.y * k, -1.0, 1.0); }`;
const FS = `
precision lowp float;
void main(void){ gl_FragColor = vec4(0.0); }`;

/** Centro de la lente (hacia la nariz) y cuánto crece el círculo en la imagen sin deformar; lo escribe stereo.ts. */
export const mascaraLente = { centro: 0, crece: 1 };

export const radioMascara = (): number => {
  const raw = new URLSearchParams(location.search).get("mascara");
  if (raw === "0") return 0;
  const v = parseFloat(raw ?? "");
  return Number.isFinite(v) && v > 0.5 ? Math.min(v, 3) : 1.25;
};

/** Crea la máscara y la hace visible solo para las cámaras dadas. Devuelve una función que la libera, o null si está apagada. */
export function crearMascara(scene: Scene, cams: Camera[]): (() => void) | null {
  const r = radioMascara();
  if (!r) return null;
  const eng = scene.getEngine();
  // La proporción de un ojo se lee en CADA cuadro (uniforme `uAsp`): al entrar al visor el canvas aún puede estar en vertical
  // y, si se fijaba aquí, la máscara quedaba como una elipse angosta que tapaba las nubes fuera de una franja central (el "halo").
  const N = 48, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(c * r, s * r, 1);   // borde interior (círculo); z=1 → el vértice se ensancha con la proporción del ojo
    const k = 1 / Math.max(Math.abs(c), Math.abs(s));
    pos.push(c * k * 2.25, s * k * 1.5, 0);   // borde exterior, siempre fuera del recuadro (z=0: sin ensanchar)
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2, b = i * 2 + 1, a2 = ((i + 1) % N) * 2, b2 = a2 + 1;
    idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);   // ambas orientaciones: no depende del culling
  }
  const m = new Mesh("mascaraOjo", scene);
  const vd = new VertexData(); vd.positions = pos; vd.indices = idx; vd.applyToMesh(m);
  Effect.ShadersStore["huellasMascaraVertexShader"] = VS;
  Effect.ShadersStore["huellasMascaraFragmentShader"] = FS;
  const mat = new ShaderMaterial("mascara", scene, "huellasMascara", { attributes: ["position"], uniforms: ["uAsp", "uLen"] });
  const asp = (): number => Math.max(0.2, (eng.getRenderWidth() / 2) / Math.max(1, eng.getRenderHeight()));
  const sync = scene.onBeforeRenderObservable.add(() => mat.setFloat("uAsp", asp()));
  mat.setFloat("uAsp", asp());
  const uLen = new Vector2(0, 1);
  const porOjo = scene.onBeforeCameraRenderObservable.add((cam) => {
    const i = cams.indexOf(cam);
    if (i < 0) return;
    uLen.set((i === 0 ? 1 : -1) * mascaraLente.centro, Math.min(mascaraLente.crece, 1.45 / r));   // no pasa del borde exterior de la malla
    mat.setVector2("uLen", uLen);
  });
  mat.setVector2("uLen", uLen);
  mat.disableColorWrite = true;
  mat.backFaceCulling = false;
  m.material = mat;
  m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.alphaIndex = -1_000_000;   // primero entre las opacas
  m.layerMask = BIT;
  for (const c of cams) c.layerMask |= BIT;
  m.freezeWorldMatrix(); m.doNotSyncBoundingInfo = true;
  return () => { scene.onBeforeRenderObservable.remove(sync); scene.onBeforeCameraRenderObservable.remove(porOjo); for (const c of cams) c.layerMask &= ~BIT; m.dispose(false, true); };
}
