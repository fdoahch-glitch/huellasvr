// Compara cada .ktx2 con su imagen original (PSNR). Uso: node scripts/ktx2-comparar.mjs carpeta_con_jpg_y_ktx2 [minimoDB=36]
// Sale con error si alguna textura queda por debajo del mínimo: así una textura dañada nunca llega al juego.
import { KTX2Decoder, Transcoder, MSCTranscoder, LiteTranscoder_UASTC_RGBA_UNORM, LiteTranscoder_UASTC_RGBA_SRGB, ZSTDDecoder } from "@babylonjs/ktx2decoder";
import sharp from "sharp";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2]);
const minimo = Number(process.argv[3] ?? 36);
const wasm = resolve(new URL("../node_modules/@babylonjs/ktx2decoder/wasm", import.meta.url).pathname);
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, ...r) => String(u).startsWith("/") ? new Response(readFileSync(u)) : realFetch(u, ...r);
MSCTranscoder.UseFromWorkerThread = false;
MSCTranscoder.JSModuleURL = join(wasm, "msc_basis_transcoder.js");
MSCTranscoder.WasmModuleURL = join(wasm, "msc_basis_transcoder.wasm");
LiteTranscoder_UASTC_RGBA_UNORM.WasmModuleURL = join(wasm, "uastc_rgba8_unorm_v2.wasm");
LiteTranscoder_UASTC_RGBA_SRGB.WasmModuleURL = join(wasm, "uastc_rgba8_srgb_v2.wasm");
ZSTDDecoder.WasmModuleURL = join(wasm, "zstddec.wasm");
const caps = { astc: false, bptc: false, s3tc: false, pvrtc: false, etc2: false, etc1: false };
let mal = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".ktx2")).sort()) {
  const orig = join(dir, f.replace(/\.ktx2$/, ".jpg"));
  const dec = await new KTX2Decoder().decode(new Uint8Array(readFileSync(join(dir, f))), caps, { forceRGBA: true });
  const m0 = dec.mipmaps[0];
  const a = new Uint8Array(m0.data.buffer, m0.data.byteOffset, m0.width * m0.height * 4);
  const { data } = await sharp(orig).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let se = 0, n = 0; const pc = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - data[i + c]; se += d * d; pc[c] += d * d; n++; }
  if (process.env.CANALES) console.log(pc.map((e) => (10 * Math.log10(65025 / (e / (n / 3) || 1e-9))).toFixed(1)).join(" / "));
  const psnr = 10 * Math.log10((255 * 255) / (se / n || 1e-9));
  const ok = psnr >= minimo;
  if (!ok) mal++;
  console.log(`${ok ? "ok " : "MAL"} ${f} ${psnr.toFixed(1)} dB (${m0.width}x${m0.height}, ${dec.mipmaps.length} niveles)`);
}
if (mal) { console.error(`${mal} texturas bajo ${minimo} dB`); process.exit(1); }
