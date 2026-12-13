import { Material, Mesh, PBRMaterial } from "@babylonjs/core";
import type { GameContext } from "../context";
import { GlslPlugin } from "./plugin";
import { GLSL_NOISE, buildMesh, linear, loadTexture, newCanvas } from "./util";

/**
 * Uniformes compartidos de las sombras de nubes sobre el suelo (v37 del original, `CSH`).
 * El módulo de atmósfera escribe: `uT.value = t * 0.05` y `uS.value = 0.2 * luz`.
 */
export const cloudShadowUniforms = { uT: { value: 0 }, uS: { value: 0 } };

export function cloudShadowEnabled(ctx: GameContext): boolean {
  return new URLSearchParams(location.search).get("clouds") !== "0" && ctx.quality.name !== "baja";
}

/** Fragmento GLSL de sombras de nubes: oscurece `surfaceAlbedo` según la posición mundial en xz. */
export const GLSL_CLOUD_APPLY = `
{ float cn = wVn(vPositionW.xz * 0.016 + vec2(uCT * 0.9, uCT * 0.35)) * 0.65 + wVn(vPositionW.xz * 0.04 + vec2(uCT * 1.6, 0.0)) * 0.35;
  surfaceAlbedo *= 1.0 - smoothstep(0.5, 0.74, cn) * uCS; }`;

/** Sombras de nubes para un material PBR cualquiera (suelo sin maqueta). */
export function addCloudShadow(mat: PBRMaterial): GlslPlugin {
  const p = new GlslPlugin(mat, {
    name: "CloudShadow",
    uniforms: { uCT: "float", uCS: "float" },
    fragment: { CUSTOM_FRAGMENT_DEFINITIONS: GLSL_NOISE, CUSTOM_FRAGMENT_UPDATE_ALPHA: GLSL_CLOUD_APPLY }
  });
  p.onBind = () => { p.set("uCT", cloudShadowUniforms.uT.value); p.set("uCS", cloudShadowUniforms.uS.value); };
  return p;
}

const TERRAIN_DEFS = `
uniform sampler2D uTop;
#ifdef HPT_DETAIL
uniform sampler2D uDs; uniform sampler2D uDg; uniform sampler2D uDc; uniform sampler2D uDn;
#endif
${GLSL_NOISE}
vec2 hpUV(vec3 wp){ return vec2((wp.x - uTopT.x) * uTopT.z, 1.0 - (wp.z - uTopT.y) * uTopT.w); }
vec3 hpNtx(sampler2D t, vec2 p){ float k = smoothstep(0.3, 0.7, wVn(p * 0.05 + 4.2)); vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p * 0.41 + 17.3; return mix(texture2D(t, p).rgb, texture2D(t, q).rgb, k); }
vec3 hpPerturb(vec3 N, vec3 pos, vec2 uv, vec3 mapN){
  vec3 q0 = dFdx(pos), q1 = dFdy(pos); vec2 st0 = dFdx(uv), st1 = dFdy(uv);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(T * (mapN.x * sc) + B * (mapN.y * sc) + N * mapN.z);
}`;

const TERRAIN_ALBEDO = `
{
  vec3 tn = normalize(vNormalW);
  float vd = length(vEyePosition.xyz - vPositionW);
  surfaceAlbedo *= texture2D(uTop, hpUV(vPositionW)).rgb;
#ifdef HPT_DETAIL
  vec2 dp = vPositionW.xz;
  float up = smoothstep(0.55, 0.92, tn.y);
#ifdef HPT_PHOTO
  float fd = 1.0 - smoothstep(35.0, 120.0, vd);
#else
  float fd = 1.0 - smoothstep(25.0, 85.0, vd);
#endif
#ifdef HPT_PHOTO
  { vec3 b = surfaceAlbedo; float sat = max(b.r, max(b.g, b.b)) - min(b.r, min(b.g, b.b)); float lb = dot(b, vec3(0.333));
    float ws = (1.0 - smoothstep(0.035, 0.09, sat / max(lb, 0.02) * 0.25)) * 0.9;
    float w2 = smoothstep(0.42, 0.62, wVn(dp * 0.07) * 0.7 + wVn(dp * 0.21 + 3.1) * 0.3);
    vec3 c1 = hpNtx(uDs, dp * uK.x), c2 = hpNtx(uDg, dp * uK.y), c3 = hpNtx(uDc, dp * uK.z);
    vec3 ph = mix(mix(c1, c2, w2), c3, ws) * uPh.x;
    float lph = dot(ph, vec3(0.333)); ph = (ph - lph) + lph * (1.0 + (lph - 0.25) * 0.55);
    { float nr = 1.0 - smoothstep(2.5, 16.0, vd); vec3 mc = texture2D(uDg, dp * uK.y * 6.3 + 5.1).rgb; vec3 mc2 = texture2D(uDs, dp * uK.x * 9.7 + 2.3).rgb;
      float ml = (dot(mc, vec3(0.333)) / max(dot(uMg, vec3(0.333)), 0.02) + dot(mc2, vec3(0.333)) / max(dot(uMs, vec3(0.333)), 0.02)) * 0.5; ph *= mix(1.0, clamp(ml, 0.55, 1.55), 0.6 * nr); }
    ph *= clamp(lb / uPh.y, 0.7, 1.3); ph = mix(vec3(dot(ph, vec3(0.333))), ph, uPh.z) * uPhTint;
    surfaceAlbedo = mix(b, ph, 0.92 * up * fd); }
#else
  { vec3 d1 = texture2D(uDs, dp * uK.x).rgb / uMs, d2 = texture2D(uDg, dp * uK.y).rgb / uMg, d3 = texture2D(uDc, dp * uK.z).rgb / uMc;
    float wg = smoothstep(0.58, 0.78, wVn(dp * 0.045)), wc = smoothstep(0.6, 0.8, wVn(dp * 0.03 + 11.7)) * (1.0 - wg);
#ifdef HPT_SOFT
    vec3 dn = pow(clamp(d1 * (1.0 - wg - wc) + d2 * wg + d3 * wc, 0.2, 3.0), vec3(0.8));
    dn = vec3(dot(dn, vec3(0.3333)));
    surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * dn, 0.55 * up * fd);
#else
    vec3 dn = pow(clamp(d1 * (1.0 - wg - wc) + d2 * wg + d3 * wc, 0.2, 3.0), vec3(1.5));
    surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * dn, 0.85 * up * fd);
#endif
  }
#endif
#endif
#ifdef HPT_FADE
  alpha *= 1.0 - smoothstep(uFade.x, uFade.y, vd);
#endif
#ifdef HPT_CLOUD
${GLSL_CLOUD_APPLY}
#endif
}`;

const TERRAIN_NORMAL = `
#ifdef HPT_DETAIL
{ vec2 nuv = hpUV(vPositionW) * uNrm.x;
  vec3 mapN = texture2D(uDn, nuv).xyz * 2.0 - 1.0; mapN.xy *= uNrm.y;
  normalW = hpPerturb(normalW, vPositionW, nuv, mapN); }
#endif`;

/** Terreno desde la maqueta (mapa de alturas + color). Rellena ctx.terrain. */
export async function setupTerrain(ctx: GameContext): Promise<void> {
  const world = ctx.world, T = world.terrain;
  if (!T) return;
  const scene = ctx.scene;
  const [mnx, mxx, mnz, mxz, mny, mxy] = T.meta;
  const waiters: (() => void)[] = [];
  const api = ctx.terrain;
  api.ready = false;
  api.whenReady = (cb) => { if (api.ready) cb(); else waiters.push(cb); };
  api.groundY = () => 0;
  api.terrainOK = () => true;
  api.walkOK = (x, z) => api.terrainOK(x, z) && (!world.walk || Math.hypot(x, z) <= world.walk);

  const img = new Image();
  img.src = ctx.asset(T.height);
  await img.decode();
  const N = img.width;
  const { c: cv, g: cx } = newCanvas(N, N);
  cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, N, N).data;
  const S = T.width / (mxx - mnx), dx = ((mxx - mnx) * S) / N, dz = ((mxz - mnz) * S) / N;
  const H = new Float32Array(N * N), V = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) {
    H[k] = (((px[k * 4] * 256 + px[k * 4 + 1]) / 65535) * (mxy - mny) + mny) * S;
    V[k] = px[k * 4 + 2] > 127 ? 1 : 0;
  }
  cv.width = cv.height = 1;

  // Distancia (en celdas, tope R) hasta el borde de la zona válida (transformada de distancia de Chebyshev).
  const R = 14, D = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) D[k] = V[k] ? 1e9 : 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i; let d = Math.min(D[k], i + 1, j + 1, N - i, N - j);
    if (i > 0) d = Math.min(d, D[k - 1] + 1);
    if (j > 0) { d = Math.min(d, D[k - N] + 1); if (i > 0) d = Math.min(d, D[k - N - 1] + 1); if (i < N - 1) d = Math.min(d, D[k - N + 1] + 1); }
    D[k] = d;
  }
  for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
    const k = j * N + i; let d = D[k];
    if (i < N - 1) d = Math.min(d, D[k + 1] + 1);
    if (j < N - 1) { d = Math.min(d, D[k + N] + 1); if (i < N - 1) d = Math.min(d, D[k + N + 1] + 1); if (i > 0) d = Math.min(d, D[k + N - 1] + 1); }
    D[k] = d;
  }
  for (let k = 0; k < N * N; k++) D[k] = Math.min(D[k], R);

  const slope = (i: number, j: number): number => {
    const a = H[j * N + Math.max(0, i - 1)], b = H[j * N + Math.min(N - 1, i + 1)], c = H[Math.max(0, j - 1) * N + i], d = H[Math.min(N - 1, j + 1) * N + i];
    return Math.atan(Math.hypot((b - a) / (2 * dx), (d - c) / (2 * dz))) * 57.3;
  };

  // Punto de partida: el claro más amplio y llano (no un hoyo ni una ladera)
  let bi = 0, bj = 0, bs = -1;
  const RR = 22;
  for (let j = RR; j < N - RR; j += 4) for (let i = RR; i < N - RR; i += 4) {
    if (D[j * N + i] < 12) continue;
    const h0 = H[j * N + i]; let c = 0, bad = false;
    for (let b2 = -RR; b2 <= RR && !bad; b2 += 3) for (let a2 = -RR; a2 <= RR; a2 += 3) {
      if (a2 * a2 + b2 * b2 > RR * RR) continue;
      const k = (j + b2) * N + i + a2;
      if (!V[k]) { bad = true; break; }
      if (Math.abs(H[k] - h0) < 0.9) c++;
    }
    if (!bad && c > bs) { bs = c; bi = i; bj = j; }
  }
  if (T.center) { bi = N >> 1; bj = N >> 1; }
  const shX = mnx * S + (bi + 0.5) * dx, shZ = mnz * S + (bj + 0.5) * dz, shY = H[bj * N + bi];
  const cell = (x: number, z: number): [number, number] => [(x + shX - mnx * S) / dx - 0.5, (z + shZ - mnz * S) / dz - 0.5];

  const h = (x: number, z: number): number => {
    const [fi, fj] = cell(x, z);
    const i = Math.max(0, Math.min(N - 2, Math.floor(fi))), j = Math.max(0, Math.min(N - 2, Math.floor(fj)));
    const u = Math.max(0, Math.min(1, fi - i)), v = Math.max(0, Math.min(1, fj - j));
    return H[j * N + i] * (1 - u) * (1 - v) + H[j * N + i + 1] * u * (1 - v) + H[(j + 1) * N + i] * (1 - u) * v + H[(j + 1) * N + i + 1] * u * v - shY;
  };
  const ok = (x: number, z: number): boolean => {
    const [fi, fj] = cell(x, z), i = Math.round(fi), j = Math.round(fj);
    if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) return false;
    return D[j * N + i] >= 8 && slope(i, j) < 32;
  };
  // Dónde puede vivir un dinosaurio: lo más llano cerca de lo pedido
  const flatNear = (x: number, z: number, rad: number, avoid?: { x: number; z: number; r?: number }[]): { x: number; z: number } => {
    let best: { x: number; z: number } | null = null, bsc = 1e9;
    for (let ox = -45; ox <= 45; ox += 3) for (let oz = -45; oz <= 45; oz += 3) {
      const X = x + ox, Z = z + oz;
      if (!ok(X, Z) || Math.hypot(X, Z) < 12 + rad || (avoid || []).some((q) => Math.hypot(X - q.x, Z - q.z) < 14 + rad + (q.r || 0))) continue;
      let mn = 1e9, mx = -1e9, okAll = true;
      for (let a = 0; a < 8; a++) {
        const xx = X + Math.cos(a * 0.785) * rad, zz = Z + Math.sin(a * 0.785) * rad;
        if (!ok(xx, zz)) { okAll = false; break; }
        const hh = h(xx, zz); mn = Math.min(mn, hh); mx = Math.max(mx, hh);
      }
      if (!okAll) continue;
      const sc = (mx - mn) * 4 + Math.hypot(ox, oz) * 0.05;
      if (sc < bsc) { bsc = sc; best = { x: X, z: Z }; }
    }
    return best || { x, z };
  };

  // Malla
  const id = new Int32Array(N * N).fill(-1);
  let nv = 0;
  for (let k = 0; k < N * N; k++) if (V[k]) id[k] = nv++;
  const pos = new Float32Array(nv * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = id[j * N + i]; if (q < 0) continue;
    pos[q * 3] = mnx * S + (i + 0.5) * dx - shX; pos[q * 3 + 1] = H[j * N + i] - shY; pos[q * 3 + 2] = mnz * S + (j + 0.5) * dz - shZ;
  }
  const idx: number[] = [];
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = id[j * N + i], b = id[j * N + i + 1], c = id[(j + 1) * N + i], d = id[(j + 1) * N + i + 1];
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    idx.push(a, c, b, b, c, d);
  }
  const mesh: Mesh = buildMesh("terrain", scene, pos, new Uint32Array(idx));
  mesh.receiveShadows = true;
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();

  // Texturas
  const aniso = ctx.quality.name === "alta" ? 8 : 4;
  const DT = T.detail;
  const [topTex, ds, dg, dc, dn] = await Promise.all([
    loadTexture(scene, ctx.asset(T.color), { srgb: true, aniso }),
    DT ? loadTexture(scene, ctx.asset(DT.sand.d), { srgb: true, repeat: true, aniso }) : null,
    DT ? loadTexture(scene, ctx.asset(DT.gravel.d), { srgb: true, repeat: true, aniso }) : null,
    DT ? loadTexture(scene, ctx.asset(DT.crack.d), { srgb: true, repeat: true, aniso }) : null,
    DT ? loadTexture(scene, ctx.asset(DT.sand.n || "img/tx_dirt_n.jpg"), { srgb: false, repeat: true, aniso }) : null
  ]);

  const defines = ["HPT_X"];
  if (DT) defines.push("HPT_DETAIL");
  if (T.photo) defines.push("HPT_PHOTO");
  if (T.soft) defines.push("HPT_SOFT");
  if (T.fade) defines.push("HPT_FADE");
  const clouds = cloudShadowEnabled(ctx);
  if (clouds) defines.push("HPT_CLOUD");

  const mat = new PBRMaterial("terrainMat", scene);
  mat.albedoColor = linear(T.tint || "#ffffff").scale(T.bright || 1);
  mat.metallic = 0; mat.roughness = 1; mat.specularIntensity = 0;
  mat.backFaceCulling = false;
  if (T.fade) mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
  const plugin = new GlslPlugin(mat, {
    name: "HpTerrain",
    defines,
    uniforms: { uTopT: "vec4", uMs: "vec3", uMg: "vec3", uMc: "vec3", uK: "vec3", uPh: "vec3", uPhTint: "vec3", uFade: "vec2", uNrm: "vec2", uCT: "float", uCS: "float" },
    samplers: ["uTop", "uDs", "uDg", "uDc", "uDn"],
    fragment: { CUSTOM_FRAGMENT_DEFINITIONS: TERRAIN_DEFS, CUSTOM_FRAGMENT_UPDATE_ALPHA: TERRAIN_ALBEDO, CUSTOM_FRAGMENT_BEFORE_LIGHTS: TERRAIN_NORMAL }
  });
  plugin.textures.set("uTop", topTex);
  if (DT && ds && dg && dc && dn) {
    plugin.textures.set("uDs", ds); plugin.textures.set("uDg", dg); plugin.textures.set("uDc", dc); plugin.textures.set("uDn", dn);
    const rep = T.width / DT.sand.size;
    plugin.set("uMs", ...DT.sand.mean); plugin.set("uMg", ...DT.gravel.mean); plugin.set("uMc", ...DT.crack.mean);
    plugin.set("uK", 1 / DT.sand.size, 1 / DT.gravel.size, 1 / DT.crack.size);
    plugin.set("uNrm", rep, T.photo ? 1.15 : 0.7);
  }
  plugin.set("uTopT", mnx * S - shX, mnz * S - shZ, 1 / (N * dx), 1 / (N * dz));
  plugin.set("uPh", T.photoBright ?? 1, T.photoLum ?? 0.12, T.photoSat ?? 1);
  plugin.set("uPhTint", ...(T.photoTint ?? [1, 1, 1]));
  plugin.set("uFade", T.fade ? T.fade[0] : 0, T.fade ? T.fade[1] : 1);
  if (clouds) plugin.onBind = () => { plugin.set("uCT", cloudShadowUniforms.uT.value); plugin.set("uCS", cloudShadowUniforms.uS.value); };
  mesh.material = mat;

  Object.assign(api, {
    groundY: h,
    terrainOK: ok,
    flatNear,
    walkOK: (x: number, z: number) => ok(x, z) && (!world.walk || Math.hypot(x, z) <= world.walk)
  });
  api.ready = true;
  ctx.onDispose(() => {
    mesh.dispose(false, true);
    [topTex, ds, dg, dc, dn].forEach((t) => t?.dispose());
    api.ready = false;
  });
  for (const f of waiters.splice(0)) f();
  ctx.events.dispatchEvent(new CustomEvent("terrain-ready"));
}
