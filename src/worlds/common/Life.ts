import {
  Color3, Color4, DynamicTexture, Material, MaterialPluginBase, Mesh, MeshBuilder, ParticleSystem, PBRMaterial,
  Scene, StandardMaterial, Texture, Vector3, type AbstractMesh, type Camera, type UniformBuffer
} from "@babylonjs/core";
import type { WorldId } from "../../domain/worlds";
import type { QualityLevel } from "../../quality";
import type { BuiltWorld } from "./ProceduralWorld";
import { WATER_LEVEL } from "./HabitatTerrain";

/**
 * Vida del mundo: viento que mece helechos, frondas y copas; sombras de nubes que corren por el suelo;
 * agua con oleaje, reflejos del cielo y anillos; libélulas sobre el agua; y polvo, polen o ceniza flotando.
 */
const W = { time: 0, strength: 0.3, dirX: 0.8, dirZ: 0.6, cloudU: 0, cloudV: 0, cloudSpan: 1500, cloudStrength: 0.35 };

// ---------------------------------------------------------------- viento en el vértice
class WindPlugin extends MaterialPluginBase {
  constructor(material: Material, private amp: number) { super(material, "HuellasWind", 200, {}); this._enable(true); }
  getClassName(): string { return "HuellasWindPlugin"; }
  isCompatible(): boolean { return true; }
  getUniforms() { return { ubo: [{ name: "windParams", size: 4, type: "vec4" }, { name: "windAmp", size: 1, type: "float" }], vertex: "uniform vec4 windParams;\nuniform float windAmp;" }; }
  bindForSubMesh(ubo: UniformBuffer): void { ubo.updateFloat4("windParams", W.time, W.strength, W.dirX, W.dirZ); ubo.updateFloat("windAmp", this.amp); }
  getCustomCode(shaderType: string) {
    if (shaderType !== "vertex") return null;
    return { CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      { float hh = max(worldPos.y - finalWorld[3].y, 0.0); float ph = finalWorld[3].x * 0.21 + finalWorld[3].z * 0.17;
        float w = sin(windParams.x * 1.7 + ph) * 0.6 + sin(windParams.x * 4.1 + ph * 1.9) * 0.22 + windParams.y;
        worldPos.xz += windParams.zw * (w * windAmp * pow(hh, 1.5));
        worldPos.y -= abs(w) * windAmp * hh * 0.15; }` };
  }
}

// ---------------------------------------------------------------- sombras de nubes (solo bloquean el sol directo)
class CloudShadowPlugin extends MaterialPluginBase {
  constructor(material: Material, private tex: Texture) { super(material, "HuellasCloudShadow", 210, {}); this._enable(true); }
  getClassName(): string { return "HuellasCloudShadowPlugin"; }
  isCompatible(): boolean { return true; }
  getSamplers(samplers: string[]): void { samplers.push("cloudShadowSampler"); }
  getUniforms() { return { ubo: [{ name: "cloudShadow", size: 4, type: "vec4" }], fragment: "uniform vec4 cloudShadow;" }; }
  bindForSubMesh(ubo: UniformBuffer): void { ubo.updateFloat4("cloudShadow", W.cloudU, W.cloudV, 1 / W.cloudSpan, W.cloudStrength); ubo.setTexture("cloudShadowSampler", this.tex); }
  getCustomCode(shaderType: string) {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: "uniform sampler2D cloudShadowSampler;",
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        { float cs = texture2D(cloudShadowSampler, vPositionW.xz * cloudShadow.z + cloudShadow.xy).a;
          finalDiffuse *= 1.0 - cs * cloudShadow.w; }`
    };
  }
}

// ---------------------------------------------------------------- texturas generadas
function normalMap(scene: Scene, name: string, seed: number, freq: number): DynamicTexture {
  const N = 256, tex = new DynamicTexture(name, { width: N, height: N }, scene, true), g = tex.getContext() as CanvasRenderingContext2D;
  const P = freq, hash = (x: number, y: number, p: number) => { x = ((x % p) + p) % p; y = ((y % p) + p) % p; const s = Math.sin(x * 127.1 + y * 311.7 + seed) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number, p: number) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (hash(xi, yi, p) * (1 - u) + hash(xi + 1, yi, p) * u) * (1 - v) + (hash(xi, yi + 1, p) * (1 - u) + hash(xi + 1, yi + 1, p) * u) * v; };
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i / N * P, y = j / N * P; H[j * N + i] = noise(x, y, P) * 0.6 + noise(x * 2, y * 2, P * 2) * 0.3 + noise(x * 4, y * 4, P * 4) * 0.1; }
  const img = g.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const hx = H[j * N + ((i + 1) % N)] - H[j * N + ((i - 1 + N) % N)], hy = H[((j + 1) % N) * N + i] - H[((j - 1 + N) % N) * N + i];
    const nx = -hx * 6, ny = -hy * 6, l = Math.hypot(nx, ny, 1), k = (j * N + i) * 4;
    img.data[k] = (nx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0); tex.update(false); tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE; return tex;
}
function dot(scene: Scene, name: string): DynamicTexture {
  const t = new DynamicTexture(name, { width: 64, height: 64 }, scene, false), g = t.getContext() as CanvasRenderingContext2D, gr = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); t.update(); t.hasAlpha = true; return t;
}

const MOTES: Record<WorldId, { color: [number, number, number, number]; size: [number, number]; fall: number; n: number }> = {
  tolar: { color: [0.95, 0.66, 0.45, 0.45], size: [0.02, 0.06], fall: -0.02, n: 90 },          // polvo rojo en el aire
  hornitos: { color: [1, 0.97, 0.9, 0.35], size: [0.02, 0.05], fall: -0.01, n: 70 },           // polvo claro de caliza
  toqui: { color: [0.82, 0.82, 0.8, 0.7], size: [0.03, 0.09], fall: 0.35, n: 160 },            // ceniza volcánica cayendo
  "dorotea-superior": { color: [1, 1, 1, 0.35], size: [0.02, 0.05], fall: 0.02, n: 70 },        // brisa del mar
  "dorotea-inferior": { color: [0.92, 1, 0.6, 0.55], size: [0.02, 0.05], fall: -0.015, n: 120 } // esporas de helechos en la luz
};

export interface Life { update: (dt: number, wind: number, night: number, rain: number) => void; dispose: () => void }

export function bringToLife(scene: Scene, built: BuiltWorld, id: WorldId, level: QualityLevel, camera: () => Camera): Life {
  const disposers: (() => void)[] = [];
  const sun = new Vector3(...built.habitat.sun.dir); W.dirX = -sun.x; W.dirZ = -sun.z; const dl = Math.hypot(W.dirX, W.dirZ) || 1; W.dirX /= dl; W.dirZ /= dl;
  W.cloudSpan = built.sky.span;
  const fancy = level !== "baja";

  // ---- viento en plantas (materiales físicos)
  if (fancy) {
    const done = new Set<Material>();
    for (const m of scene.meshes) {
      const mat = m.material; if (!mat || done.has(mat) || !(mat instanceof PBRMaterial)) continue;
      const tag = `${m.name} ${String((m.metadata as { asset?: string } | null)?.asset ?? "")}`;
      const amp = /fern|frond/.test(tag) ? 0.05 : /young/.test(tag) ? 0.012 : /araucaria|crown/.test(tag) ? 0.0025 : 0;
      if (!amp || /trunk/.test(tag)) continue;
      new WindPlugin(mat, amp); done.add(mat);
    }
    // sombras de nubes sobre el suelo y las montañas
    for (const m of scene.meshes) if (/-terrain$|^mountains-/.test(m.name) && m.material instanceof PBRMaterial) new CloudShadowPlugin(m.material, built.sky.cloudTexture);
  }

  // ---- agua viva: oleaje que avanza, reflejos del cielo (capa transparente) y orillas claras
  const waterMats = new Set<Material>();
  built.water.meshes.forEach((m) => m.material && waterMats.add(m.material));
  for (const mat of waterMats) {
    if (mat instanceof PBRMaterial && fancy) {
      const pond = /pond/.test(mat.name);
      const b1 = normalMap(scene, `water-n1-${mat.name}`, 3, 8), b2 = normalMap(scene, `water-n2-${mat.name}`, 9, 16);
      b1.uScale = pond ? 6 : 2.2; b1.vScale = pond ? 6 : 1; b2.uScale = pond ? 11 : 4.5; b2.vScale = pond ? 11 : 2; b1.level = 0.35; b2.level = 0.45;
      mat.bumpTexture = b1; mat.roughness = 0.12; mat.metallic = 0; mat.albedoColor = mat.albedoColor.scale(0.85);
      mat.clearCoat.isEnabled = true; mat.clearCoat.intensity = 1; mat.clearCoat.roughness = 0.03; mat.clearCoat.bumpTexture = b2;
      mat.alpha = pond ? 0.9 : 0.84; mat.environmentIntensity = 1.6;
      disposers.push(() => { b1.dispose(); b2.dispose(); });
      (mat.metadata ??= {}).flow = { b1, b2, pond };
    }
  }

  // ---- anillos en el agua (peces y gotas)
  const ringMat = new StandardMaterial(`ripple-${id}`, scene); ringMat.disableLighting = true; ringMat.emissiveColor = new Color3(0.85, 0.92, 0.95); ringMat.alpha = 0; ringMat.fogEnabled = true;
  const rings = Array.from({ length: fancy ? 8 : 3 }, (_, i) => {
    const r = MeshBuilder.CreateTorus(`ripple-${id}-${i}`, { diameter: 1, thickness: 0.035, tessellation: 32 }, scene);
    const m = ringMat.clone(`ripple-mat-${id}-${i}`); r.material = m; r.isPickable = false; r.isVisible = false;
    return { r, m, t: -Math.random() * 6 };
  });
  const waterSpots = (): [number, number] | null => {
    const c = camera().globalPosition;
    for (let k = 0; k < 20; k++) { const x = c.x + (Math.random() - 0.5) * 40, z = c.z + (Math.random() - 0.5) * 40; if (built.terrain.inWater(x, z)) return [x, z]; }
    return null;
  };

  // ---- libélulas sobre el agua (existían desde mucho antes que los dinosaurios)
  const flyMat = new StandardMaterial(`dragonfly-${id}`, scene); flyMat.diffuseColor = new Color3(0.15, 0.35, 0.45); flyMat.emissiveColor = new Color3(0.05, 0.12, 0.15); flyMat.specularColor = new Color3(0.6, 0.6, 0.6);
  const wingMat = new StandardMaterial(`dragonfly-wing-${id}`, scene); wingMat.diffuseColor = new Color3(0.85, 0.92, 1); wingMat.alpha = 0.45; wingMat.backFaceCulling = false; wingMat.specularColor = new Color3(1, 1, 1);
  const flies = Array.from({ length: fancy ? 10 : 4 }, (_, i) => {
    const root = new Mesh(`dragonfly-${id}-${i}`, scene);
    const body = MeshBuilder.CreateCylinder(`dragonfly-body-${i}`, { height: 0.09, diameter: 0.012, tessellation: 5 }, scene); body.rotation.x = Math.PI / 2; body.parent = root; body.material = flyMat;
    const wings = [0, 1].map((k) => { const w = MeshBuilder.CreatePlane(`dragonfly-wing-${i}-${k}`, { width: 0.13, height: 0.025 }, scene); w.rotation.x = Math.PI / 2; w.position.z = 0.012 - k * 0.022; w.parent = root; w.material = wingMat; return w; });
    [root, body, ...wings].forEach((m) => { m.isPickable = false; });
    return { root, wings, target: new Vector3(), pause: 0, seed: i * 1.7 };
  });
  flies.forEach((f) => { const s = waterSpots(); f.root.position.set(s ? s[0] : 0, WATER_LEVEL + 0.6, s ? s[1] : 0); f.target.copyFrom(f.root.position); });

  // ---- partículas en el aire: polvo, polen, esporas o ceniza según el mundo
  const M = MOTES[id], ps = new ParticleSystem(`motes-${id}`, Math.round(M.n * (fancy ? 1 : 0.4)), scene);
  ps.particleTexture = dot(scene, `mote-${id}`);
  ps.emitter = Vector3.Zero(); ps.minEmitBox = new Vector3(-12, -1.2, -12); ps.maxEmitBox = new Vector3(12, 4, 12);
  ps.color1 = new Color4(...M.color); ps.color2 = new Color4(M.color[0], M.color[1], M.color[2], M.color[3] * 0.6); ps.colorDead = new Color4(M.color[0], M.color[1], M.color[2], 0);
  ps.minSize = M.size[0]; ps.maxSize = M.size[1]; ps.minLifeTime = 4; ps.maxLifeTime = 9; ps.emitRate = ps.getCapacity() / 6;
  ps.direction1 = new Vector3(-0.2, -M.fall - 0.05, -0.2); ps.direction2 = new Vector3(0.2, -M.fall + 0.05, 0.2); ps.minEmitPower = 0.15; ps.maxEmitPower = 0.35;
  ps.blendMode = ParticleSystem.BLENDMODE_STANDARD; ps.gravity = Vector3.Zero(); ps.updateSpeed = 0.016;
  ps.start();

  return {
    update: (dt, wind, night, rain) => {
      const t = Math.min(0.1, dt);
      W.time += t; W.strength = wind; W.cloudU = built.sky.offset.u; W.cloudV = built.sky.offset.v; W.cloudStrength = 0.38 * (1 - night) * (1 - 0.6 * rain);
      // corriente y oleaje
      for (const mat of waterMats) {
        const f = (mat.metadata as { flow?: { b1: Texture; b2: Texture; pond: boolean } } | null)?.flow;
        if (f) { f.b1.uOffset -= t * (f.pond ? 0.01 : 0.09); f.b1.vOffset += t * 0.004 * (1 + wind); f.b2.uOffset += t * (f.pond ? 0.013 : -0.05) * (1 + wind); f.b2.vOffset -= t * 0.008; }
      }
      if (built.water.flow) built.water.flow.uOffset -= t * 0.06;
      // anillos
      for (const r of rings) {
        r.t += t;
        if (r.t > 0 && !r.r.isVisible) { const s = waterSpots(); if (s) { r.r.position.set(s[0], WATER_LEVEL + 0.02, s[1]); r.r.isVisible = true; r.t = 0; } else r.t = -2; }
        if (r.r.isVisible) { const k = r.t / 2.4; r.r.scaling.setAll(0.2 + k * 2.2); r.m.alpha = Math.max(0, 0.55 * (1 - k)); if (k >= 1) { r.r.isVisible = false; r.t = -1 - Math.random() * 5 * (1 - rain * 0.8); } }
      }
      // libélulas: vuelos cortos y quiebres bruscos, de día
      for (const f of flies) {
        f.root.setEnabled(night < 0.5 && rain < 0.6);
        if (!f.root.isEnabled()) continue;
        const p = f.root.position;
        if (f.pause > 0) { f.pause -= t; p.y += Math.sin(W.time * 9 + f.seed) * 0.002; }
        else {
          const d = f.target.subtract(p), l = d.length();
          if (l < 0.15) { f.pause = 0.4 + Math.random() * 1.6; const s = waterSpots(); if (s) f.target.set(s[0], WATER_LEVEL + 0.25 + Math.random() * 1.1, s[1]); else f.target.set(p.x + (Math.random() - 0.5) * 3, WATER_LEVEL + 0.6, p.z + (Math.random() - 0.5) * 3); if (Vector3.Distance(f.target, p) > 9) f.target.copyFrom(p.add(f.target.subtract(p).normalize().scale(9))); }
          else { p.addInPlace(d.scaleInPlace(Math.min(1, (3.5 * t) / l))); f.root.rotation.y = Math.atan2(f.target.x - p.x, f.target.z - p.z); }
        }
        const flap = Math.sin(W.time * 90 + f.seed) * 0.5; f.wings[0].rotation.z = flap; f.wings[1].rotation.z = -flap;
      }
      // partículas alrededor del jugador, empujadas por el viento
      const c = camera().globalPosition; (ps.emitter as Vector3).copyFrom(c);
      ps.gravity.set(W.dirX * wind * 0.25, -M.fall * 0.3 - rain * 0.5, W.dirZ * wind * 0.25);
      ps.emitRate = (ps.getCapacity() / 6) * (1 - 0.7 * rain);
    },
    dispose: () => { ps.dispose(); disposers.forEach((d) => d()); }
  };
}

export const isWaterMesh = (m: AbstractMesh) => /^water/.test(m.name);
