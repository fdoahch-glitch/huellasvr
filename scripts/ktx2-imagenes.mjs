// Convierte JPG/PNG sueltos a KTX2 (UASTC + zstd + mipmaps). Uso: node scripts/ktx2-imagenes.mjs [--normal] a.jpg b.jpg ...
// La salida queda junto a cada archivo, con extensión .ktx2. Requiere: ktx2-encoder sharp
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const esNormal = args.includes("--normal");
const srgb = args.includes("--srgb");
const archivos = args.filter((a) => !a.startsWith("--"));
const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
for (const f of archivos) {
  const out = f.replace(/\.(jpe?g|png)$/i, ".ktx2");
  const ktx = await encodeToKTX2(new Uint8Array(readFileSync(f)), { isUASTC: true, generateMipmap: true, isNormalMap: esNormal, isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb, needSupercompression: true, uastcLDRQualityLevel: 2, imageDecoder, enableDebug: false });
  writeFileSync(out, ktx);
  console.log(f, "->", out, (ktx.byteLength / 1048576).toFixed(2), "MB");
}
