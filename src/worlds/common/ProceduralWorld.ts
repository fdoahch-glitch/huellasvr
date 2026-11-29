import {
  Color3, Color4, DirectionalLight, DynamicTexture, HemisphericLight, Matrix, Mesh, MeshBuilder,
  Quaternion, Scene, StandardMaterial, Texture, TransformNode, Vector3, VertexData
} from "@babylonjs/core";
import type { WorldDefinition, WorldId } from "../../domain/worlds";
import { getHabitat, type Habitat, type MountainRing } from "../../domain/habitats";
import { buildHabitatTerrain, WATER_LEVEL, type HabitatTerrain } from "./HabitatTerrain";
import { quality as qualitySetting } from "../../quality";

const color = (hex: string) => Color3.FromHexString(hex);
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
  const N = terrain.segments, S = terrain.size, cell = S / N;
  const positions: number[] = [], indices: number[] = [], colors: number[] = [], uvs: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * (N + 1) + i, px = -S / 2 + i * cell, pz = -S / 2 + j * cell;
    const elevation = terrain.heights[k];
    positions.push(px, elevation, pz);
    uvs.push(px / 4, pz / 4);
    colors.push(terrain.colors[k * 3], terrain.colors[k * 3 + 1], terrain.colors[k * 3 + 2], 1);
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
  skyMat.disableLighting = true; skyMat.emissiveColor = Color3.White(); skyMat.fogEnabled = false; skyMat.backFaceCulling = false;
  dome.material = skyMat; dome.useVertexColors = true; dome.isPickable = false; dome.infiniteDistance = true; dome.parent = root;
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
  clouds.material = cm; clouds.isPickable = false; clouds.parent = root;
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
  const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals; data.colors = colors; data.applyToMesh(mesh, false);
  const mat = new StandardMaterial(`mountains-mat-${world.id}`, scene);
  mat.diffuseColor = Color3.White(); mat.specularColor = Color3.Black(); mat.fogEnabled = false;
  mesh.material = mat; mesh.useVertexColors = true; mesh.isPickable = false; mesh.parent = root; mesh.freezeWorldMatrix();
  return { mesh, smokeTop: V && V.smoke ? new Vector3(vx, V.h * 0.82, vz) : null };
}

// ---------------------------------------------------------------- vegetación (estilo Babylon, formas propias de cada planta)
type InstanceTransform = { position: Vector3; scaling: Vector3; rotation?: Vector3; tint?: number };

function flushThinInstances(_scene: Scene, root: TransformNode, name: string, materialRef: StandardMaterial, transforms: InstanceTransform[], base: Mesh): Mesh | null {
  if (!transforms.length) { base.dispose(); return null; }
  const mesh = base; mesh.name = name;
  const matrices = new Float32Array(transforms.length * 16), tints = new Float32Array(transforms.length * 4);
  transforms.forEach((item, index) => {
    const rotation = item.rotation ?? Vector3.Zero();
    Matrix.Compose(item.scaling, Quaternion.RotationYawPitchRoll(rotation.y, rotation.x, rotation.z), item.position).copyToArray(matrices, index * 16);
    const t = item.tint ?? 1; tints.set([t, t * (0.97 + (index % 5) * 0.012), t * 0.94, 1], index * 4);
  });
  mesh.thinInstanceSetBuffer("matrix", matrices, 16, true);
  mesh.thinInstanceSetBuffer("color", tints, 4, true);
  mesh.thinInstanceRefreshBoundingInfo(true);
  mesh.material = materialRef;
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}
const merge = (parts: Mesh[], name: string) => Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? (() => { const m = new Mesh(name); return m; })();

/** Formas base (altura 1) de cada planta. */
function plantGeometry(scene: Scene) {
  const p = (m: Mesh, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.scaling.set(sx, sy, sz); m.rotation.set(rx, ry, rz); return m; };
  const sphere = () => MeshBuilder.CreateSphere("s", { diameter: 1, segments: 6 }, scene);
  const cyl = (top: number, bottom: number, t = 7) => MeshBuilder.CreateCylinder("c", { height: 1, diameterTop: top, diameterBottom: bottom, tessellation: t }, scene);
  // Araucaria adulta: tronco alto y copa en forma de paraguas en lo alto
  const araucariaTrunk = p(cyl(0.035, 0.07), 0, 0.5, 0, 1, 1, 1);
  const crownParts: Mesh[] = [p(sphere(), 0, 0.9, 0, 0.36, 0.1, 0.36), p(sphere(), 0, 0.97, 0, 0.2, 0.08, 0.2)];
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; crownParts.push(p(sphere(), Math.cos(a) * 0.17, 0.86, Math.sin(a) * 0.17, 0.15, 0.07, 0.15)); }
  const araucariaCrown = merge(crownParts, "araucaria-crown");
  // Araucaria joven: forma de cono con ramas hasta el suelo
  const youngParts: Mesh[] = [];
  for (let i = 0; i < 6; i++) youngParts.push(p(cyl(0, 0.62 - i * 0.09, 9), 0, 0.12 + i * 0.15, 0, 1, 0.26, 1));
  const youngCrown = merge(youngParts, "young-araucaria");
  const youngTrunk = p(cyl(0.03, 0.06), 0, 0.15, 0, 1, 0.3, 1);
  // Helecho arborescente: tronco y corona de frondas
  const treeFernTrunk = p(cyl(0.12, 0.16), 0, 0.5, 0, 1, 1, 1);
  const frondParts: Mesh[] = [];
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; frondParts.push(p(sphere(), Math.sin(a) * 0.42, 0.98, Math.cos(a) * 0.42, 0.18, 0.04, 0.85, 0.35, a, 0)); }
  const treeFernCrown = merge(frondParts, "tree-fern-crown");
  // Helecho bajo
  const fernParts: Mesh[] = [];
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + (i % 2) * 0.2; fernParts.push(p(sphere(), Math.sin(a) * 0.32, 0.42, Math.cos(a) * 0.32, 0.2, 0.05, 0.85, -0.75, a, 0)); }
  const fern = merge(fernParts, "fern");
  // Cícada: tronco corto y grueso con hojas rígidas
  const cycadTrunk = p(cyl(0.22, 0.3), 0, 0.25, 0, 1, 0.5, 1);
  const cycadParts: Mesh[] = [];
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; cycadParts.push(p(MeshBuilder.CreateBox("b", { size: 1 }, scene), Math.sin(a) * 0.32, 0.72, Math.cos(a) * 0.32, 0.08, 0.02, 0.75, -0.55, a, 0)); }
  const cycadCrown = merge(cycadParts, "cycad-crown");
  // Cola de caballo (Equisetum): tallos finos y rectos
  const horseParts: Mesh[] = [];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.04 + (i % 3) * 0.06; horseParts.push(p(cyl(0.025, 0.04, 5), Math.cos(a) * r, 0.45 + (i % 3) * 0.05, Math.sin(a) * r, 1, 0.9 + (i % 3) * 0.1, 1, Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12)); }
  const horsetail = merge(horseParts, "horsetail");
  const rock = MeshBuilder.CreatePolyhedron("rock", { type: 3, size: 0.6, flat: true }, scene);
  const log = p(cyl(0.18, 0.24, 8), 0, 0.12, 0, 1, 1, 1, 0, 0, Math.PI / 2);
  const logMerged = merge([log], "log");
  return { araucariaTrunk, araucariaCrown, youngCrown, youngTrunk, treeFernTrunk, treeFernCrown, fern, cycadTrunk, cycadCrown, horsetail, rock, log: logMerged };
}

function makeVegetation(scene: Scene, root: TransformNode, world: WorldDefinition, h: Habitat, terrain: HabitatTerrain, quality: number): void {
  const rand = seeded(world.id.length * 733 + h.terrain.seed);
  const V = h.vegetation, G = plantGeometry(scene);
  const leaf = material(scene, `leaf-${world.id}`, V.leaf), bark = material(scene, `bark-${world.id}`, V.bark), rockMat = material(scene, `rock-${world.id}`, V.rock);
  const fernMat = material(scene, `fern-${world.id}`, V.leaf); fernMat.diffuseColor = color(V.leaf).scale(1.12); fernMat.backFaceCulling = false;
  const horseMat = material(scene, `horsetail-${world.id}`, "#6f8a3c");
  const logMat = material(scene, `log-${world.id}`, "#7a6a58");
  const herdC = h.herd.center;
  const spots: [number, number][] = [];
  const place = (n: number, rMin: number, rMax: number, opt: { water?: number; clump?: number; keepHerd?: number } = {}) => {
    const out: [number, number, number][] = [], count = Math.round(n * quality), local: [number, number][] = [];
    for (let t = 0; t < count * 16 && out.length < count; t++) {
      let x: number, z: number;
      if (opt.clump && local.length && rand() < opt.clump) { const q = local[Math.floor(rand() * local.length)], b = rand() * 6.283, d = 0.6 + rand() * 2; x = q[0] + Math.cos(b) * d; z = q[1] + Math.sin(b) * d; }
      else { const a = rand() * 6.283, r = rMin + Math.sqrt(rand()) * (rMax - rMin); x = Math.cos(a) * r; z = Math.sin(a) * r; }
      if (Math.abs(x) > 140 || Math.abs(z) > 140) continue;
      if (terrain.waterDistance(x, z) < (opt.water ?? 2)) continue;
      if (opt.keepHerd && Math.hypot(x - herdC[0], z - herdC[1]) < opt.keepHerd) continue;
      if (Math.hypot(x, z) < 2.5) continue;
      out.push([x, terrain.heightAt(x, z), z]); local.push([x, z]); spots.push([x, z]);
    }
    return out;
  };
  const trunks: InstanceTransform[] = [], crowns: InstanceTransform[] = [], youngT: InstanceTransform[] = [], youngC: InstanceTransform[] = [];
  const tfT: InstanceTransform[] = [], tfC: InstanceTransform[] = [], ferns: InstanceTransform[] = [], cyT: InstanceTransform[] = [], cyC: InstanceTransform[] = [];
  const horse: InstanceTransform[] = [], rocks: InstanceTransform[] = [], logs: InstanceTransform[] = [];
  const tint = () => 0.82 + rand() * 0.32;
  const araucaria = (pts: [number, number, number][]) => pts.forEach(([x, y, z]) => { const s = 15 + rand() * 12, r = rand() * 6.28;
    trunks.push({ position: new Vector3(x, y - 0.2, z), scaling: new Vector3(s, s, s), rotation: new Vector3(0, r, 0) });
    crowns.push({ position: new Vector3(x, y - 0.2, z), scaling: new Vector3(s, s, s), rotation: new Vector3(0, r, 0), tint: tint() }); });
  const young = (pts: [number, number, number][]) => pts.forEach(([x, y, z]) => { const s = 3.5 + rand() * 5;
    youngT.push({ position: new Vector3(x, y, z), scaling: new Vector3(s, s, s) });
    youngC.push({ position: new Vector3(x, y, z), scaling: new Vector3(s * 0.85, s, s * 0.85), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  const treeFern = (pts: [number, number, number][]) => pts.forEach(([x, y, z]) => { const s = 2.2 + rand() * 3.2;
    tfT.push({ position: new Vector3(x, y, z), scaling: new Vector3(s * 0.7, s, s * 0.7) });
    tfC.push({ position: new Vector3(x, y, z), scaling: new Vector3(s * 1.1, s, s * 1.1), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  // dentro del área de 60 m
  araucaria(place(V.near.araucaria, 12, 30, { water: 4, keepHerd: 10 }));
  young(place(V.near.youngAraucaria, 8, 30, { water: 3, keepHerd: 8 }));
  treeFern(place(V.near.treeFern, 5, 30, { water: 2, clump: 0.4 }));
  place(V.near.fern, 3, 30, { water: 1.2, clump: 0.65 }).forEach(([x, y, z]) => { const s = 0.7 + rand() * 1.1; ferns.push({ position: new Vector3(x, y, z), scaling: new Vector3(s * 1.2, s, s * 1.2), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  place(V.near.cycad, 4, 30, { water: 2, clump: 0.3 }).forEach(([x, y, z]) => { const s = 0.9 + rand() * 1.3;
    cyT.push({ position: new Vector3(x, y, z), scaling: new Vector3(s, s, s) }); cyC.push({ position: new Vector3(x, y, z), scaling: new Vector3(s * 1.3, s, s * 1.3), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  place(V.near.horsetail, 2.5, 30, { water: 0.6, clump: 0.7 }).forEach(([x, y, z]) => { const s = 0.6 + rand() * 0.9; horse.push({ position: new Vector3(x, y, z), scaling: new Vector3(s, s, s), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  place(V.near.rocks, 5, 44, { water: 0.5 }).forEach(([x, y, z], i) => { const s = 0.4 + rand() * 1.1; rocks.push({ position: new Vector3(x, y + s * 0.08, z), scaling: new Vector3(s * 1.2, s * 0.6, s), rotation: new Vector3(0, i * 0.73, 0), tint: tint() }); });
  place(V.near.pebbles, 2, 32, { water: -1 }).forEach(([x, y, z], i) => { const s = 0.12 + rand() * 0.3; rocks.push({ position: new Vector3(x, y + s * 0.1, z), scaling: new Vector3(s * 1.3, s * 0.6, s), rotation: new Vector3(0, i, 0), tint: tint() }); });
  place(V.near.logs, 6, 34, { water: 1.5 }).forEach(([x, y, z]) => { const s = 3 + rand() * 4; logs.push({ position: new Vector3(x, y, z), scaling: new Vector3(s, 1 + rand() * 0.5, 1 + rand() * 0.5), rotation: new Vector3(0, rand() * 6.28, 0), tint: tint() }); });
  // anillo de bosque: borde natural del área y paisaje lejano
  araucaria(place(V.ring.araucaria, V.ringMin, 130, { water: 5 }));
  young(place(V.ring.youngAraucaria, V.ringMin - 4, 120, { water: 3 }));
  treeFern(place(V.ring.treeFern, V.ringMin - 8, 110, { water: 2, clump: 0.5 }));

  flushThinInstances(scene, root, `araucaria-trunks-${world.id}`, bark, trunks, G.araucariaTrunk);
  flushThinInstances(scene, root, `araucaria-crowns-${world.id}`, leaf, crowns, G.araucariaCrown);
  flushThinInstances(scene, root, `young-araucaria-trunks-${world.id}`, bark, youngT, G.youngTrunk);
  flushThinInstances(scene, root, `young-araucaria-${world.id}`, leaf, youngC, G.youngCrown);
  flushThinInstances(scene, root, `tree-fern-trunks-${world.id}`, bark, tfT, G.treeFernTrunk);
  flushThinInstances(scene, root, `tree-fern-fronds-${world.id}`, fernMat, tfC, G.treeFernCrown);
  flushThinInstances(scene, root, `ferns-${world.id}`, fernMat, ferns, G.fern);
  flushThinInstances(scene, root, `cycad-trunks-${world.id}`, bark, cyT, G.cycadTrunk);
  flushThinInstances(scene, root, `cycad-leaves-${world.id}`, fernMat, cyC, G.cycadCrown);
  flushThinInstances(scene, root, `horsetails-${world.id}`, horseMat, horse, G.horsetail);
  flushThinInstances(scene, root, `rocks-${world.id}`, rockMat, rocks, G.rock);
  flushThinInstances(scene, root, `logs-${world.id}`, logMat, logs, G.log);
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
  makeVegetation(scene, root, world, h, terrain, quality);
  world.landmarks.forEach((poi, i) => addLandmark(scene, root, world, i, poi, markerMat, terrain));
  return { scene, root, habitat: h, terrain, sky, water, smokeTop: mountains.smokeTop, hemi, sun };
}
