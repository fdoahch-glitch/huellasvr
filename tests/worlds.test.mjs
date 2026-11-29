import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/domain/worlds.ts", import.meta.url), "utf8");

test("declara exactamente los cinco mundos acordados", () => {
  const worldIds = ["tolar", "hornitos", "toqui", "dorotea-superior", "dorotea-inferior"];
  for (const id of worldIds) assert.ok(source.includes('id: "' + id + '"'), "Falta el mundo " + id);
});

test("mantiene los cinco dinosaurios chilenos vinculados a su mundo", () => {
  for (const name of ["Atacamatitan chilensis", "Arackar licanantay", "Chilesaurus diegosuarezi", "Gonkoken nanoi", "Stegouros elengassen"]) {
    assert.ok(source.includes(name), "Falta la especie " + name);
  }
});

test("los puntos de interés incluyen nivel de evidencia", () => {
  assert.match(source, /evidence: "direct-evidence"/);
  assert.match(source, /evidence: "scientific-interpretation"/);
  assert.match(source, /evidence: "artistic-reconstruction"/);
});

test("cada mundo tiene identidad, paleta y puntos de interés válidos", () => {
  const worldSource = source.slice(source.indexOf("export const worlds"));
  const paletteMatches = [...worldSource.matchAll(/palette: \{[^}]+\}/g)];
  assert.equal(paletteMatches.length, 5, "Cada mundo debe declarar una paleta propia");

  const poiIds = [...worldSource.matchAll(/\{ id: "([^"]+)", title:/g)].map((match) => match[1]);
  assert.ok(poiIds.length >= 20, "Deben existir al menos cuatro hitos por mundo");
  assert.equal(new Set(poiIds).size, poiIds.length, "Los identificadores de hitos deben ser únicos");
  assert.equal([...worldSource.matchAll(/position: \[(-?[0-9.]+), (-?[0-9.]+), (-?[0-9.]+)\]/g)].length, poiIds.length,
    "Cada hito debe tener coordenadas 3D");
});

test("cada módulo de mundo está conectado al identificador correcto en la fábrica", async () => {
  const factory = await readFile(new URL("../src/worlds/WorldFactory.ts", import.meta.url), "utf8");
  const modules = [
    ["tolar", "buildTolar", "tolar"],
    ["hornitos", "buildHornitos", "hornitos"],
    ["toqui", "buildToqui", "toqui"],
    ["gonkoken", "buildGonkoken", "dorotea-superior"],
    ["stegouros", "buildStegouros", "dorotea-inferior"]
  ];
  for (const [folder, builder, id] of modules) {
    const moduleSource = await readFile(new URL("../src/worlds/" + folder + "/index.ts", import.meta.url), "utf8");
    assert.ok(moduleSource.includes('getWorld("' + id + '")'), folder + " debe resolver " + id);
    assert.ok(factory.includes('case "' + id + '": return ' + builder + "(scene)"), "La fábrica debe despachar " + id);
  }
});

const { habitats } = await import("../src/domain/habitats.ts");
const { buildHabitatTerrain, WATER_LEVEL } = await import("../src/worlds/common/HabitatTerrain.ts");
const worldSpecies = { tolar: "atacamatitan", hornitos: "arackar", toqui: "chilesaurus", "dorotea-superior": "gonkoken", "dorotea-inferior": "stegouros" };

test("cada mundo tiene su propio hábitat con manada de su especie", () => {
  assert.deepEqual(Object.keys(habitats).sort(), Object.keys(worldSpecies).sort());
  const names = new Set();
  for (const [id, h] of Object.entries(habitats)) {
    assert.equal(h.key, worldSpecies[id], id + " debe tener su dinosaurio");
    assert.ok(h.welcome.length > 60, id + " necesita texto de bienvenida");
    names.add(h.name);
    const total = h.herd.members.reduce((n, m) => n + m.n, 0);
    assert.ok(total >= 10, id + " debe tener una manada");
    for (const m of h.herd.members) assert.ok(m.sizes.some((s) => s < Math.max(...m.sizes) * 0.5), id + " debe incluir crías");
  }
  assert.equal(names.size, 5, "Cada hábitat debe ser distinto");
});

test("el terreno es continuo, el agua queda hundida y el centro es caminable", () => {
  for (const [id, h] of Object.entries(habitats)) {
    const t = buildHabitatTerrain(h);
    assert.ok(Math.abs(t.heightAt(0, 0)) < 1.5, id + ": el centro debe quedar cerca de la altura 0");
    let wet = 0, maxJump = 0, prev = t.heightAt(-30, 0);
    for (let x = -30; x <= 30; x += 0.5) {
      for (let z = -30; z <= 30; z += 3) {
        const y = t.heightAt(x, z);
        assert.ok(Number.isFinite(y), id + ": altura inválida");
        if (t.inWater(x, z)) { wet++; assert.ok(y < WATER_LEVEL + 0.6, id + ": el agua debe quedar hundida en " + x + "," + z); }
      }
      const y0 = t.heightAt(x, 0); maxJump = Math.max(maxJump, Math.abs(y0 - prev)); prev = y0;
    }
    assert.ok(maxJump < 1.2, id + ": el suelo no debe tener escalones (" + maxJump.toFixed(2) + ")");
    assert.ok(h.terrain.rivers.length + h.terrain.lagoons.length > 0, id + " debe tener agua");
    void wet;
  }
});

test("la decoración usa los modelos GLB y texturas reales del original", async () => {
  const { assetList, worldAssets } = await import("../src/domain/worldAssets.ts");
  const { existsSync } = await import("node:fs");
  const pub = (path) => new URL("../public/" + path, import.meta.url);
  for (const [id, a] of Object.entries(worldAssets)) {
    for (const spec of assetList(a)) assert.ok(existsSync(pub(spec.file)), id + ": falta " + spec.file);
    for (const t of [a.ground.d, a.ground.n]) assert.ok(existsSync(pub(t)), id + ": falta " + t);
    for (const f of ["bark.jpg", "leaf.jpg", "frond.png"]) assert.ok(existsSync(pub("textures/" + a.folder + "/" + f)), id + ": falta " + f);
  }
  const files = new Set(assetList(worldAssets.toqui).map((s) => s.file));
  for (const f of ["models/veg/araucaria_adulta.glb", "models/veg/araucaria_joven.glb", "models/veg/fern_tripo.glb", "models/env/rock_07.glb", "models/env/dead_tree_trunk_02.glb"]) assert.ok(files.has(f), "Falta " + f);
  const env = await readFile(new URL("../src/worlds/common/EnvAssets.ts", import.meta.url), "utf8");
  assert.match(env, /thinInstanceSetBuffer\("matrix"/);
  const geometry = await readFile(new URL("../src/worlds/common/ProceduralWorld.ts", import.meta.url), "utf8");
  assert.match(geometry, /FOGMODE_EXP2/);
  const sky = await readFile(new URL("../src/worlds/common/Sky.ts", import.meta.url), "utf8");
  assert.match(sky, /new SkyMaterial\(/, "Cielo con dispersión atmosférica");
  const life = await readFile(new URL("../src/worlds/common/Life.ts", import.meta.url), "utf8");
  for (const piece of ["WindPlugin", "CloudShadowPlugin", "clearCoat", "dragonfly", "ParticleSystem"]) assert.ok(life.includes(piece), "Falta " + piece);
});

test("el ray picking se limita a hitos y omite eventos de movimiento", async () => {
  const app = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(app, /scene\.pointerDownPredicate = isLandmark/);
  assert.match(app, /scene\.pointerUpPredicate = isLandmark/);
  assert.match(app, /scene\.skipPointerMovePicking = true/);
});

test("fotorrealismo: PBR, luz del propio cielo, sombras y color propio por mundo", async () => {
  const src = await readFile(new URL("../src/worlds/common/Photoreal.ts", import.meta.url), "utf8");
  assert.match(src, /new PBRMaterial\(/);
  assert.match(src, /new ReflectionProbe\(/);
  assert.match(src, /new ShadowGenerator\(/);
  assert.match(src, /TONEMAPPING_ACES/);
  for (const id of ["tolar", "hornitos", "toqui", "dorotea-superior", "dorotea-inferior"]) assert.ok(src.includes(id.includes("-") ? `"${id}"` : `${id}:`), "Falta la corrección de color de " + id);
  assert.match(src, /if \(level === "baja"\) return/, "En calidad baja no se cargan sombras ni PBR");
});

test("rendimiento: texturas KTX2, tope de cuadros, recorte por sectores y animaciones en pausa fuera de vista", async () => {
  const { existsSync } = await import("node:fs");
  const main = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(main, /doNotHandleContextLost: true/);
  assert.match(main, /KhronosTextureContainer2\.URLConfig/);
  assert.match(main, /1000 \/ 61/, "Tope de unos 60 cuadros por segundo");
  assert.match(main, /ScenePerformancePriority\.Intermediate/);
  for (const f of ["babylon.ktx2Decoder.js", "msc_basis_transcoder.wasm", "uastc_bc7.wasm", "uastc_astc.wasm", "zstddec.wasm"]) assert.ok(existsSync(new URL("../public/ktx2/" + f, import.meta.url)), "Falta el decodificador " + f);
  const env = await readFile(new URL("../src/worlds/common/EnvAssets.ts", import.meta.url), "utf8");
  assert.match(env, /function bySector\(/);
  const herd = await readFile(new URL("../src/dinosaurs/Herd.ts", import.meta.url), "utf8");
  assert.match(herd, /Frustum\.GetPlanes/);
  const look = await readFile(new URL("../src/worlds/common/Photoreal.ts", import.meta.url), "utf8");
  assert.match(look, /ConvertCubeMapTextureToSphericalPolynomial/);
  assert.match(look, /realTimeFiltering = false/);
  // los modelos publicados llevan texturas KTX2 (extensión KHR_texture_basisu)
  for (const f of ["lo/atacamatitan.glb", "veg/araucaria_adulta.glb", "env/rock_07.glb"]) {
    const b = await readFile(new URL("../public/models/" + f, import.meta.url)); const n = b.readUInt32LE(12);
    assert.match(b.subarray(20, 20 + n).toString("utf8"), /KHR_texture_basisu/, f + " debe tener texturas KTX2");
  }
});
