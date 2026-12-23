import {
  Color3,
  DynamicTexture,
  ImageProcessingConfiguration,
  Mesh,
  StandardMaterial,
  VertexData,
  type Scene
} from "@babylonjs/core";
import type { GameContext } from "../context";

/** Enlace tolerante con las sombras de nubes del suelo (lo conecta el modulo del terreno). */
export interface CloudShadowHook {
  /** Intensidad 0..~0.2 (uS en el original). */
  setStrength(v: number): void;
  /** Tiempo de desplazamiento (uT en el original). */
  setTime(v: number): void;
}

export interface CloudLayer {
  mesh: Mesh;
  /** Opacidad base de la capa (sin lluvia). */
  base: number;
}

/** Carácter sonoro de un mundo (todo proceduralmente, sin archivos de audio). */
export interface AmbientProfile {
  /** Viento: nivel, frecuencia central, resonancia y cuánto varían las ráfagas. */
  wind: number; windF: number; windQ: number; gust: number;
  /** Agua corriendo (0 si el mundo no tiene). */
  water: number;
  /** Zumbido de insectos de día/atardecer y retumbar lejano. */
  insects: number; rumble: number;
  /** Pájaros: cada cuántos segundos (0 = ninguno), rango de tonos (Hz). */
  bird: number; birdLo: number; birdHi: number;
  /** Ranas (de noche o con humedad). */
  frog: number;
}

export interface AudioState {
  ctx: AudioContext;
  master: GainNode;
  rainG: GainNode;
  cricG: GainNode;
  /** Zumbido de insectos y retumbar lejano del mundo (el volumen lo ajusta cada cuadro). */
  insG: GainNode;
  rumG: GainNode;
  prof: AmbientProfile;
  /** Sonidos grabados, cuando ya llegaron (null: suena la síntesis). */
  samples: import("./samples").Samples | null;
  /** Nivel de la lluvia por cuadro (cambia al pasar de la síntesis a la grabación). */
  rainK: number;
  timer: number | null;
  /** Temporizador de las voces sueltas (pájaros, ranas). */
  ambT: number | null;
}

/** Estado interno compartido entre los modulos de atmosfera de un mundo. */
export interface AtmosState {
  /** 0..1 cuanto se ven las estrellas (lo escribe daynight). */
  star: number;
  /** Color multiplicador actual del domo (dia/atardecer/noche); lo leen las nubes. */
  dome: Color3;
  clouds: CloudLayer[];
  noTone: ImageProcessingConfiguration;
  audio: AudioState | null;
  cloudShadow: CloudShadowHook | null;
  /** Deseo del usuario sobre los efectos de pantalla completa (afilado/color final). */
  postUser: boolean;
  postApply: (() => void) | null;
  /** Modo ligero del filtro final (sin multimuestreo): último recurso del gobernador de rendimiento. */
  postLite: ((on: boolean) => void) | null;
  /** Exposicion base (ACES) sobre la que daynight aplica el oscurecimiento por lluvia. */
  exposure: number;
}

const states = new WeakMap<GameContext, AtmosState>();

export function atmosState(ctx: GameContext): AtmosState {
  let s = states.get(ctx);
  if (!s) {
    s = {
      star: 0,
      dome: new Color3(1, 1, 1),
      clouds: [],
      noTone: new ImageProcessingConfiguration(),
      audio: null,
      cloudShadow: null,
      postUser: true,
      postApply: null,
      postLite: null,
          exposure: 0.6  // bajo por defecto para equipos bajos; sube a 1 con ?exposure=1 si quieres
    };
    s.noTone.toneMappingEnabled = false;
    s.noTone.isEnabled = false;
    states.set(ctx, s);
  }
  return s;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("Canvas 2D no disponible");
  return { c, g };
}

export function canvasTexture(scene: Scene, name: string, canvas: HTMLCanvasElement, mips = true): DynamicTexture {
  const t = new DynamicTexture(name, canvas, scene, mips);
  t.hasAlpha = true;
  t.update(true);
  return t;
}

/** Material sin luz ni tone mapping (equivale a MeshBasicMaterial con toneMapped:false y fog:false). */
export function unlitMaterial(ctx: GameContext, name: string, tex: DynamicTexture | null, color = Color3.White()): StandardMaterial {
  const m = new StandardMaterial(name, ctx.scene);
  m.disableLighting = true;
  m.specularColor = Color3.Black();
  m.emissiveColor = color.clone();
  m.diffuseColor = Color3.Black();
  if (tex) {
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
  }
  m.backFaceCulling = false;
  m.fogEnabled = false;
  m.imageProcessingConfiguration = atmosState(ctx).noTone;
  return m;
}

/** Banda de esfera vista desde dentro (como SphereGeometry(r, seg, rings, 0, 2PI, th0*PI, (th1-th0)*PI) de three.js). */
export function domeBand(name: string, scene: Scene, r: number, th0: number, th1: number, seg: number, rings: number): Mesh {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const th = (th0 + ((th1 - th0) * j) / rings) * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const ph = (i / seg) * Math.PI * 2;
      const x = -Math.cos(ph) * Math.sin(th);
      const y = Math.cos(th);
      const z = Math.sin(ph) * Math.sin(th);
      pos.push(x * r, y * r, z * r);
      nor.push(-x, -y, -z);
      uv.push(i / seg, 1 - j / rings);
    }
  }
  const row = seg + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * row + i;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nor;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}
