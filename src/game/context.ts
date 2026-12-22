import type {
  AbstractMesh,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Mesh,
  Scene,
  ShadowGenerator,
  TransformNode,
  UniversalCamera,
  Vector3
} from "@babylonjs/core";
import type { Quality, WorldConfig } from "./config";

export type TimeOfDay = "dia" | "atardecer" | "noche" | "amanecer";

export interface DinoAgent {
  id: string;
  /** Nodo raíz (posición en el mundo; y = suelo). */
  root: TransformNode;
  /** Radio de colisión en metros (para que el jugador no los traspase). */
  radius: number;
  /** Largo del dinosaurio en metros. */
  length: number;
  /** Posición horizontal actual. */
  readonly x: number;
  readonly z: number;
  /** Campos opcionales que rellena el módulo de dinosaurios. */
  name?: string;
  ready?: boolean;
  /** Bramido: boca abierta y cabeza alzada durante `s` segundos. */
  roar?(s: number): void;
  /** Malla invisible (cilindro) para apuntar/tocar al dinosaurio; metadata.dino = este agente. */
  hit?: AbstractMesh | null;
  /** Abre la ficha delante del jugador. */
  inspect?(): void;
  closeCard?(): void;
}

/** Ficha (infografía) que abre el módulo de dinosaurios. */
export interface InfoCardApi {
  readonly visible: boolean;
  readonly mesh: AbstractMesh | null;
  readonly dino: DinoAgent | null;
  /** Instante (performance.now) en que se abrió. */
  readonly openedAt: number;
  close(): void;
}

export interface TerrainApi {
  ready: boolean;
  /** Altura del suelo (y) en (x, z); 0 mientras el terreno no esté listo. */
  groundY(x: number, z: number): number;
  /** Zona del terreno donde se puede estar de pie (pendiente, bordes). */
  terrainOK(x: number, z: number): boolean;
  /** terrainOK + radio caminable del mundo (world.walk). */
  walkOK(x: number, z: number): boolean;
  /** Punto más llano cerca de (x,z) donde puede vivir un dinosaurio. */
  flatNear(x: number, z: number, radius: number, avoid?: { x: number; z: number; r?: number }[]): { x: number; z: number };
  /** Ejecuta cb cuando el terreno esté listo (inmediatamente si ya lo está o el mundo no tiene terreno). */
  whenReady(cb: () => void): void;
}

export interface WaterApi {
  /** Distancia al borde del agua más cercano (negativa = dentro del agua). */
  distTo(x: number, z: number): number;
}

export interface EnvState {
  mode: TimeOfDay;
  /** 0..1 intensidad de lluvia actual. */
  rain: number;
  rainOn: boolean;
  mute: boolean;
  /** Valor de viento compartido (lo escribe sky-life/atmos, lo leen flora y fx). */
  wind: number;
}

export interface NavApi {
  /** Camina (con colisiones) hasta el punto (x, z) del mundo. */
  walkTo(x: number, z: number): void;
  /** True si el jugador está caminando hacia un destino. */
  readonly walking: boolean;
  /** Bloquea o libera la navegación (p. ej. mientras hay un panel abierto). */
  enabled: boolean;
}

/**
 * Contexto compartido de un mundo. Se usa sistema de coordenadas DERECHO
 * (`scene.useRightHandedSystem = true`) para que las posiciones, sentidos y
 * direcciones del sol sean idénticos a los del A-Frame original (-Z = adelante).
 */
export interface GameContext {
  engine: Engine;
  scene: Scene;
  canvas: HTMLCanvasElement;
  world: WorldConfig;
  worldKey: string;
  quality: Quality;
  /** Nodo que se mueve por el mundo (posición del jugador en el suelo). */
  rig: TransformNode;
  /** Cámara hija del rig, a 1.4 m de altura. */
  camera: UniversalCamera;
  lights: { hemi: HemisphericLight; sun: DirectionalLight };
  shadow: { generator: ShadowGenerator | null };
  terrain: TerrainApi;
  water: WaterApi;
  /** Cúpula del cielo (la rellena world/sky.ts). `setTint` recibe el color del día/noche (se multiplica por world.skyTint). */
  sky?: { dome: Mesh; setTint(rgb: [number, number, number]): void; setStars(v: number): void };
  dinos: DinoAgent[];
  /** Objetos activables por mirada fija (portada y botones 3D); los lee gaze-dwell. */
  hotspots: Hotspot[];
  env: EnvState;
  nav: NavApi;
  /** Ficha de dinosaurio (la crea el módulo de dinosaurios). */
  card?: InfoCardApi;
  /** Bus de eventos: "terrain-ready", "tod" (detail = EnvState), "dino-tap" (detail = DinoAgent), "enter-vr", "exit-vr". */
  events: EventTarget;
  /** Registra una función por cuadro: (dt en segundos, tiempo acumulado en segundos). */
  onFrame(fn: (dt: number, t: number) => void): void;
  /** Registra una limpieza que se ejecuta al salir del mundo. */
  onDispose(fn: () => void): void;
  /** Posición del jugador en el mundo (rig). */
  playerPosition(): Vector3;
  /** Resuelve una URL de recurso relativa a la raíz publicada (img/..., models/...). */
  asset(path: string): string;
}

export type SetupFn = (ctx: GameContext) => void | Promise<void>;

/** Objeto mirable/tocable con mirada fija (botones 3D, casillas de la portada). */
export interface Hotspot {
  mesh: import("@babylonjs/core").AbstractMesh;
  /** Segundos de mirada fija para activarlo. */
  secs: number;
  go: () => void;
  /** Se llama con true/false según la mirada esté o no sobre el objeto. */
  on: (v: boolean) => void;
}
