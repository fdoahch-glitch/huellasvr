import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial, Texture, TransformNode, Vector3, VertexData, type DirectionalLight } from "@babylonjs/core";
import { SkyMaterial } from "@babylonjs/materials/sky/skyMaterial";
import type { Habitat } from "../../domain/habitats";
import type { WorldId } from "../../domain/worlds";

/**
 * Cielo físico (dispersión atmosférica de Preetham, como el cielo real) con el sol en su lugar,
 * y una capa de nubes generada que se mueve con el viento y proyecta sombras que corren por el suelo.
 * Cada formación tiene su propio aire: limpio en el desierto, con ceniza en Toqui, húmedo en la Patagonia.
 */
export interface SkyLook { turbidity: number; rayleigh: number; mie: number; luminance: number; cover: number; softness: number; cloud: string; scale: number }
export const SKY: Record<WorldId, SkyLook> = {
  tolar: { turbidity: 3.5, rayleigh: 1.9, mie: 0.004, luminance: 1, cover: 0.32, softness: 0.22, cloud: "#ffffff", scale: 1 },
  hornitos: { turbidity: 6, rayleigh: 2.2, mie: 0.005, luminance: 1, cover: 0.42, softness: 0.25, cloud: "#fffaf2", scale: 1.2 },
  toqui: { turbidity: 14, rayleigh: 0.9, mie: 0.012, luminance: 0.9, cover: 0.68, softness: 0.4, cloud: "#c9c9c6", scale: 1.6 },
  "dorotea-superior": { turbidity: 8, rayleigh: 2.6, mie: 0.006, luminance: 1, cover: 0.52, softness: 0.24, cloud: "#ffffff", scale: 0.9 },
  "dorotea-inferior": { turbidity: 9, rayleigh: 2.2, mie: 0.007, luminance: 1, cover: 0.5, softness: 0.3, cloud: "#f4f7f2", scale: 1.1 }
};

const PERIOD = 16, SIZE = 512;
const cloudCache = new Map<string, ImageData>();
/** Ruido fractal que se repite sin costuras (las nubes pueden correr para siempre). */
function cloudImage(cover: number, softness: number, seed: number): ImageData {
  const key = `${cover}|${softness}|${seed}`; const hit = cloudCache.get(key); if (hit) return hit;
  const hash = (x: number, y: number, p: number) => { x = ((x % p) + p) % p; y = ((y % p) + p) % p; const s = Math.sin(x * 127.1 + y * 311.7 + seed * 17.3) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number, p: number) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (hash(xi, yi, p) * (1 - u) + hash(xi + 1, yi, p) * u) * (1 - v) + (hash(xi, yi + 1, p) * (1 - u) + hash(xi + 1, yi + 1, p) * u) * v; };
  const img = new ImageData(SIZE, SIZE), d = img.data;
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    let s = 0, a = 0.5, f = 1, x = i / SIZE * PERIOD, y = j / SIZE * PERIOD;
    for (let o = 0; o < 6; o++) { s += noise(x * f, y * f, PERIOD * f) * a; f *= 2; a *= 0.5; }
    const c = Math.min(1, Math.max(0, (s - (1 - cover) * 0.75 - 0.12) / softness));
    const k = (j * SIZE + i) * 4, shade = 255 - Math.round((1 - c) * 18);   // bordes algo más grises: volumen
    d[k] = d[k + 1] = d[k + 2] = shade; d[k + 3] = Math.round(c * c * (3 - 2 * c) * 255);
  }
  cloudCache.set(key, img); return img;
}

export interface SkyRig {
  dome: Mesh; clouds: Mesh; cloudTexture: DynamicTexture; material: SkyMaterial;
  /** desplazamiento de las nubes (también lo usan sus sombras en el suelo) */
  readonly offset: { u: number; v: number }; readonly span: number;
  /** elevación del sol en radianes (negativa = de noche), 0..1 atardecer, 0..1 lluvia */
  setState: (elevation: number, dusk: number, night: number, rain: number) => void;
  update: (dt: number, wind: number) => void;
  sunElevation: number;
}

export function makeRealSky(scene: Scene, root: TransformNode, id: WorldId, h: Habitat, sun: DirectionalLight): SkyRig {
  const L = SKY[id];
  const dome = MeshBuilder.CreateSphere(`sky-${id}`, { diameter: 820, segments: 32, sideOrientation: Mesh.BACKSIDE }, scene);
  const mat = new SkyMaterial(`sky-mat-${id}`, scene);
  mat.backFaceCulling = false; mat.useSunPosition = true; mat.turbidity = L.turbidity; mat.rayleigh = L.rayleigh;
  mat.mieCoefficient = L.mie; mat.mieDirectionalG = 0.82; mat.luminance = L.luminance; mat.fogEnabled = false;
  dome.material = mat; dome.infiniteDistance = true; dome.isPickable = false; dome.parent = root;
  // dirección del sol del hábitat: de ahí sale su azimut y su altura de día
  const d = new Vector3(...h.sun.dir).normalize().scale(-1);
  const azimuth = Math.atan2(d.z, d.x), dayElevation = Math.asin(Math.max(0.2, d.y));
  const setSun = (elev: number) => {
    const c = Math.cos(elev);
    mat.sunPosition = new Vector3(Math.cos(azimuth) * c, Math.sin(elev), Math.sin(azimuth) * c).scale(100);
    if (elev > 0.03) sun.direction = mat.sunPosition.scale(-1).normalize();   // sombras largas al atardecer
  };
  setSun(dayElevation);

  // capa de nubes: un techo curvo muy grande que se pierde en la bruma del horizonte
  const cloudTexture = new DynamicTexture(`clouds-${id}`, { width: SIZE, height: SIZE }, scene, true);
  (cloudTexture.getContext() as CanvasRenderingContext2D).putImageData(cloudImage(L.cover, L.softness, id.length * 13), 0, 0);
  cloudTexture.update(); cloudTexture.hasAlpha = true; cloudTexture.wrapU = cloudTexture.wrapV = Texture.WRAP_ADDRESSMODE;
  // (cabe dentro del plano lejano de la cámara y se desvanece en los bordes: sin cortes en el cielo)
  const span = 1500 * L.scale, N = 48, R0 = 640, pos: number[] = [], uv: number[] = [], idx: number[] = [], col: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = (i / N - 0.5) * 2 * R0, z = (j / N - 0.5) * 2 * R0, r = Math.min(1, Math.hypot(x, z) / R0);
    pos.push(x, 200 - r * r * 175, z); uv.push(x / span, z / span);
    const fade = 1 - Math.min(1, Math.max(0, (r - 0.45) / 0.5)); col.push(1, 1, 1, fade * fade * (3 - 2 * fade));
    if (i < N && j < N) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  const clouds = new Mesh(`clouds-${id}`, scene); const vd = new VertexData(); vd.positions = pos; vd.uvs = uv; vd.indices = idx; vd.colors = col;
  const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm); vd.normals = nrm; vd.applyToMesh(clouds); clouds.hasVertexAlpha = true; clouds.useVertexColors = true;
  const cm = new StandardMaterial(`clouds-mat-${id}`, scene);
  cm.diffuseTexture = cloudTexture; cm.useAlphaFromDiffuseTexture = true; cm.disableLighting = true; cm.emissiveColor = Color3.FromHexString(L.cloud);
  cm.backFaceCulling = false; cm.disableDepthWrite = true; cm.fogEnabled = true;
  clouds.material = cm; clouds.isPickable = false; clouds.parent = root; clouds.alphaIndex = 1;
  // con la cámara en movimiento, el techo de nubes la acompaña (como el cielo real)
  clouds.infiniteDistance = true;

  const base = Color3.FromHexString(L.cloud), tmp = new Color3();
  const offset = { u: 0, v: 0 };
  const rig: SkyRig = {
    dome, clouds, cloudTexture, material: mat, offset, span, sunElevation: dayElevation,
    setState: (elev, dusk, night, rain) => {
      rig.sunElevation = elev; setSun(elev);
      mat.turbidity = L.turbidity + rain * 8 + dusk * 2; mat.luminance = Math.max(0.05, L.luminance * (1 - 0.5 * night));
      // nubes: blancas de día, doradas y rosadas al atardecer, azul oscuro de noche, grises con lluvia
      Color3.LerpToRef(base, new Color3(1, 0.62, 0.48), dusk * 0.8, tmp);
      Color3.LerpToRef(tmp, new Color3(0.08, 0.1, 0.16), night * 0.92, tmp);
      Color3.LerpToRef(tmp, new Color3(0.5, 0.52, 0.55), rain * 0.65 * (1 - night), tmp);
      cm.emissiveColor.copyFrom(tmp); cm.alpha = Math.min(1, 0.92 + rain * 0.2);
      // al llover el cielo se cubre
      cloudTexture.level = 1;
    },
    update: (dt, wind) => {
      offset.u += dt * (0.0016 + wind * 0.002); offset.v += dt * 0.0006;
      cloudTexture.uOffset = offset.u; cloudTexture.vOffset = offset.v;
    }
  };
  return rig;
}
