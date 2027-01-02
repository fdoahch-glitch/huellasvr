import { Mesh, PBRMaterial, VertexData } from "@babylonjs/core";
import type { GameContext } from "../context";
import { mulberry32 } from "./util";
import { aligerarPbr } from "./pbrLite";

/* ================= Plantas bajas, hojarasca y piedras alrededor del jugador =================
   Antes el suelo cercano —media pantalla en el visor— era un plano vacío. Ahora una franja de ~20 m alrededor del jugador se llena con
   helechos, matas, ramas y piedras de verdad (geometría con volumen, no láminas), que se reciclan al caminar: siempre son las mismas
   copias, unas pocas mallas y una sola llamada de dibujo por tipo.
   - Sin texturas ni transparencias: el color va en los vértices y la base es más oscura (oclusión ya calculada). En Mali lo caro es el
     relleno con recorte de alfa, y aquí no hay.
   - Sin pasto: no existían praderas. Helechos, colas de caballo y matas secas, según el mundo.
   ?suelo=0 lo apaga. */

type RGB = [number, number, number];
interface Tipo { malla: "helecho" | "mata" | "cola" | "piedra" | "rama" | "hojas"; por: number; min: number; max: number; col: RGB; var: number; mancha: number }

/** Proporción de celdas (1,3 m) que ocupa cada tipo; `mancha` 1 = crece en grupos, 0 = repartido. */
const MUNDOS: Record<string, Tipo[]> = {
  atacamatitan: [
    { malla: "piedra", por: 0.34, min: 0.05, max: 0.2, col: [0.15, 0.062, 0.038], var: 0.25, mancha: 0.3 },
    { malla: "mata", por: 0.2, min: 0.28, max: 0.55, col: [0.24, 0.17, 0.07], var: 0.25, mancha: 0.8 },
    { malla: "rama", por: 0.09, min: 0.5, max: 1.1, col: [0.27, 0.17, 0.1], var: 0.2, mancha: 0.3 },
    { malla: "helecho", por: 0.05, min: 0.4, max: 0.7, col: [0.13, 0.13, 0.045], var: 0.2, mancha: 1 }
  ],
  arackar: [
    { malla: "piedra", por: 0.32, min: 0.05, max: 0.2, col: [0.17, 0.118, 0.075], var: 0.25, mancha: 0.3 },
    { malla: "mata", por: 0.28, min: 0.28, max: 0.6, col: [0.23, 0.185, 0.075], var: 0.25, mancha: 0.8 },
    { malla: "rama", por: 0.09, min: 0.5, max: 1.1, col: [0.25, 0.18, 0.11], var: 0.2, mancha: 0.3 },
    { malla: "helecho", por: 0.1, min: 0.4, max: 0.8, col: [0.12, 0.135, 0.045], var: 0.2, mancha: 1 }
  ],
  patagonia: [
    { malla: "helecho", por: 0.3, min: 0.5, max: 1.05, col: [0.07, 0.11, 0.032], var: 0.3, mancha: 1 },
    { malla: "cola", por: 0.16, min: 0.4, max: 0.85, col: [0.09, 0.13, 0.05], var: 0.25, mancha: 1 },
    { malla: "hojas", por: 0.3, min: 0.35, max: 0.7, col: [0.27, 0.16, 0.07], var: 0.35, mancha: 0.3 },
    { malla: "piedra", por: 0.16, min: 0.05, max: 0.18, col: [0.08, 0.076, 0.068], var: 0.25, mancha: 0.2 },
    { malla: "rama", por: 0.08, min: 0.5, max: 1.2, col: [0.15, 0.1, 0.065], var: 0.2, mancha: 0.3 }
  ],
  stegouros: [
    { malla: "helecho", por: 0.3, min: 0.5, max: 1.0, col: [0.1, 0.13, 0.035], var: 0.3, mancha: 1 },
    { malla: "mata", por: 0.18, min: 0.3, max: 0.6, col: [0.17, 0.155, 0.05], var: 0.25, mancha: 0.8 },
    { malla: "hojas", por: 0.32, min: 0.35, max: 0.7, col: [0.33, 0.19, 0.07], var: 0.35, mancha: 0.3 },
    { malla: "piedra", por: 0.14, min: 0.05, max: 0.18, col: [0.11, 0.088, 0.06], var: 0.25, mancha: 0.2 },
    { malla: "rama", por: 0.08, min: 0.5, max: 1.2, col: [0.2, 0.13, 0.08], var: 0.2, mancha: 0.3 }
  ],
  aysen: [
    { malla: "helecho", por: 0.28, min: 0.5, max: 1.05, col: [0.07, 0.105, 0.04], var: 0.3, mancha: 1 },
    { malla: "cola", por: 0.18, min: 0.4, max: 0.9, col: [0.085, 0.12, 0.055], var: 0.25, mancha: 1 },
    { malla: "piedra", por: 0.26, min: 0.06, max: 0.24, col: [0.065, 0.065, 0.067], var: 0.25, mancha: 0.3 },
    { malla: "hojas", por: 0.16, min: 0.35, max: 0.7, col: [0.25, 0.16, 0.08], var: 0.35, mancha: 0.3 },
    { malla: "rama", por: 0.08, min: 0.5, max: 1.2, col: [0.15, 0.11, 0.08], var: 0.2, mancha: 0.3 }
  ]
};

const CELDA = 1.3, RADIO = 20, CERCA = 7, N = Math.ceil(RADIO / CELDA);

/** Geometría suelta: triángulos con color de vértice (sombra propia) y normales dobladas hacia arriba (luz suave, sin facetas). */
class Forma {
  p: number[] = []; c: number[] = []; n: number[] = []; i: number[] = [];
  v(x: number, y: number, z: number, k: number, nx = 0, ny = 1, nz = 0): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.p.push(x, y, z); this.c.push(k, k, k, 1); this.n.push(nx / l, ny / l, nz / l);
    return this.p.length / 3 - 1;
  }
  t(a: number, b: number, c: number): void { this.i.push(a, b, c); }
}

/** `q`: 1 = versión de cerca; 0 = versión liviana para más de 7 m (un tercio o menos de los triángulos). */
const FORMAS: Record<Tipo["malla"], (f: Forma, r: () => number, q: number) => void> = {
  // fronda arqueada con pinnas finas a los dos lados, cada una un poco caída
  helecho(f, r, q1) {
    const H = q1 ? 6 : 5, P = q1 ? 11 : 4, an = q1 ? 0.05 : 0.17;
    for (let h = 0; h < H; h++) {
      const a = (h / H) * 6.283 + (r() - 0.5) * 0.6, ca = Math.cos(a), sa = Math.sin(a), L = 0.7 + r() * 0.45, alto = 0.34 + r() * 0.3, gir = (r() - 0.5) * 0.5;
      const eje = (t: number): [number, number, number] => { const g = gir * t * t; return [(ca - sa * g) * L * t, alto * Math.sin(Math.min(1, t) * 2.3), (sa + ca * g) * L * t]; };
      for (let k = 0; k < P; k++) {
        const t = 0.14 + (k / P) * 0.84, e = eje(t), e2 = eje(t + an), w = (0.06 + 0.2 * Math.sin(Math.min(1, t * 1.02) * 2.9 + 0.1)) * L, s = 0.4 + 0.65 * t, v = 0.85 + r() * 0.3;
        for (const q of [-1, 1]) {
          const m = f.v(e[0], e[1], e[2], s * 0.7 * v, ca * 0.3, 1, sa * 0.3), m2 = f.v(e2[0], e2[1], e2[2], s * 0.8 * v, ca * 0.3, 1, sa * 0.3);
          const pt = f.v(e2[0] - sa * q * w + ca * w * 0.45, e2[1] - w * 0.3, e2[2] + ca * q * w + sa * w * 0.45, s * 1.2 * v, -sa * q * 0.5, 1, ca * q * 0.5);
          f.t(m, m2, pt);
        }
      }
    }
  },
  // mata de hojas finas que nacen de un punto
  mata(f, r, q1) {
    for (let h = 0; h < (q1 ? 20 : 7); h++) {
      const a = r() * 6.283, ca = Math.cos(a), sa = Math.sin(a), ab = 0.15 + r() * 0.6, al = 0.55 + r() * 0.45, w = (0.016 + r() * 0.014) * (q1 ? 1 : 1.9), b = r() * 0.07;
      const v0 = f.v(ca * b - sa * w, 0, sa * b + ca * w, 0.3, ca, 1.2, sa), v1 = f.v(ca * b + sa * w, 0, sa * b - ca * w, 0.3, ca, 1.2, sa);
      const mx = ca * (b + ab * 0.35), mz = sa * (b + ab * 0.35), my = al * 0.62;
      const v2 = f.v(mx - sa * w * 0.9, my, mz + ca * w * 0.9, 0.85, ca, 1.2, sa), v3 = f.v(mx + sa * w * 0.9, my, mz - ca * w * 0.9, 0.85, ca, 1.2, sa);
      const v4 = f.v(ca * (b + ab), al * (0.95 - ab * 0.35), sa * (b + ab), 1.2, ca, 1.2, sa);
      if (q1) { f.t(v0, v1, v2); f.t(v1, v3, v2); f.t(v2, v3, v4); } else f.t(v0, v1, v4);
    }
  },
  // cola de caballo: tallos rectos con anillos de ramitas
  cola(f, r, q1) {
    const R6 = q1 ? 6 : 3;
    for (let h = 0; h < (q1 ? 4 : 3); h++) {
      const a = r() * 6.283, d = h ? 0.1 + r() * 0.18 : 0, x = Math.cos(a) * d, z = Math.sin(a) * d, al = 0.6 + r() * 0.5, ix = (r() - 0.5) * 0.14, iz = (r() - 0.5) * 0.14, w = 0.011;
      for (const g of [0, 1.571]) {
        const cx = Math.cos(g) * w, cz = Math.sin(g) * w;
        f.t(f.v(x - cx, 0, z - cz, 0.35), f.v(x + cx, 0, z + cz, 0.35), f.v(x + ix, al, z + iz, 1.1));
      }
      for (let k = 1; k < (q1 ? 5 : 4); k++) {
        const t = k / 5.4, R = 0.17 * (1.1 - t), y = al * t, g0 = r() * 6;
        for (let j = 0; j < R6; j++) {
          const g = g0 + (j / R6) * 6.283, cg = Math.cos(g), sg = Math.sin(g), bx = x + ix * t, bz = z + iz * t;
          f.t(f.v(bx, y, bz, 0.55 + t * 0.3), f.v(bx + cg * 0.05 - sg * 0.012, y + 0.035, bz + sg * 0.05 + cg * 0.012, 0.8), f.v(bx + cg * R, y + 0.1, bz + sg * R, 1.15, cg * 0.4, 1, sg * 0.4));
        }
      }
    }
  },
  // piedra redondeada, medio enterrada
  piedra(f, r, q1) {
    const A = q1 ? 8 : 5, B = q1 ? 3 : 2, base = f.p.length / 3, jit = Array.from({ length: A * B }, () => 0.82 + r() * 0.36);
    for (let b = 0; b < B; b++) for (let a = 0; a < A; a++) {
      const g = (a / A) * 6.283, e = (q1 ? [-0.25, 0.3, 0.95] : [-0.2, 0.55])[b], R = Math.cos(e) * jit[b * A + a], y = Math.sin(e) * 0.72;
      f.v(Math.cos(g) * R * 1.25, y, Math.sin(g) * R, [0.38, 0.85, 1.08][b], Math.cos(g) * Math.cos(e), Math.sin(e) + 0.25, Math.sin(g) * Math.cos(e));
    }
    const top = f.v(0, 0.74, 0, 1.15);
    for (let a = 0; a < A; a++) {
      const a2 = (a + 1) % A;
      for (let b = 0; b < B - 1; b++) { const p = base + b * A + a, q = base + b * A + a2; f.t(p, q, p + A); f.t(q, q + A, p + A); }
      f.t(base + (B - 1) * A + a, base + (B - 1) * A + a2, top);
    }
  },
  // rama caída con una horqueta
  rama(f, r) {
    const palo = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, w: number): void => {
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w, nz = (dx / l) * w;
      const a = [f.v(x0 + nx, y0 - w * 0.6, z0 + nz, 0.35, nx, w * 0.3, nz), f.v(x0, y0 + w, z0, 1.1), f.v(x0 - nx, y0 - w * 0.6, z0 - nz, 0.35, -nx, w * 0.3, -nz)];
      const k = 0.5, b = [f.v(x1 + nx * k, y1 - w * 0.3, z1 + nz * k, 0.45, nx, w * 0.3, nz), f.v(x1, y1 + w * k, z1, 1.1), f.v(x1 - nx * k, y1 - w * 0.3, z1 - nz * k, 0.45, -nx, w * 0.3, -nz)];
      for (const j of [0, 1]) { f.t(a[j], a[j + 1], b[j]); f.t(a[j + 1], b[j + 1], b[j]); }
    };
    palo(-0.5, 0, 0.02, 0.02, 0.07, 0.05, 0.035); palo(0.02, 0.07, 0.05, 0.5, -0.03, 0.03, 0.024);
    palo(0.0, 0.06, 0.05, 0.27, 0.3 + r() * 0.05, 0.06, 0.016); palo(-0.2, 0.04, 0.035, -0.06, -0.24, 0.05, 0.013);
  },
  // hojas caídas
  hojas(f, r, q1) {
    for (let h = 0; h < (q1 ? 16 : 6); h++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 0.9, x = Math.cos(a) * d, z = Math.sin(a) * d, g = r() * 6.283, L = (0.07 + r() * 0.08) * (q1 ? 1 : 1.35), w = L * 0.32, cg = Math.cos(g), sg = Math.sin(g), y = 0.02 + r() * 0.02, k = 0.6 + r() * 0.75, lev = r() * 0.05;
      const p = f.v(x - cg * L, y, z - sg * L, k * 0.8), q = f.v(x + cg * L, y + lev, z + sg * L, k), s = f.v(x - sg * w, y + lev + 0.008, z + cg * w, k * 1.1), t = f.v(x + sg * w, y, z - cg * w, k * 0.75);
      f.t(p, t, s); f.t(t, q, s);
    }
  }
};

const azar = (x: number, z: number, s: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(s, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const manchas = (x: number, z: number, s: number): number => 0.5 + 0.28 * Math.sin(x * 0.31 + s * 2.1 + Math.sin(z * 0.17 + s)) + 0.28 * Math.sin(z * 0.27 - s * 1.3 + Math.sin(x * 0.13));

export function setupSuelo(ctx: GameContext): void {
  const tipos = MUNDOS[ctx.worldKey];
  if (!tipos || ctx.world.hub || new URLSearchParams(location.search).get("suelo") === "0") return;
  const dens = ctx.quality.name === "baja" ? 0.6 : ctx.quality.name === "media" ? 1.3 : 2.1;
  ctx.terrain.whenReady(() => {
    const scene = ctx.scene;
    const mat = new PBRMaterial("sueloVivo", scene);
    mat.metallic = 0; mat.roughness = 1; mat.specularIntensity = 0;
    mat.backFaceCulling = false; mat.twoSidedLighting = false;
    mat.maxSimultaneousLights = 2;
    aligerarPbr(mat);
    const CAP = (N * 2 + 1) ** 2;
    const capas = tipos.flatMap((t, s) => [1, 0].map((q1) => {
      const f = new Forma();
      FORMAS[t.malla](f, mulberry32(77 + s * 13), q1);
      const m = new Mesh(`suelo:${t.malla}${q1 ? "" : ":lejos"}`, scene), vd = new VertexData();
      vd.positions = f.p; vd.normals = f.n; vd.colors = f.c; vd.indices = f.i;
      vd.applyToMesh(m);
      m.hasVertexAlpha = false;
      m.material = mat;
      m.isPickable = false;
      m.receiveShadows = false;
      m.alwaysSelectAsActiveMesh = true;
      m.doNotSyncBoundingInfo = true;
      const cap = Math.min(CAP, Math.ceil(CAP * t.por * dens * 1.6) + 20), mats = new Float32Array(cap * 16), cols = new Float32Array(cap * 4).fill(1);
      m.thinInstanceSetBuffer("matrix", mats, 16, false);
      m.thinInstanceSetBuffer("color", cols, 4, false);
      return { t, s, q1, m, mats, cols, cap };
    }));
    // dato fijo de cada celda (altura y si hay agua): se calcula una vez y se recuerda
    const celdas = new Map<number, number>();
    const altura = (ix: number, iz: number, x: number, z: number): number => {
      const k = (ix + 2048) * 4096 + iz + 2048;
      let y = celdas.get(k);
      if (y === undefined) {
        const g = ctx.terrain.groundY(x, z), p = Math.abs(ctx.terrain.groundY(x + 0.6, z) - g) + Math.abs(ctx.terrain.groundY(x, z + 0.6) - g);
        y = ctx.water.distTo(x, z) < 0.9 || p > 0.55 ? NaN : g;
        if (celdas.size > 12000) celdas.clear();
        celdas.set(k, y);
      }
      return y;
    };
    let ux = 1e9, uz = 1e9;
    const llenar = (cx: number, cz: number): void => {
      ux = cx; uz = cz;
      const ci = Math.round(cx / CELDA), cj = Math.round(cz / CELDA);
      for (const c of capas) {
        const { t, s, q1, mats, cols } = c, M = q1 ? Math.ceil(CERCA / CELDA) + 1 : N;
        let n = 0;
        for (let iz = cj - M; iz <= cj + M; iz++) for (let ix = ci - M; ix <= ci + M; ix++) {
          const h = azar(ix, iz, s * 7 + 1), mz = manchas(ix, iz, s);
          if (h > t.por * dens * (1 - t.mancha + t.mancha * 2 * mz * mz * 1.35) || n >= c.cap) continue;
          const x = (ix + azar(ix, iz, s * 7 + 2) - 0.5) * CELDA, z = (iz + azar(ix, iz, s * 7 + 3) - 0.5) * CELDA, d = Math.hypot(x - cx, z - cz);
          if (d > RADIO || (q1 ? d >= CERCA : d < CERCA)) continue;
          const y = altura(ix * 4 + s, iz, x, z);   // cada tipo cae en su propio punto de la celda
          if (y !== y) continue;
          const q = azar(ix, iz, s * 7 + 4), borde = Math.min(1, (RADIO - d) / 5);   // crece al entrar en la franja: no aparece de golpe
          const e = (t.min + (t.max - t.min) * q * q) * borde, g = azar(ix, iz, s * 7 + 5) * 6.283, cg = Math.cos(g) * e, sg = Math.sin(g) * e, ey = e * (0.8 + 0.4 * azar(ix, iz, s * 7 + 6)), o = n * 16;
          mats[o] = cg; mats[o + 1] = 0; mats[o + 2] = -sg; mats[o + 3] = 0;
          mats[o + 4] = 0; mats[o + 5] = ey; mats[o + 6] = 0; mats[o + 7] = 0;
          mats[o + 8] = sg; mats[o + 9] = 0; mats[o + 10] = cg; mats[o + 11] = 0;
          mats[o + 12] = x; mats[o + 13] = y; mats[o + 14] = z; mats[o + 15] = 1;
          const k = 1 + (azar(ix, iz, s * 7 + 7) - 0.5) * 2 * t.var, w = (azar(ix, iz, s * 7 + 8) - 0.5) * t.var * 0.6, u = n * 4;
          cols[u] = t.col[0] * k * (1 + w); cols[u + 1] = t.col[1] * k; cols[u + 2] = t.col[2] * k * (1 - w);
          n++;
        }
        c.m.thinInstanceCount = n;
        c.m.thinInstanceBufferUpdated("matrix");
        c.m.thinInstanceBufferUpdated("color");
        c.m.setEnabled(n > 0);
      }
    };
    const p0 = ctx.rig.position;
    llenar(p0.x, p0.z);
    ctx.onFrame(() => {
      const p = ctx.rig.position;
      if (Math.hypot(p.x - ux, p.z - uz) > 1.1) llenar(p.x, p.z);
    });
    ctx.onDispose(() => { for (const c of capas) c.m.dispose(); mat.dispose(); });
  });
}
