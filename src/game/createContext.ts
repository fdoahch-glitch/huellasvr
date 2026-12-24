import { aplicarAniso } from "./controls/aniso";
import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Scene,
  TransformNode,
  UniversalCamera,
  Vector3
} from "@babylonjs/core";
import type { GameContext } from "./context";
import { EYE_HEIGHT, buildDinoList, detectQuality, publishedWorlds, type WorldConfig } from "./config";

export const assetUrl = (path: string): string => new URL(path, document.baseURI).href;

export function parseSun(pos: string): Vector3 {
  const [x, y, z] = pos.split(/\s+/).map(Number);
  return new Vector3(x, y, z);
}

/**
 * Crea escena, motor, cámara, luces y el contexto vacío. Los módulos (terreno, agua, flora,
 * dinosaurios, controles, efectos…) rellenan después `ctx.terrain`, `ctx.water`, `ctx.nav`, `ctx.dinos`, etc.
 */
export function createContext(canvas: HTMLCanvasElement, worldKey: string, engine?: Engine): GameContext {
  const world: WorldConfig | undefined = publishedWorlds[worldKey];
  if (!world) throw new Error(`Mundo desconocido: ${worldKey}`);
  const quality = detectQuality();
  // Suavizado de bordes (MSAA): la versión web original lo usa siempre. Aquí queda activo solo en PC con calidad alta
  // (en celular cuesta GPU); se puede forzar con ?aa=1 o apagar con ?aa=0.
  const aaParam = new URLSearchParams(location.search).get("aa");
  const aa = aaParam ? aaParam === "1" : quality.name === "alta" && !/Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
  const eng = engine ?? new Engine(canvas, aa, {
      alpha: false, stencil: false, antialias: aa, powerPreference: /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) ? "low-power" : "high-performance",
    preserveDrawingBuffer: false, adaptToDeviceRatio: false
  });

  const scene = new Scene(eng);
  aplicarAniso(scene, quality.name === "baja");
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.55, 0.7, 0.8, 1);
  scene.ambientColor = new Color3(0, 0, 0);
  scene.skipPointerMovePicking = true;

  const rig = new TransformNode("rig", scene);
  const camera = new UniversalCamera("cam", new Vector3(0, EYE_HEIGHT, 0), scene);
  camera.parent = rig;
  camera.minZ = 0.2;   // más allá del hocico de un dinosaurio que olfatea; el casco de colisión mantiene la cámara fuera del cuerpo
  camera.maxZ = 250;
  camera.fov = (80 * Math.PI) / 180;
  camera.inputs.clear();
  camera.rotationQuaternion = null;

  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.diffuse = Color3.FromHexString(world.hemi.color);
  hemi.groundColor = Color3.FromHexString(world.hemi.ground);
  hemi.intensity = world.hemi.intensity;
  const sunPos = parseSun(world.sun.pos);
  const sun = new DirectionalLight("sun", sunPos.scale(-1).normalize(), scene);
  sun.position = sunPos;
  sun.diffuse = Color3.FromHexString(world.sun.color);
  sun.intensity = world.sun.intensity;

  const frameFns: ((dt: number, t: number) => void)[] = [];
  const disposers: (() => void)[] = [];
  let elapsed = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, eng.getDeltaTime() / 1000);
    elapsed += dt;
    for (const fn of frameFns) fn(dt, elapsed);
  });

  const ctx: GameContext = {
    engine: eng, scene, canvas, world, worldKey, quality, rig, camera,
    lights: { hemi, sun },
    shadow: { generator: null },
    terrain: {
      ready: true,
      groundY: () => 0,
      terrainOK: () => true,
      walkOK: (x, z) => !world.walk || Math.hypot(x, z) <= world.walk,
      flatNear: (x, z) => ({ x, z }),
      whenReady: (cb) => cb()
    },
    water: { distTo: () => 1e9 },
    dinos: [],
    hotspots: [],
    env: { mode: "dia", rain: 0, rainOn: false, mute: false, wind: 0 },
    nav: { walkTo: () => undefined, walking: false, enabled: true },
    events: new EventTarget(),
    onFrame: (fn) => { frameFns.push(fn); },
    onDispose: (fn) => { disposers.push(fn); },
    playerPosition: () => rig.position,
    asset: assetUrl
  };

  const dispose = (): void => {
    scene.onBeforeRenderObservable.remove(observer);
    for (const fn of disposers.splice(0).reverse()) { try { fn(); } catch (error) { console.warn(error); } }
    scene.dispose();
  };
  (ctx as GameContext & { dispose: () => void }).dispose = dispose;
  return ctx;
}

export type DisposableContext = GameContext & { dispose: () => void };

export { buildDinoList };
