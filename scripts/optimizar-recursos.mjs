// Optimiza los recursos 3D para la tarjeta gráfica, sin perder calidad visual.
//
//  - Texturas a KTX2 con Basis UASTC (la tarjeta las usa comprimidas: unas 4 veces menos memoria gráfica
//    que un JPG o PNG descomprimido, con calidad casi idéntica). Mapas de relieve sin pérdida extra (modo normal map).
//  - Mipmaps ya generados (no los calcula el navegador al cargar).
//  - Plantas, rocas y troncos: se quitan las texturas de rugosidad/oclusión que el juego no usa en esos modelos.
//  - Geometría: se quitan vértices duplicados y datos sin uso.
//
// Uso:   npm run optimizar        (lee fuentes/, escribe en public/)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld } from "@gltf-transform/functions";
import { ktx2 } from "ktx2-encoder/gltf-transform";
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const COLOR = { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 1, needSupercompression: true, generateMipmap: true, imageDecoder };
const NORMAL = { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: false, needSupercompression: true, generateMipmap: true, isNormalMap: true, imageDecoder };
const quiet = () => { const log = console.log; console.log = (...a) => { if (!/^(Slice|Encoding slice|Total slices|Mode: |basis_compressor)/.test(String(a[0]))) log(...a); }; return () => { console.log = log; }; };
const fresh = (src, out) => existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function model(src, out, stripUnused) {
  if (fresh(src, out)) return console.log("ya optimizado:", out);
  const doc = await io.read(src);
  if (stripUnused) for (const m of doc.getRoot().listMaterials()) { m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); }
  await doc.transform(prune(), dedup(), weld());
  const restore = quiet();
  await doc.transform(ktx2({ ...NORMAL, slots: /^normalTexture$/ }), ktx2({ ...COLOR, slots: /^(?!normalTexture$).*/ }));
  restore();
  mkdirSync(dirname(out), { recursive: true });
  await io.write(out, doc);
  console.log("modelo:", out, Math.round(readFileSync(src).length / 1024), "KB →", Math.round(readFileSync(out).length / 1024), "KB");
}

async function texture(src, out, normal) {
  if (fresh(src, out)) return console.log("ya optimizada:", out);
  const restore = quiet();
  const data = await encodeToKTX2(new Uint8Array(readFileSync(src)), normal ? NORMAL : COLOR);
  restore();
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, data);
  console.log("textura:", out, Math.round(readFileSync(src).length / 1024), "KB →", Math.round(data.length / 1024), "KB");
}

const jobs = [];
for (const folder of ["lo", "veg", "env"]) for (const f of readdirSync(join("fuentes/models", folder)).filter((f) => f.endsWith(".glb")))
  jobs.push(() => model(join("fuentes/models", folder, f), join("public/models", folder, f), folder !== "lo"));
// solo las texturas de suelo que usa algún mundo (src/domain/worldAssets.ts) y la roca de las montañas
const USADAS = ["tex_sand_d", "tex_sand_n", "tex_crack_d", "tex_gsand_n", "tx_dirt_d", "tx_dirt_n", "tx_leaves_d", "tx_leaves_n", "tx_stones_d"];
for (const f of readdirSync("fuentes/textures/ground").filter((f) => USADAS.includes(f.replace(/\.jpg$/, ""))))
  jobs.push(() => texture(join("fuentes/textures/ground", f), join("public/textures/ground", f.replace(/\.jpg$/, ".ktx2")), /_n\.jpg$/.test(f)));
// de a 3 a la vez
const pool = Array.from({ length: 3 }, async () => { while (jobs.length) await jobs.shift()(); });
await Promise.all(pool);
console.log("listo");
