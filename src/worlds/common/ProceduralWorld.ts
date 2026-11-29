import {
  Color3, Color4, DirectionalLight, DynamicTexture, HemisphericLight, Mesh, MeshBuilder,
  Scene, StandardMaterial, Texture, TransformNode, Vector3, VertexData
} from "@babylonjs/core";
import type { WorldDefinition, WorldId } from "../../domain/worlds";
import { getHabitat, type Habitat, type MountainRing } from "../../domain/habitats";
import { buildHabitatTerrain, WATER_LEVEL, type HabitatTerrain } from "./HabitatTerrain";
import { worldAssets } from "../../domain/worldAssets";
import { makeTexturedForest } from "./EnvAssets";
import { quality as qualitySetting } from "../../quality";

const color = (hex: string) => Color3.FromHexString(hex);
const assetUrl = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Área caminable: radio 30 m (60 m de ancho), con un anillo de bosque como borde natural. */
export const WALK_RADIUS = 30;

const terrains = new Map<WorldId, HabitatTerrain>();
/** Relieve del hábitat de cada mundo (se genera una vez y se reutiliza). */
export function habitatTerrain(id: WorldId): HabitatTerrain {
  let t = terrains.get(id);
  if (!t) { t = buildHabitatTerrain(getHabitat(id)); terrains.set(id, t); }
  return t;
}
/** Altura del suelo: la usan el terreno, la vegetación, los hitos, los dinosaurios y la cámara. */
export function terrainHeight(world: WorldDefinition, x: number, z: number): number {
  return habitatTerrain(world.id).heightAt(x, z);
}

function material(scene: Scene, name: string, hex: string, roughness = 1): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color(hex);
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  mat.specularPower = 32 / roughness;
  return mat;
}

// ---------------------------------------------------------------- terreno
function makeTerrain(scene: Scene, root: TransformNode, world: WorldDefinition, terrain: HabitatTerrain): Mesh {
  const N = terrain.segments, S = terrain.size, cell = S / N, G = worldAssets[world.id].ground;
  const positions: number[] = [], indices: number[] = [], colors: number[] = [], uvs: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * (N + 1) + i, px = -S / 2 + i * cell, pz = -S / 2 + j * cell;
    const elevation = terrain.heights[k];
    positions.push(px, elevation, pz);
    uvs.push(px, pz);
    // el color del terreno se reparte sobre la textura real (dividida por su color medio, como en el original)
    colors.push(terrain.colors[k * 3] / G.mean[0], terrain.colors[k * 3 + 1] / G.mean[1], terrain.colors[k * 3 + 2] / G.mean[2], 1);
    if (i < N && j < N) { const a = k, b = k + N + 1; indices.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const mesh = new Mesh(`${world.id}-terrain`, scene);
  const data = new VertexData();
  data.positions = positions; data.indices = indices; data.colors = colors; data.uvs = uvs;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  data.normals = normals; data.applyToMesh(mesh, false);
  const groundMaterial = material(scene, `${world.id}-ground`, "#ffffff");
  groundMaterial.backFaceCulling = false;
  groundMaterial.twoSidedLighting = true;
  groundMaterial.specularColor = new Color3(0.03, 0.03, 0.03);
  const detail = new Texture(assetUrl(G.d), scene), relief = new Texture(assetUrl(G.n), scene);
  for (const t of [detail, relief]) { t.uScale = t.vScale = 1 / G.size; t.anisotropicFilteringLevel = 8; }
  groundMaterial.diffuseTexture = detail;
  if (qualitySetting.level !== "baja") { groundMaterial.bumpTexture = relief; relief.level = 0.7; } else { relief.dispose(); detail.anisotropicFilteringLevel = 1; }
  mesh.material = groundMaterial;
  mesh.useVertexColors = true;
  mesh.parent = root;
  mesh.isPickable = true;
  mesh.freezeWorldMatrix();
  return mesh;
}

// ---------------------------------------------------------------- agua (hundida en el terreno, con corriente)
export interface WaterSurfaces { meshes: Mesh[]; flow: DynamicTexture | null }
function makeWater(scene: Scene, root: TransformNode, world: WorldDefinition, h: Habitat, terrain: HabitatTerrain): WaterSurfaces {
  const W = h.water, meshes: Mesh[] = [];
  const tex = new DynamicTexture(`water-tex-${world.id}`, { width: 256, height: 256 }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D, rand = seeded(7);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, W.edge); grad.addColorStop(0.25, W.mid); grad.addColorStop(0.5, W.center); grad.addColorStop(0.75, W.mid); grad.addColorStop(1, W.edge);
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 110; i++) {
    const x = rand() * 256, y = 8 + rand() * 240, l = 18 + rand() * 70;
    g.strokeStyle = `rgba(255,255,255,${0.08 + rand() * 0.16})`; g.lineWidth = 1 + rand() * 2;
    for (const o of [-256, 0, 256]) { g.beginPath(); g.moveTo(x + o, y); g.lineTo(x + o + l, y + (rand() - 0.5) * 2); g.stroke(); }
  }
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.MIRROR_ADDRESSMODE;
  const riverMat = new StandardMaterial(`water-${world.id}`, scene);
  riverMat.diffuseTexture = tex; riverMat.specularColor = new Color3(0.45, 0.45, 0.45); riverMat.specularPower = 48;
  riverMat.alpha = 0.88; riverMat.backFaceCulling = false;
  for (const [ri, r] of terrain.denseRivers.entries()) {
    const left: Vector3[] = [], right: Vector3[] = [], half = r.w * 0.62;
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i], q = r.pts[Math.min(r.pts.length - 1, i + 1)], o = r.pts[Math.max(0, i - 1)];
      let dx = q[0] - o[0], dz = q[1] - o[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      left.push(new Vector3(p[0] - dz * half, WATER_LEVEL, p[1] + dx * half));
      right.push(new Vector3(p[0] + dz * half, WATER_LEVEL, p[1] - dx * half));
    }
    const river = MeshBuilder.CreateRibbon(`water-river-${world.id}-${ri}`, { pathArray: [left, right], sideOrientation: Mesh.DOUBLESIDE }, scene);
    // coordenadas de textura a lo largo del río para que la corriente avance
    const uv: number[] = []; let acc = 0;
    for (let s = 0; s < 2; s++) { acc = 0; for (let i = 0; i < r.pts.length; i++) { if (i) acc += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); uv.push(acc / 12, s); } }
    river.setVerticesData("uv", uv);
    river.material = riverMat; river.parent = root; river.isPickable = false; meshes.push(river);
  }
  for (const [li, l] of h.terrain.lagoons.entries()) {
    const disc = MeshBuilder.CreateDisc(`water-pond-${world.id}-${li}`, { radius: 1, tessellation: 72, sideOrientation: Mesh.DOUBLESIDE }, scene);
    disc.rotation.x = Math.PI / 2; disc.scaling.set(l.rx, l.rz, 1); disc.position.set(l.x, WATER_LEVEL + 0.01, l.z);
    const mat = new StandardMaterial(`water-pond-mat-${world.id}-${li}`, scene);
    mat.diffuseColor = color(W.center); mat.specularColor = new Color3(0.5, 0.5, 0.5); mat.specularPower = 64; mat.alpha = 0.9; mat.backFaceCulling = false;
    disc.material = mat; disc.parent = root; disc.isPickable = false; meshes.push(disc);
  }
  return { meshes, flow: terrain.denseRivers.length ? tex : null };
}

// ---------------------------------------------------------------- cielo
function makeSky(scene: Scene, root: TransformNode, world: WorldDefinition, h: Habitat): { dome: Mesh; clouds: Mesh } {
  const dome = MeshBuilder.CreateSphere(`sky-${world.id}`, { diameter: 820, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
  const top = color(h.sky.top), hor = color(h.sky.horizon), pos = dome.getVerticesData("position")!, cols: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const t = smooth(-0.02, 0.55, pos[i + 1] / 410); const c = Color3.Lerp(hor, top, t);
    cols.push(c.r, c.g, c.b, 1);
  }
  dome.setVerticesData("color", cols);
  const skyMat = new StandardMaterial(`sky-mat-${world.id}`, scene);
  skyMat.disableLighting = true; skyMat.emissiveColor = Color3.Black(); skyMat.diffuseColor = Color3.White(); skyMat.fogEnabled = false; skyMat.backFaceCulling = false;
  // cielo fotográfico de cada mundo (el mismo del original); el degradado queda de respaldo mientras carga
  const skyTex = new Texture(assetUrl(`textures/${worldAssets[world.id].folder}/sky.jpg`), scene, true, true);
  skyTex.wrapU = Texture.WRAP_ADDRESSMODE; skyTex.wrapV = Texture.CLAMP_ADDRESSMODE; skyTex.vScale = 1.46; skyTex.vOffset = -0.05;   // nubes desde unos 5° sobre el horizonte
  skyMat.emissiveTexture = skyTex; skyMat.diffuseColor = Color3.Black();
  dome.material = skyMat; dome.useVertexColors = false; dome.isPickable = false; dome.infiniteDistance = true; dome.parent = root;
  // nubes que se mueven
  const ct = new DynamicTexture(`clouds-${world.id}`, { width: 1024, height: 256 }, scene, true);
  const g = ct.getContext() as CanvasRenderingContext2D, rand = seeded(77);
  g.clearRect(0, 0, 1024, 256);
  for (let i = 0; i < 30; i++) {
    const cx = rand() * 1024, cy = 50 + rand() * 150, w = 60 + rand() * 140;
    for (const o of [-1024, 0, 1024]) for (let k = 0; k < 6; k++) {
      const px = cx + o + (rand() - 0.5) * w, py = cy + (rand() - 0.5) * 18, r = w * (0.2 + rand() * 0.25);
      const gr = g.createRadialGradient(px, py, 1, px, py, r); gr.addColorStop(0, "rgba(255,255,255,0.6)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, r, r * 0.45, 0, 0, Math.PI * 2); g.fill();
    }
  }
  ct.update(); ct.hasAlpha = true; ct.wrapU = Texture.WRAP_ADDRESSMODE;
  const clouds = MeshBuilder.CreateCylinder(`clouds-${world.id}`, { height: 150, diameter: 760, tessellation: 48, cap: Mesh.NO_CAP, sideOrientation: Mesh.BACKSIDE }, scene);
  clouds.position.y = 120;
  const cm = new StandardMaterial(`clouds-mat-${world.id}`, scene);
  cm.diffuseTexture = ct; cm.useAlphaFromDiffuseTexture = true; cm.opacityTexture = ct; cm.disableLighting = true; cm.emissiveColor = Color3.White(); cm.fogEnabled = false; cm.backFaceCulling = false; cm.alpha = 0.75;
  clouds.material = cm; clouds.isPickable = false; clouds.parent = root; clouds.isVisible = false;   // las nubes vienen en la foto del cielo
  return { dome, clouds };
}

// ---------------------------------------------------------------- montañas 3D alrededor
function makeMountains(scene: Scene, root: TransformNode, world: WorldDefinition, M: MountainRing): { mesh: Mesh; smokeTop: Vector3 | null } {
  const rnd = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + M.seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x: number, y: number) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (rnd(xi, yi) * (1 - u) + rnd(xi + 1, yi) * u) * (1 - v) + (rnd(xi, yi + 1) * (1 - u) + rnd(xi + 1, yi + 1) * u) * v; };
  const ridged = (x: number, y: number, o: number) => { let s = 0, a = 0.5, f = 1, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(vn(x * f, y * f) * 2 - 1); n *= n; s += n * a * w; w = Math.min(1, n * 2); f *= 2.03; a *= 0.5; } return s; };
  const fbm = (x: number, y: number, o: number) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += vn(x * f, y * f) * a; f *= 2.1; a *= 0.5; } return s; };
  const NA = 360, NR = 48, R0 = 136, R1 = 340;
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], H: number[] = [];
  let maxH = 1;
  const V = M.volcano, vx = V ? Math.cos(V.ang) * V.d : 0, vz = V ? Math.sin(V.ang) * V.d : 0;
  for (let j = 0; j < NR; j++) {
    const r = R0 + (R1 - R0) * Math.pow(j / (NR - 1), 0.85);
    for (let i = 0; i <= NA; i++) {
      const th = i / NA * Math.PI * 2, x = Math.cos(th) * r, z = Math.sin(th) * r;
      let h = -12 + 14 * smooth(R0, 150, r);
      M.bands.forEach((b, bi) => {
        const mid = (b[0] + b[1]) / 2, half = (b[1] - b[0]) / 2, prof = Math.max(0, 1 - Math.pow((r - mid) / (half * 1.25), 2));
        const sc = 0.009 + bi * 0.0015, n = ridged(x * sc + bi * 17, z * sc - bi * 9, 5), big = fbm(x * 0.004 + bi * 3, z * 0.004, 2);
        let amp = b[2] * (0.55 + 1.0 * big) * n * prof * 1.55;
        if (M.open) { const d = Math.atan2(Math.sin(th - M.open.ang), Math.cos(th - M.open.ang)); amp *= 1 - M.open.k[bi] * Math.exp(-Math.pow(d / M.open.w, 2)); }
        h = Math.max(h, h * 0.4 + amp);
      });
      h = h > 0 ? 118 * Math.tanh(h / 118) : h;
      if (V) { const dd = Math.hypot(x - vx, z - vz); if (dd < V.rad) { let c = V.h * Math.pow(1 - dd / V.rad, 1.2) * (0.92 + 0.16 * fbm(x * 0.05, z * 0.05, 2)); if (dd < V.rad * 0.09) c -= (V.rad * 0.09 - dd) * 0.8; h = Math.max(h, c); } }
      positions.push(x, h, z); H.push(h); maxH = Math.max(maxH, h);
    }
  }
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1; indices.push(a, c, b, b, c, d); }
  const normals: number[] = []; VertexData.ComputeNormals(positions, indices, normals);
  const strata = M.strata?.map(color), cF = color(M.forest), cR = color(M.rock), cR2 = color(M.rock2 ?? M.rock), haze = color(M.haze), C = new Color3(), C2 = new Color3();
  for (let k = 0; k < H.length; k++) {
    const x = positions[k * 3], y = positions[k * 3 + 1], z = positions[k * 3 + 2], ny = normals[k * 3 + 1], hn = y / maxH, slope = 1 - ny;
    const n1 = fbm(x * 0.05, z * 0.05, 3), n2 = vn(x * 0.3, z * 0.3);
    if (strata) {
      const si = Math.floor(y * 0.22 + n1 * 3.2 + x * 0.004) % strata.length; C.copyFrom(strata[(si + strata.length) % strata.length]);
      Color3.LerpToRef(C, cR, slope * 0.5, C);
      const fz = (1 - smooth(M.forestH * 0.5, M.forestH, y + n1 * 8)) * (1 - smooth(0.35, 0.7, slope)); Color3.LerpToRef(C, cF, fz * 0.85, C);
    } else {
      Color3.LerpToRef(cR, cR2, n2, C2);
      Color3.LerpToRef(cF, C2, smooth((M.forestF ?? 0.5) - 0.1, (M.forestF ?? 0.5) + 0.12, hn + (n1 - 0.5) * 0.25 + slope * 0.25), C);
    }
    if (V) { const dd = Math.hypot(x - vx, z - vz), vw = 1 - smooth(V.rad * 0.45, V.rad * 0.95, dd); if (vw > 0) Color3.LerpToRef(C, color(V.col), vw * 0.9, C); }
    const shade = 0.85 + 0.3 * n2; C.scaleToRef(shade, C);
    // bruma por distancia (las montañas lejanas se ven más claras y azuladas)
    const d = Math.hypot(x, z), hz = (0.12 + 0.45 * smooth(150, 330, d)) * (1 - 0.3 * smooth(30, 200, y));
    Color3.LerpToRef(C, haze, hz, C);
    colors.push(C.r, C.g, C.b, 1);
  }
  const mesh = new Mesh(`mountains-${world.id}`, scene);
  // roca fotográfica sobre las laderas (el color de cada estrato se reparte dividiendo por el color medio de la foto)
  const rockMean = [0.473, 0.423, 0.356], uvs: number[] = [];
  for (let i = 0; i < positions.length; i += 3) uvs.push((positions[i] + positions[i + 2] * 0.35) / 14, (positions[i + 1] * 1.6 + positions[i + 2] * 0.35) / 14);
  const useRock = qualitySetting.level !== "baja";
  if (useRock) for (let i = 0; i < colors.length; i += 4) { colors[i] /= rockMean[0]; colors[i + 1] /= rockMean[1]; colors[i + 2] /= rockMean[2]; }
  const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals; data.colors = colors; data.uvs = uvs; data.applyToMesh(mesh, false);
  const mat = new StandardMaterial(`mountains-mat-${world.id}`, scene);
  mat.diffuseColor = Color3.White(); mat.specularColor = Color3.Black(); mat.fogEnabled = false;
  if (useRock) { const rock = new Texture(assetUrl("textures/ground/tx_stones_d.jpg"), scene); rock.anisotropicFilteringLevel = 4; mat.diffuseTexture = rock; }
  mesh.material = mat; mesh.useVertexColors = true; mesh.isPickable = false; mesh.parent = root; mesh.freezeWorldMatrix();
  return { mesh, smokeTop: V && V.smoke ? new Vector3(vx, V.h * 0.82, vz) : null };
}

// ---------------------------------------------------------------- hitos educativos (dentro del área caminable)
function addLandmark(scene: Scene, root: TransformNode, world: WorldDefinition, index: number, poi: WorldDefinition["landmarks"][number], markerMat: StandardMaterial, terrain: HabitatTerrain): Mesh {
  let x = poi.position[0], z = poi.position[2];
  const d = Math.hypot(x, z), lim = WALK_RADIUS - 4;
  if (d > lim) { x *= lim / d; z *= lim / d; }
  for (let k = 0; k < 20 && terrain.inWater(x, z); k++) { x *= 0.85; z *= 0.85; }
  poi.position[0] = +x.toFixed(2); poi.position[2] = +z.toFixed(2);
  const marker = MeshBuilder.CreateCylinder(`poi-${poi.id}`, { height: 1.4, diameterTop: 0.12, diameterBottom: 0.5, tessellation: 12 }, scene);
  const groundY = terrainHeight(world, poi.position[0], poi.position[2]);
  marker.position.set(poi.position[0], groundY + 0.7, poi.position[2]);
  marker.material = markerMat; marker.parent = root; marker.metadata = { poiId: poi.id, worldId: world.id, poiIndex: index };
  marker.isPickable = true;
  const orb = MeshBuilder.CreateSphere(`poi-orb-${poi.id}`, { diameter: 0.6, segments: 12 }, scene);
  orb.position.set(poi.position[0], groundY + 1.7, poi.position[2]); orb.material = markerMat; orb.parent = root;
  orb.metadata = marker.metadata; orb.isPickable = true;
  return marker;
}

/** Punto de partida: a unos 20 m del centro de la manada, mirándola, en suelo seco y dentro del área. */
export function startPoint(habitat: Habitat, terrain: HabitatTerrain): Vector3 {
  const [hx, hz] = habitat.herd.center, sp = habitat.herd.spread;
  for (const ang of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, Math.PI]) for (const d of [sp + 11, sp + 8, sp + 14]) {
    const x = hx + Math.sin(ang) * d, z = hz + Math.cos(ang) * d;
    if (Math.hypot(x, z) < 26 && terrain.waterDistance(x, z) > 2) return new Vector3(x, 0, z);
  }
  return new Vector3(0, 0, 16);
}

export interface BuiltWorld {
  scene: Scene; root: TransformNode; habitat: Habitat; terrain: HabitatTerrain;
  sky: { dome: Mesh; clouds: Mesh }; water: WaterSurfaces; smokeTop: Vector3 | null;
  hemi: HemisphericLight; sun: DirectionalLight;
}

export function buildProceduralWorld(scene: Scene, world: WorldDefinition, quality = qualitySetting.factor): BuiltWorld {
  const h = getHabitat(world.id), terrain = habitatTerrain(world.id);
  const fog = color(h.fog.color);
  scene.clearColor = new Color4(fog.r, fog.g, fog.b, 1);
  scene.ambientColor = new Color3(0.25, 0.25, 0.25);
  scene.fogMode = Scene.FOGMODE_EXP2; scene.fogColor = fog; scene.fogDensity = h.fog.density;
  const root = new TransformNode(`world-root-${world.id}`, scene);
  const hemi = new HemisphericLight(`hemi-${world.id}`, new Vector3(0, 1, 0), scene);
  hemi.intensity = h.hemi.intensity * 0.9; hemi.diffuse = color(h.hemi.color); hemi.groundColor = color(h.hemi.ground);
  const sun = new DirectionalLight(`sun-${world.id}`, new Vector3(...h.sun.dir), scene);
  sun.position = new Vector3(40, 80, -30); sun.intensity = h.sun.intensity; sun.diffuse = color(h.sun.color);
  const markerMat = material(scene, `marker-${world.id}`, "#f4d35e", 0.5);
  markerMat.emissiveColor = color("#8a6a1a");
  makeTerrain(scene, root, world, terrain);
  const water = makeWater(scene, root, world, h, terrain);
  const sky = makeSky(scene, root, world, h);
  const mountains = makeMountains(scene, root, world, h.mountains);
  makeTexturedForest(scene, root, world.id, h, terrain, quality, startPoint(h, terrain));
  world.landmarks.forEach((poi, i) => addLandmark(scene, root, world, i, poi, markerMat, terrain));
  return { scene, root, habitat: h, terrain, sky, water, smokeTop: mountains.smokeTop, hemi, sun };
}
