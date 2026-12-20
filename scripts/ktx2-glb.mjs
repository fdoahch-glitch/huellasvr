// Convierte las texturas de un GLB a KTX2 (UASTC, con mipmaps y compresión zstd), sin tocar la geometría.
// Uso: node scripts/ktx2-glb.mjs entrada.glb salida.glb
// Requiere (se instalan sin guardar en package.json): @gltf-transform/core @gltf-transform/extensions ktx2-encoder sharp meshoptimizer
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { ktx2 } from "ktx2-encoder/gltf-transform";
import sharp from "sharp";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const [entrada, salida] = process.argv.slice(2);
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(entrada);

// Las texturas con transparencia (hojas, pastos) no se convierten: se quedan como están.
const conAlfa = new Set();
for (const tex of doc.getRoot().listTextures()) {
  const meta = await sharp(Buffer.from(tex.getImage())).metadata();
  if (meta.hasAlpha) {
    const st = await sharp(Buffer.from(tex.getImage())).stats();
    if (st.channels.length === 4 && st.channels[3].min < 255) conAlfa.add(tex);
  }
}
// Los mapas de relieve (normales) tampoco se convierten: UASTC los degrada más que a las de color (comprobado con PSNR).
for (const m of doc.getRoot().listMaterials()) { const t = m.getNormalTexture(); if (t) conAlfa.add(t); }
const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const originales = new Map();
for (const t of conAlfa) { originales.set(t, { img: t.getImage(), mime: t.getMimeType() }); }
// se retiran temporalmente las texturas con alfa para que el codificador no las vea
const materiales = doc.getRoot().listMaterials();
const enlaces = [];
for (const m of materiales) {
  for (const [slot, getter, setter] of [
    ["base", () => m.getBaseColorTexture(), (t) => m.setBaseColorTexture(t)],
    ["emi", () => m.getEmissiveTexture(), (t) => m.setEmissiveTexture(t)],
    ["nor", () => m.getNormalTexture(), (t) => m.setNormalTexture(t)]
  ]) { const t = getter(); if (t && conAlfa.has(t)) { enlaces.push([setter, t]); setter(null); } }
}
await doc.transform(ktx2({ isUASTC: true, generateMipmap: true, enableDebug: false, imageDecoder }));
for (const [setter, t] of enlaces) setter(t);
await io.write(salida, doc);
console.log(`ok: ${doc.getRoot().listTextures().length} texturas, ${conAlfa.size} con transparencia sin convertir`);
