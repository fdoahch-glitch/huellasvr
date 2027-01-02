import { DynamicTexture, Mesh, PBRMaterial, Texture, VertexBuffer, VertexData } from "@babylonjs/core";
import type { GameContext } from "../context";

/** Color del suelo (lineal) con que se funden los pies de las montañas en cada mundo. */
export const SUELO_BASE: Record<string, [number, number, number]> = {
  atacamatitan: [0.3, 0.115, 0.055], arackar: [0.33, 0.21, 0.115], patagonia: [0.1, 0.078, 0.055], stegouros: [0.24, 0.16, 0.07], aysen: [0.11, 0.105, 0.1]
};

/**
 * Montañas del horizonte: venían lisas, con un degradé de color por vértice, y eso las hacía ver de plástico.
 *  - Textura de roca (una lectura) proyectada en oblicuo: no necesita UV propias ni deja costura. Se multiplica al color que ya tenían.
 *  - Los pies se funden con el color del suelo; el verde demasiado puro se baja.
 *  - Una falda de cerros lejanos detrás del anillo tapa los huecos por donde se veía el cielo bajo la montaña.
 */
export function vestirMontanas(ctx: GameContext, malla: Mesh): void {
  const mat = malla.material as PBRMaterial, scene = ctx.scene;
  const pos = malla.getVerticesData(VertexBuffer.PositionKind), col = malla.getVerticesData(VertexBuffer.ColorKind);
  if (!pos || !col) return;
  const n = pos.length / 3, nc = col.length / n, w = malla.computeWorldMatrix(true).m, base = (SUELO_BASE[ctx.worldKey] ?? SUELO_BASE.arackar).map((v) => v * 0.45);   // las laderas del terreno quedan en sombra propia
  const c2 = new Float32Array(n * 4), uv = new Float32Array(n * 2), P = 34;
  let br = 0, bg = 0, bb = 0, bn = 0;
  for (let i = 0; i < n; i++) {
    const a = pos[i * 3], b = pos[i * 3 + 1], c = pos[i * 3 + 2];
    const x = a * w[0] + b * w[4] + c * w[8] + w[12], y = a * w[1] + b * w[5] + c * w[9] + w[13], z = a * w[2] + b * w[6] + c * w[10] + w[14];
    uv[i * 2] = (x + z * 0.6) / P; uv[i * 2 + 1] = (y * 1.25 + (x - z) * 0.5) / P;
    let r = col[i * nc], g = col[i * nc + 1], u = col[i * nc + 2];
    const l = r * 0.3 + g * 0.6 + u * 0.1;
    if (g > r && g > u) { const k = Math.min(0.5, ((g - Math.max(r, u)) / g) * 0.8); r += (l * 1.12 - r) * k; g += (l * 0.95 - g) * k; u += (l * 0.7 - u) * k; }
    const pie = 1 - Math.min(1, Math.max(0, (y - 9) / 17)), kp = pie * pie * (3 - 2 * pie) * 0.95;
    r += (base[0] - r) * kp; g += (base[1] - g) * kp; u += (base[2] - u) * kp;
    if (y > 12 && y < 30) { br += r; bg += g; bb += u; bn++; }
    c2[i * 4] = r; c2[i * 4 + 1] = g; c2[i * 4 + 2] = u; c2[i * 4 + 3] = 1;
  }
  malla.setVerticesData(VertexBuffer.ColorKind, c2, false, 4);
  malla.setVerticesData(VertexBuffer.UVKind, uv, false, 2);
  malla.hasVertexAlpha = false;
  if (!mat.metadata?.roca) {
    mat.metadata = { ...(mat.metadata ?? {}), roca: true };
    void texturaRoca(ctx).then((t) => { if (!t) return; mat.albedoTexture = t; mat.albedoColor.scaleInPlace(2); ctx.onDispose(() => t.dispose()); });
  }

  // falda de cerros lejanos
  const S = 96, R = 312, p: number[] = [], cc: number[] = [], nn: number[] = [], id: number[] = [], uu: number[] = [];
  const cr = bn ? br / bn : base[0], cg = bn ? bg / bn : base[1], cb = bn ? bb / bn : base[2];
  for (let i = 0; i <= S; i++) {
    const a = (i / S) * 6.28319, h = 27 + 7 * Math.sin(a * 5 + 1) + 5 * Math.sin(a * 11 + 2) + 3 * Math.sin(a * 23), x = Math.cos(a) * R, z = Math.sin(a) * R;
    for (const [y, k] of [[-4, 0.95], [h, 0.8]] as const) { p.push(x, y, z); cc.push(cr * k, cg * k, cb * k, 1); nn.push(-Math.cos(a) * 0.6, 0.8, -Math.sin(a) * 0.6); uu.push((x + z * 0.6) / P, (y * 1.25 + (x - z) * 0.5) / P); }
    if (i < S) id.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const f = new Mesh("faldaLejana", scene), vd = new VertexData();
  vd.positions = p; vd.colors = cc; vd.normals = nn; vd.indices = id; vd.uvs = uu;
  vd.applyToMesh(f);
  f.hasVertexAlpha = false; f.isPickable = false; f.material = mat;
  f.freezeWorldMatrix();
  ctx.onDispose(() => f.dispose());
}

/** Roca en gris, normalizada a brillo medio 0,5 (el material la multiplica por 2): aporta grano sin cambiar el color de la montaña. */
async function texturaRoca(ctx: GameContext): Promise<Texture | null> {
  const im = new Image();
  im.src = ctx.asset("img/tx_stones_d.jpg");
  try { await im.decode(); } catch { return null; }
  const T = 512, t = new DynamicTexture("montanaRoca", { width: T, height: T }, ctx.scene, true, Texture.TRILINEAR_SAMPLINGMODE), g = t.getContext() as CanvasRenderingContext2D;
  g.drawImage(im, 0, 0, T, T);
  const d = g.getImageData(0, 0, T, T), a = d.data;
  let m = 0;
  for (let i = 0; i < a.length; i += 4) m += a[i] * 0.3 + a[i + 1] * 0.6 + a[i + 2] * 0.1;
  m /= a.length / 4;
  for (let i = 0; i < a.length; i += 4) { const v = Math.max(20, Math.min(255, 188 + ((a[i] * 0.3 + a[i + 1] * 0.6 + a[i + 2] * 0.1) / m - 1) * 150)); a[i] = a[i + 1] = a[i + 2] = v; }   // 188 en sRGB = 0,5 lineal
  g.putImageData(d, 0, 0);
  t.update(true);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return t;
}
