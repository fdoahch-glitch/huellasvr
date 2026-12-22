import { ktxActivo, prepararKtx2 } from "../world/ktx2";
import { Color3, PBRMaterial, RawTexture, Texture, type AssetContainer, type Scene } from "@babylonjs/core";
import type { GameContext } from "../context";

/* ---------- Piel de dinosaurio: nitidez (anisotropía), micro-relieve de escamas y texturas 2K opcionales ----------
   - Anisotropía: 4x baja · 8x media · 16x alta.
   - Micro-relieve: textura de escamas generada aquí (sin archivos) repetida sobre el cuerpo, como "detail map" del PBR:
     canal R = variación de color, G/A = normal, B = rugosidad. En calidad baja solo color/brillo (sin relieve).
   - Texturas 2K opcionales: models/tex2k/<modelo>_c.jpg (color), _n.jpg (normal) y _mr.jpg (metal/rugosidad), si existen.
   - ?skin=0 lo desactiva. Los materiales se comparten entre todos los dinosaurios de la misma especie. */

const SIZE = 256;
let detailData: Uint8Array | null = null;

function detailBytes(): Uint8Array {
  if (detailData) return detailData;
  const S = SIZE, N = 14;
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pts: [number, number][] = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pts.push([i + 0.15 + rnd() * 0.7, j + 0.15 + rnd() * 0.7]);
  const H = new Float32Array(S * S);
  const sm = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * N, v = (y / S) * N, ci = Math.floor(u), cj = Math.floor(v);
      let f1 = 9, f2 = 9;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ni = ci + di, nj = cj + dj, wi = ((ni % N) + N) % N, wj = ((nj % N) + N) % N, q = pts[wj * N + wi];
          const d = Math.hypot(q[0] + (ni - wi) - u, q[1] + (nj - wj) - v);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      H[y * S + x] = Math.pow(sm(0, 0.9, f2 - f1), 0.85) + (rnd() - 0.5) * 0.05; // escamas: centro alto, bordes hundidos
    }
  }
  const out = new Uint8Array(S * S * 4), K = 3.2 * 1.25;
  const at = (x: number, y: number): number => H[((y + S) % S) * S + ((x + S) % S)];
  const byte = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let nx = -(at(x + 1, y) - at(x - 1, y)) * K, ny = -(at(x, y + 1) - at(x, y - 1)) * K;
      const l = Math.hypot(nx, ny);
      if (l > 0.95) { nx *= 0.95 / l; ny *= 0.95 / l; }
      const h = Math.max(0, Math.min(1, H[y * S + x]));
      const i = (y * S + x) * 4;
      out[i] = byte(Math.sqrt(1 + (h - 0.42) * 0.34) / 2);     // R: factor de color (2·R)²
      out[i + 1] = byte(ny * 0.5 + 0.5);                        // G: normal Y
      out[i + 2] = byte(0.5 + (0.42 - h) * 0.24);               // B: rugosidad
      out[i + 3] = byte(nx * 0.5 + 0.5);                        // A: normal X
    }
  }
  return (detailData = out);
}

function detailTexture(scene: Scene, rep: number): RawTexture {
  const t = RawTexture.CreateRGBATexture(detailBytes(), SIZE, SIZE, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.uScale = t.vScale = rep;
  t.anisotropicFilteringLevel = 4;
  return t;
}

/** Mapa de detalle real (CC0) por especie, empaquetado como el procedural (R color, G/A normal, B rugosidad). Ver CREDITS.md. */
const PIEL: Record<string, string> = {
  arackar: "piel_cuero", atacamatitan: "piel_cuero",        // titanosaurios: piel gruesa y arrugada
  stegouros: "piel_escamas", gonkoken: "piel_lagarto", chilesaurus: "piel_lagarto"
};

/** Matiz de camuflaje según el hábitat de cada especie (multiplica el color; muy suave, también en celular). */
const HABITAT: Record<string, [number, number, number]> = {
  atacamatitan: [1.06, 0.98, 0.88],   // Tolar: areniscas rojizas continentales (Antofagasta) → piel cálida, ocre-terrosa
  arackar: [1.0, 0.97, 0.92],         // Hornitos: conglomerados y lagos volcánicos (Atacama) → pardo grisáceo
  gonkoken: [0.94, 1.02, 0.9],        // Dorotea: delta/costa (Magallanes) → verde oliva húmedo
  stegouros: [0.95, 0.99, 0.92],      // Dorotea: canal fluvial → pardo verdoso oscuro
  chilesaurus: [0.93, 1.0, 0.95]      // Toqui: abanico volcánico y costa somera (Aysén) → gris verdoso
};

function especie(src: string): string {
  return (src.split("/").pop() ?? "").replace(/\.glb.*$/, "").replace(/^lo_/, "");
}

function detailReal(ctx: GameContext, src: string, rep: number): Texture | null {
  const f = PIEL[especie(src)];
  if (!f) return null;
  const t = new Texture(ctx.asset(`models/detail/${f}.png?v=1`), ctx.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.uScale = t.vScale = rep * 0.5;
  t.anisotropicFilteringLevel = 4;
  return t;
}

/** En celular se usan solo las texturas originales del modelo: sin detalle extra ni 2K (menos GPU, menos memoria, sin riesgo de texturas en blanco). */
const MOVIL = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);

export function skinContainer(ctx: GameContext, container: AssetContainer, src: string, len: number): void {
  if (new URLSearchParams(location.search).get("skin") === "0") return;
  try {
    const q = ctx.quality.name;
    const max = ctx.engine.getCaps().maxAnisotropy || 4;
    const A = Math.max(1, Math.min(max, q === "baja" ? 4 : q === "media" ? 8 : 16));
    const rep = Math.max(9, Math.min(30, 16 * Math.sqrt((len || 4) / 4)));
    for (const m of container.materials) {
      if (!(m instanceof PBRMaterial)) continue;
      for (const t of m.getActiveTextures()) t.anisotropicFilteringLevel = A;
      const h = HABITAT[especie(src)];
      if (h && m.albedoTexture) m.albedoColor = new Color3(h[0], h[1], h[2]);
      if (m.albedoTexture && !MOVIL) {
        const d = m.detailMap;
        d.texture = detailReal(ctx, src, rep) ?? detailTexture(ctx.scene, rep);
        d.diffuseBlendLevel = 1;
        d.roughnessBlendLevel = 1;
        d.bumpLevel = q === "baja" ? 0 : 1;
        d.isEnabled = true;
      }
      if (q !== "baja" && !MOVIL) upgrade2k(ctx, m, src, A);
    }
  } catch (e) {
    console.warn("skin", e);
  }
}

/** Si existe models/tex2k/<modelo>_*.jpg se carga en segundo plano y reemplaza a la textura original. */
function upgrade2k(ctx: GameContext, m: PBRMaterial, src: string, A: number): void {
  prepararKtx2(ctx.asset);
  const base = (src.split("/").pop() ?? "").replace(/\.glb.*$/, "");
  const slots: ["albedoTexture" | "bumpTexture" | "metallicTexture", string][] = [
    ["albedoTexture", "_c"], ["bumpTexture", "_n"], ["metallicTexture", "_mr"]
  ];
  const movil = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
  if (movil && ctx.worldKey === "portada") return;   // menú en celular: texturas originales (ahorra ~300 MB de video)
  for (const [slot, suf] of slots) {
    if (movil && slot !== "albedoTexture") continue;  // celular: 2K solo en el color; relieve y brillo quedan en 1K
    const old = m[slot];
    if (!(old instanceof Texture)) continue;
    const aplicar = (t: Texture): void => {
      t.anisotropicFilteringLevel = A;
      t.wrapU = old.wrapU;
      t.wrapV = old.wrapV;
      t.coordinatesIndex = old.coordinatesIndex;
      t.gammaSpace = old.gammaSpace;
      m[slot] = t;
      old.dispose();
    };
    const cargarJpg = (): void => {
      const tj: Texture = new Texture(ctx.asset(`models/tex2k/${base}${suf}.jpg?v=33`), ctx.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE,
        () => aplicar(tj), () => { tj.dispose(); });
    };
    // Relieve (_n): se queda en JPG, porque comprimido pierde detalle fino. Color y metal/rugosidad: KTX2.
    if (!ktxActivo() || slot === "bumpTexture") { cargarJpg(); continue; }
    // KTX2 primero (la GPU lo guarda comprimido); si falla por cualquier motivo, plan B: el JPG de siempre.
    const tk: Texture = new Texture(ctx.asset(`models/tex2k/${base}${suf}.ktx2?v=1`), ctx.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE,
      () => aplicar(tk), () => { tk.dispose(); cargarJpg(); });
  }
}
