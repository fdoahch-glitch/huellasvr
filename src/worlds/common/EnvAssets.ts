import {
  Color3, CreateCylinderVertexData, Matrix, Mesh, PBRMaterial, Quaternion, Scene, SceneLoader, StandardMaterial, Texture, TransformNode, Vector3, VertexData
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { modelFile, modelPlugin } from "../../modelSource";
import type { Habitat } from "../../domain/habitats";
import type { WorldId } from "../../domain/worlds";
import { assetList, worldAssets, type AssetSpec } from "../../domain/worldAssets";
import type { HabitatTerrain } from "./HabitatTerrain";
import { quality } from "../../quality";

/**
 * Decoración con los recursos reales del original:
 * - modelos GLB (araucarias y helechos de Tripo, rocas, guijarros y troncos) repetidos con thin instances;
 * - bosque de borde con corteza, follaje y frondas fotográficas de cada mundo.
 */
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const url = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

interface Prepared { meshes: Mesh[]; base: number; height: number }

/** Carga un GLB y deja sus partes con la transformación aplicada, centradas y apoyadas en y = 0. */
async function prepare(scene: Scene, file: string, spec: AssetSpec, key: string): Promise<Prepared> {
  const slash = file.lastIndexOf("/");
  const container = await SceneLoader.LoadAssetContainerAsync(url(file.slice(0, slash + 1)), modelFile(file.slice(slash + 1)), scene, null, modelPlugin);
  container.addAllToScene();
  const parts = container.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  const data = parts.map((m) => {
    m.computeWorldMatrix(true);
    const vd = VertexData.ExtractFromMesh(m, true, true); vd.transform(m.getWorldMatrix());
    const p = vd.positions!;
    for (let i = 0; i < p.length; i += 3) { min.minimizeInPlaceFromFloats(p[i], p[i + 1], p[i + 2]); max.maximizeInPlaceFromFloats(p[i], p[i + 1], p[i + 2]); }
    return { vd, material: m.material };
  });
  const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
  const tint = Color3.FromHexString(spec.tint ?? "#ffffff").scale(spec.bright ?? 1);
  const meshes = data.map(({ vd, material }, i) => {
    vd.transform(Matrix.Translation(-cx, -min.y, -cz));
    vd.colors = null;   // el original (three.js) ignoraba los colores de vértice de algunos modelos (rock_07 los trae negros)
    const mesh = new Mesh(`${key}-${i}`, scene); vd.applyToMesh(mesh, false);
    // material sencillo (Lambert, como el original): más liviano en el celular y coherente con la luz del mundo
    const src = material as PBRMaterial | null, mat = new StandardMaterial(`${key}-mat-${i}`, scene);
    mat.diffuseColor = tint; mat.specularColor = new Color3(0.04, 0.04, 0.04);
    if (src?.albedoTexture) mat.diffuseTexture = src.albedoTexture;
    if (src?.bumpTexture && quality.level !== "baja") { mat.bumpTexture = src.bumpTexture; mat.invertNormalMapX = src.invertNormalMapX; mat.invertNormalMapY = src.invertNormalMapY; }
    if (src && (src.transparencyMode === PBRMaterial.MATERIAL_ALPHATEST || src.needAlphaTesting())) { mat.diffuseTexture!.hasAlpha = true; mat.useAlphaFromDiffuseTexture = false; mat.alphaCutOff = src.alphaCutOff || 0.4; mat.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST; }
    mat.backFaceCulling = !(src && src.backFaceCulling === false) && !/fern/.test(file);
    mat.twoSidedLighting = !mat.backFaceCulling;
    mesh.material = mat; mesh.isPickable = false; mesh.setEnabled(false);
    return mesh;
  });
  container.meshes.forEach((m) => m.dispose(false, false));
  container.transformNodes.forEach((n) => n.dispose());
  container.animationGroups.forEach((g) => g.dispose());
  return { meshes, base: Math.max(max.x - min.x, max.z - min.z) || 1, height: max.y - min.y };
}

export async function decorateWithAssets(scene: Scene, root: TransformNode, id: WorldId, h: Habitat, terrain: HabitatTerrain, quality: number, start: Vector3): Promise<Mesh[]> {
  const A = worldAssets[id], list = assetList(A), rand = seeded(77 + id.length * 131);
  const hc = h.herd.center, out: Mesh[] = [];
  const spot = (a: AssetSpec, pts: [number, number][]): [number, number] | null => {
    for (let i = 0; i < 80; i++) {
      const ang = rand() * 6.283, rMin = a.rMin ?? 7, r = rMin + Math.sqrt(rand()) * (a.rMax - rMin);
      let x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      if (a.clump && pts.length && rand() < a.clump) { const q = pts[Math.floor(rand() * pts.length)], b = rand() * 6.283, d = 0.6 + rand() * 1.8; x = q[0] + Math.cos(b) * d; z = q[1] + Math.sin(b) * d; }
      if (Math.hypot(x - start.x, z - start.z) < (a.size[1] > 3 ? 8 : 3)) continue;   // el jugador parte con vista despejada
      if (a.keepHerd && Math.hypot(x - hc[0], z - hc[1]) < h.herd.spread + a.keepHerd) continue;
      const d = terrain.waterDistance(x, z);
      if (a.band) { if (d < a.band[0] || d > a.band[1]) continue; } else if (d < (a.water ?? 0.5)) continue;
      pts.push([x, z]); return [x, z];
    }
    return null;
  };
  await Promise.all(list.map(async (a, idx) => {
    const n = Math.max(1, Math.round(a.n * quality));
    const key = `${id}-asset-${idx}`;
    let prepared: Prepared;
    try { prepared = await prepare(scene, a.file, a, key); } catch { return; }   // si un modelo falla, el mundo sigue
    const pts: [number, number][] = [], matrices: number[] = [];
    const q = new Quaternion(), s = new Vector3(), p = new Vector3(), m = new Matrix();
    for (let i = 0; i < n; i++) {
      const at = spot(a, pts); if (!at) continue;
      const w = a.size[0] + rand() * (a.size[1] - a.size[0]), k = w / prepared.base, sy = k * (a.squash ?? 1) * (0.85 + rand() * 0.3);
      p.set(at[0], terrain.heightAt(at[0], at[1]) - (a.sink ?? 0) * prepared.height * sy, at[1]);
      Quaternion.RotationYawPitchRollToRef(rand() * 6.283, (rand() - 0.5) * (a.tilt ?? 0), (rand() - 0.5) * (a.tilt ?? 0), q);
      s.set(k, sy, k); Matrix.ComposeToRef(s, q, p, m); for (let j = 0; j < 16; j++) matrices.push(m.m[j]);
    }
    if (!matrices.length) { prepared.meshes.forEach((mesh) => mesh.dispose()); return; }
    const parts = bySector(new Float32Array(matrices), null);
    for (const part of prepared.meshes) {
      parts.forEach(({ m }, k) => {
        const mesh = k === 0 ? part : (part.clone(`${part.name}-s${k}`, root) as Mesh);
        if (k > 0) mesh.makeGeometryUnique();   // cada sector necesita su propia lista de instancias
        mesh.parent = root; mesh.setEnabled(true);
        mesh.thinInstanceSetBuffer("matrix", m, 16, true);
        mesh.thinInstanceRefreshBoundingInfo(false);
        mesh.isPickable = false; mesh.freezeWorldMatrix(); mesh.metadata = { asset: a.file };
        out.push(mesh);
      });
    }
  }));
  return out;
}

/**
 * Reparte las instancias en 4 sectores alrededor del centro: lo que queda detrás de la cámara no se dibuja
 * (cada sector tiene su propia caja para el recorte por vista).
 */
function bySector(m: Float32Array, c: Float32Array | null): { m: Float32Array; c: Float32Array | null }[] {
  const S = 4, n = m.length / 16, buckets: number[][] = Array.from({ length: S }, () => []);
  for (let i = 0; i < n; i++) { const x = m[i * 16 + 12], z = m[i * 16 + 14]; buckets[Math.min(S - 1, Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * S))].push(i); }
  return buckets.filter((b) => b.length).map((b) => {
    const mm = new Float32Array(b.length * 16), cc = c ? new Float32Array(b.length * 4) : null;
    b.forEach((i, j) => { mm.set(m.subarray(i * 16, i * 16 + 16), j * 16); if (cc && c) cc.set(c.subarray(i * 4, i * 4 + 4), j * 4); });
    return { m: mm, c: cc };
  });
}

// ---------------------------------------------------------------- bosque de borde (formas del original con texturas fotográficas)
function openCone(radius: number, height: number, y: number, seg: number, uRepeat: number): VertexData {
  const vd = CreateCylinderVertexData({ height, diameterTop: 0, diameterBottom: radius * 2, tessellation: seg, cap: Mesh.NO_CAP });
  const uv = vd.uvs!; for (let i = 0; i < uv.length; i += 2) uv[i] *= uRepeat;
  vd.transform(Matrix.Translation(0, y, 0)); return vd;
}
function tube(radiusTop: number, radiusBottom: number, height: number, seg: number): VertexData {
  const vd = CreateCylinderVertexData({ height, diameterTop: radiusTop * 2, diameterBottom: radiusBottom * 2, tessellation: seg, subdivisions: 2, cap: Mesh.NO_CAP });
  vd.transform(Matrix.Translation(0, height / 2, 0)); return vd;
}
function mergeData(list: VertexData[]): VertexData { const [first, ...rest] = list; if (rest.length) first.merge(rest); return first; }
/** Fronda curvada (tarjeta con transparencia), como en el original. */
function frond(k: number): VertexData {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], W = 0.62, L = 1.5, rows = 6;
  const rx = -0.25 - (k % 3) * 0.16, ry = k / 10 * Math.PI * 2 + (k % 2) * 0.3;
  const rot = Matrix.RotationYawPitchRoll(ry, rx, 0), v = new Vector3();
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= 1; c++) {
    const x = (c - 0.5) * W, l = r / rows * L;
    v.set(x, l * 0.55 - l * l * 0.28, l * 0.95 + Math.abs(x) * 0.15);
    Vector3.TransformCoordinatesToRef(v, rot, v);
    pos.push(v.x, v.y + 1, v.z); uv.push(c, r / rows);
  }
  for (let r = 0; r < rows; r++) { const a = r * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const vd = new VertexData(); vd.positions = pos; vd.uvs = uv; vd.indices = idx;
  const n: number[] = []; VertexData.ComputeNormals(pos, idx, n); vd.normals = n; return vd;
}

export function makeTexturedForest(scene: Scene, root: TransformNode, id: WorldId, h: Habitat, terrain: HabitatTerrain, quality: number, start: Vector3): Mesh[] {
  const A = worldAssets[id], F = A.forest, rand = seeded(2024 + id.length), hc = h.herd.center, out: Mesh[] = [];
  const tex = (name: string, mirror = true) => { const t = new Texture(url(`textures/${A.folder}/${name}`), scene); if (mirror) { t.wrapU = Texture.MIRROR_ADDRESSMODE; t.wrapV = Texture.MIRROR_ADDRESSMODE; } else { t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; } t.anisotropicFilteringLevel = 4; return t; };
  const mk = (name: string, map: Texture, color: string, alpha = false) => {
    const m = new StandardMaterial(`${name}-${id}`, scene); m.diffuseTexture = map; m.diffuseColor = Color3.FromHexString(color); m.specularColor = Color3.Black();
    m.backFaceCulling = false; m.twoSidedLighting = true;
    if (alpha) { map.hasAlpha = true; m.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST; m.alphaCutOff = 0.4; }
    return m;
  };
  const bark = mk("forest-bark", tex("bark.jpg"), "#d0c8bc"), leaf = mk("forest-leaf", tex("leaf.jpg"), "#ffffff"), frondMat = mk("forest-frond", tex("frond.png", false), "#ffffff", true);
  const place = (n: number, rMin: number, rMax: number, water: number, keepHerd: number, wMax?: number) => {
    const res: [number, number, number][] = [], count = Math.round(n * quality);
    for (let t = 0; t < count * 14 && res.length < count; t++) {
      const a = rand() * 6.283, r = rMin + Math.sqrt(rand()) * (rMax - rMin), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) > 140 || Math.abs(z) > 140) continue;
      const wd = terrain.waterDistance(x, z); if (wd < water) continue; if (wMax && wd > wMax && rand() > 0.25) continue;
      if (Math.hypot(x - hc[0], z - hc[1]) < keepHerd) continue;
      if (Math.hypot(x - start.x, z - start.z) < 8) continue;
      res.push([x, terrain.heightAt(x, z), z]);
    }
    return res;
  };
  const inst = (name: string, vd: VertexData, mat: StandardMaterial, pts: [number, number, number][], scale: number[], sink = 0, tinted = false) => {
    if (!pts.length) return;
    const mats = new Float32Array(pts.length * 16), cols = new Float32Array(pts.length * 4), m = new Matrix(), q = new Quaternion();
    pts.forEach(([x, y, z], i) => {
      Quaternion.RotationYawPitchRollToRef(rand() * 6.283, 0, 0, q); const s = scale[i];
      Matrix.ComposeToRef(new Vector3(s, s, s), q, new Vector3(x, y - sink, z), m); m.copyToArray(mats, i * 16);
      const k = tinted ? 0.82 + rand() * 0.3 : 1; cols.set([k, k * (0.96 + rand() * 0.08), k * 0.9, 1], i * 4);
    });
    bySector(mats, cols).forEach(({ m: sm, c: sc }, k) => {
      const mesh = new Mesh(`${name}-${id}-s${k}`, scene); vd.applyToMesh(mesh, false);
      mesh.thinInstanceSetBuffer("matrix", sm, 16, true); mesh.thinInstanceSetBuffer("color", sc!, 4, true);
      mesh.thinInstanceRefreshBoundingInfo(false); mesh.material = mat; mesh.parent = root; mesh.isPickable = false; mesh.freezeWorldMatrix();
      out.push(mesh);
    });
  };
  // araucaria adulta: tronco alto y copa en sombrilla (alto 1 = alto del árbol)
  const crown: VertexData[] = []; for (let i = 0; i < 5; i++) crown.push(openCone(0.17 - i * 0.022, 0.05, 0.74 + i * 0.045, 11, 3));
  crown.push(openCone(0.05, 0.14, 0.95, 8, 1));
  const ad = place(F.adult, F.ringMin, 130, 7, 16), adS = ad.map(() => 16 + rand() * 16);
  inst("forest-araucaria-trunk", tube(0.014, 0.026, 1, 8), bark, ad, adS, 0.2);
  inst("forest-araucaria-crown", mergeData(crown), leaf, ad, adS, 0.2, true);
  // araucaria joven: cono de ramas hasta el suelo
  const cones: VertexData[] = []; for (let i = 0; i < 7; i++) cones.push(openCone(0.3 - i * 0.036, 0.13, 0.12 + i * 0.12, 10, 3));
  const yo = place(F.young, F.ringMin - 4, 130, 5, 12), yS = yo.map(() => 5 + rand() * 8);
  inst("forest-young-trunk", tube(0.02, 0.035, 0.5, 6), bark, yo, yS);
  inst("forest-young-crown", mergeData(cones), leaf, yo, yS, 0, true);
  // helecho arborescente: tronco y corona de frondas fotográficas (también dentro del área, lejos del agua)
  const fr: VertexData[] = []; for (let k = 0; k < 10; k++) fr.push(frond(k));
  const fo = place(F.treeFern, 7, 120, 3.5, 6, 45), fS = fo.map(() => 1.1 + rand() * 2.4);
  inst("forest-treefern-trunk", tube(0.07, 0.11, 1, 7), bark, fo, fS);
  inst("forest-treefern-fronds", mergeData(fr), frondMat, fo, fS, 0, true);
  return out;
}
