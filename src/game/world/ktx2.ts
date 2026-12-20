/*
  Texturas KTX2 (UASTC): la GPU las guarda comprimidas (~4 veces menos memoria que un JPG descomprimido).
  El decodificador corre en el hilo principal con archivos locales (sin CDN), así funciona sin internet dentro de la APK.
  Plan B: con ?ktx=0 (o si el celular guardó un fallo) se decodifica a RGBA normal: se ve igual, solo pesa más en memoria.
*/
import { KhronosTextureContainer2 } from "@babylonjs/core";
import * as K from "@babylonjs/ktx2decoder";

let listo = false;

export function ktxActivo(): boolean {
  try {
    if (new URLSearchParams(location.search).get("ktx") === "0") return false;
    return localStorage.getItem("huellasKtxFallo") !== "1";
  } catch { return true; }
}

export function prepararKtx2(asset: (p: string) => string): void {
  if (listo) return;
  listo = true;
  const u = (n: string) => asset(`lib/ktx2/${n}`);
  const k = K as any;
  k.MSCTranscoder.JSModuleURL = u("msc_basis_transcoder.js");
  k.MSCTranscoder.WasmModuleURL = u("msc_basis_transcoder.wasm");
  k.LiteTranscoder_UASTC_ASTC.WasmModuleURL = u("uastc_astc.wasm");
  k.LiteTranscoder_UASTC_BC7.WasmModuleURL = u("uastc_bc7.wasm");
  k.LiteTranscoder_UASTC_RGBA_UNORM.WasmModuleURL = u("uastc_rgba8_unorm_v2.wasm");
  k.LiteTranscoder_UASTC_RGBA_SRGB.WasmModuleURL = u("uastc_rgba8_srgb_v2.wasm");
  k.LiteTranscoder_UASTC_R8_UNORM.WasmModuleURL = u("uastc_r8_unorm.wasm");
  k.LiteTranscoder_UASTC_RG8_UNORM.WasmModuleURL = u("uastc_rg8_unorm.wasm");
  k.ZSTDDecoder.WasmModuleURL = u("zstddec.wasm");
  k.MSCTranscoder.UseFromWorkerThread = false;
  k.WASMMemoryManager.LoadBinariesFromCurrentThread = true;
  const C: any = KhronosTextureContainer2;
  C._KTX2DecoderModule = K;
  C.DefaultNumWorkers = 0;
  // Si el celular no tiene ASTC/BC7, se decodifica a RGBA en vez de fallar.
  C.DefaultDecoderOptions.useRGBAIfASTCBC7NotAvailableWhenUASTC = true;
  if (!ktxActivo()) C.DefaultDecoderOptions.forceRGBA = true;
}
