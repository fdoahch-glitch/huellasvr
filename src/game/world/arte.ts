import { Color4, InstancedMesh, Material, Mesh, Quaternion, TransformNode, VertexBuffer, type AbstractMesh, type AssetContainer } from "@babylonjs/core";
import type { GameContext } from "../context";
import { parseSun } from "../createContext";

/* ================= Arte horneado del mundo (sin costo de GPU) =================
   Todo se calcula UNA vez al cargar el mundo, en la CPU, y queda guardado en datos que el juego ya leía:
   - Terreno: sombras de relieve, oclusión y transiciones de suelo (roca, barro, arena) como COLOR DE VÉRTICE.
     El material ya multiplicaba el albedo por el color de vértice si existía; no hay textura, shader ni pasada nueva.
   - Árboles, arbustos y rocas: cada instancia recibe su propio tinte con un buffer de color por instancia (un atributo de
     vértice que se suma al ya existente) y una pequeña variación de escala/giro. Las mallas se siguen compartiendo.
   ?arte=0 lo apaga todo para comparar. */

export const arteActivo = (): boolean => new URLSearchParams(location.search).get("arte") !== "0";

const suave = (a: number, b: number, x: number): number => {
  if (b - a < 1e-6) return x < b ? 0 : 1;   // valle totalmente plano (Patagonia): sin esto daba NaN y el suelo del otro lado del río salía negro
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Número pseudoaleatorio estable a partir de un texto (el mismo objeto sale igual en cada carga). */
function semilla(texto: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash2 = (x: number, y: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Ruido de valor suave (0..1). */
function ruido(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (hash2(ix, iz) * (1 - u) + hash2(ix + 1, iz) * u) * (1 - v) + (hash2(ix, iz + 1) * (1 - u) + hash2(ix + 1, iz + 1) * u) * v;
}

/* ---------------- Terreno ---------------- */

type RGB = [number, number, number];
interface PaletaSuelo { roca: RGB; barro: RGB; bajo: RGB; alto: RGB }

/** Colores (multiplicadores del albedo de la textura) de las transiciones de cada mundo. */
const SUELO: Record<string, PaletaSuelo> = {
  atacamatitan: { roca: [0.8, 0.72, 0.68], barro: [0.82, 0.68, 0.56], bajo: [1.1, 1.03, 0.88], alto: [1.05, 0.98, 0.9] },
  arackar: { roca: [0.82, 0.74, 0.68], barro: [0.8, 0.68, 0.56], bajo: [1.08, 1.02, 0.88], alto: [1.04, 0.98, 0.9] },
  patagonia: { roca: [0.78, 0.8, 0.82], barro: [0.72, 0.65, 0.56], bajo: [0.94, 1.0, 0.9], alto: [0.98, 1.0, 1.02] },
  stegouros: { roca: [0.78, 0.8, 0.82], barro: [0.7, 0.64, 0.56], bajo: [0.88, 1.0, 0.9], alto: [0.98, 1.0, 1.02] },
  aysen: { roca: [0.76, 0.8, 0.84], barro: [0.68, 0.63, 0.56], bajo: [0.84, 0.99, 0.88], alto: [0.96, 1.0, 1.04] }
};

export interface ResumenTerreno { vertices: number; ms: number; sombraMedia: number }

/**
 * Hornea en el color de vértice del terreno: sombra de relieve del sol (cerros que tapan la luz), oclusión de hondonadas y las
 * transiciones de suelo (roca en pendientes, barro junto al agua, arena/musgo en lo bajo) más una variación suave que rompe la repetición.
 */
export interface Bulto { x: number; z: number; r: number; fuerza: number }

/** Árboles, arbustos y rocas que oscurecen el suelo: posición, radio de la copa (o de la piedra) y cuánto tapan. */
export function bultosDe(container: AssetContainer): Bulto[] {
  const por = new Map<string, Bulto>();
  for (const m of container.meshes) {
    if (!m.isEnabled() || m.getTotalVertices() === 0) continue;
    const nombre = objeto(m), arbol = ES_ARBOL.test(nombre), roca = ES_ROCA.test(nombre);
    if (!arbol && !roca && !ES_ARBUSTO.test(nombre)) continue;
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox, r = Math.max(b.extendSizeWorld.x, b.extendSizeWorld.z), a = por.get(nombre);
    if (!a || r > a.r) por.set(nombre, { x: b.centerWorld.x, z: b.centerWorld.z, r, fuerza: arbol ? 0.5 : roca ? 0.4 : 0.34 });
  }
  return [...por.values()];
}

export function hornearTerreno(ctx: GameContext, mesh: Mesh, aguaY: number | null, bultos: Bulto[] = []): ResumenTerreno | null {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!pos) return null;
  const n = pos.length / 3, lado = Math.round(Math.sqrt(n));
  if (lado * lado !== n || lado < 8) return null;
  const t0 = performance.now();
  const wm = mesh.computeWorldMatrix(true).m;
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const wx = x * wm[0] + y * wm[4] + z * wm[8] + wm[12], wy = x * wm[1] + y * wm[5] + z * wm[9] + wm[13], wz = x * wm[2] + y * wm[6] + z * wm[10] + wm[14];
    X[v] = wx; Y[v] = wy; Z[v] = wz;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx; if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
  }
  const sx = (x1 - x0) / (lado - 1), sz = (z1 - z0) / (lado - 1);
  if (!(sx > 0 && sz > 0)) return null;
  const celda = new Int32Array(n), H = new Float32Array(n).fill(NaN);
  for (let v = 0; v < n; v++) {
    const i = Math.round((X[v] - x0) / sx), j = Math.round((Z[v] - z0) / sz), c = j * lado + i;
    celda[v] = c;
    H[c] = Y[v];
  }
  for (let c = 0; c < n; c++) if (Number.isNaN(H[c])) return null; // la malla no es una rejilla regular: no se toca
  const h = (i: number, j: number): number => H[Math.min(lado - 1, Math.max(0, j)) * lado + Math.min(lado - 1, Math.max(0, i))];

  const sol = parseSun(ctx.world.sun.pos).normalize();
  const horiz = Math.hypot(sol.x, sol.z) || 1;
  const pendSol = sol.y / horiz;                       // metros que sube el rayo de sol por metro horizontal
  const dx = sol.x / horiz, dz = sol.z / horiz;
  const paso = Math.min(sx, sz);
  const pasos = Math.min(60, Math.max(8, Math.round(90 / paso)));
  const pal = SUELO[ctx.worldKey] ?? SUELO.arackar;
  const calido = ctx.worldKey === "atacamatitan" || ctx.worldKey === "arackar";

  // percentiles de altura (para saber qué es "lo bajo" del valle)
  const orden = Float32Array.from(H).sort();
  const p05 = orden[Math.floor(n * 0.05)], p40 = orden[Math.floor(n * 0.4)];

  const radio = Math.max(2, Math.round(6 / paso));
  const tinte = new Float32Array(n * 3);
  let sombraSuma = 0;
  for (let j = 0; j < lado; j++) {
    for (let i = 0; i < lado; i++) {
      const c = j * lado + i, h0 = H[c], px = x0 + i * sx, pz = z0 + j * sz;
      // 1) sombra de relieve: ¿algo del propio terreno tapa el sol?
      let tapado = 0;
      for (let k = 1; k <= pasos; k++) {
        const d = k * paso;
        const ii = Math.round(i + (dx * d) / sx), jj = Math.round(j + (dz * d) / sz);
        if (ii < 0 || jj < 0 || ii >= lado || jj >= lado) break;
        const exceso = H[jj * lado + ii] - (h0 + pendSol * d);
        if (exceso > 0) { tapado = Math.max(tapado, suave(0, 0.9, exceso)); if (tapado >= 1) break; }
      }
      // 2) oclusión: hondonadas más oscuras, lomas abiertas
      let m = 0;
      for (let a = 0; a < 8; a++) m += h(i + Math.round(Math.cos(a * 0.785) * radio), j + Math.round(Math.sin(a * 0.785) * radio));
      const hondo = suave(0, 0.45 * radio * paso, m / 8 - h0);
      // 3) pendiente y agua
      const gx = (h(i + 1, j) - h(i - 1, j)) / (2 * sx), gz = (h(i, j + 1) - h(i, j - 1)) / (2 * sz);
      const pend = Math.atan(Math.hypot(gx, gz)) * 57.2958;
      const roca = suave(20, 38, pend);
      const orilla = aguaY === null ? 0 : 1 - suave(0.0, 1.9, h0 - aguaY);
      const bajo = (1 - suave(p05, p40, h0)) * (1 - roca);
      const macro = ruido(px * 0.035, pz * 0.035) * 0.65 + ruido(px * 0.11 + 9.1, pz * 0.11) * 0.35;   // 0..1, manchas de ~30 m y ~9 m

      let r = 1, g = 1, b = 1;
      const mezcla = (col: RGB, w: number): void => { r += (col[0] - 1) * w; g += (col[1] - 1) * w; b += (col[2] - 1) * w; };
      mezcla(pal.bajo, bajo * 0.5);
      mezcla(pal.alto, (1 - bajo) * (1 - roca) * suave(0.3, 0.8, macro) * 0.55);
      mezcla(pal.roca, roca * 0.85);
      mezcla(pal.barro, orilla * 0.9 + (calido ? 0 : bajo * 0.22));
      // luz y sombra horneadas
      const luz = 1 - 0.24 * tapado - 0.3 * hondo * (1 - 0.5 * tapado) - (orilla > 0 ? 0.1 * orilla : 0);
      const fino = ruido(px * 0.42 + 3.7, pz * 0.42 - 5.2);   // manchas de ~2,5 m: lo que se ve alrededor de los pies
      const vari = 0.86 + macro * 0.17 + fino * 0.11;
      sombraSuma += tapado;
      const o = c * 3;
      tinte[o] = r * luz * vari; tinte[o + 1] = g * luz * vari * (1 + (macro - 0.5) * 0.04); tinte[o + 2] = b * luz * vari * (1 - (macro - 0.5) * 0.05);
    }
  }
  // 4) oclusión ambiental bajo árboles, arbustos y rocas: una mancha suave pegada a la base, corrida hacia el lado de la sombra
  for (const b of bultos) {
    const R = Math.max(b.r * 1.25, paso * 1.5), cx = b.x - dx * b.r * 0.35, cz = b.z - dz * b.r * 0.35;
    for (let j = Math.max(0, Math.ceil((cz - R - z0) / sz)); j <= Math.min(lado - 1, (cz + R - z0) / sz); j++) {
      for (let i = Math.max(0, Math.ceil((cx - R - x0) / sx)); i <= Math.min(lado - 1, (cx + R - x0) / sx); i++) {
        const d = Math.hypot(x0 + i * sx - cx, z0 + j * sz - cz) / R;
        if (d >= 1) continue;
        const k = 1 - b.fuerza * (1 - suave(0.15, 1, d)), o = (j * lado + i) * 3;
        tinte[o] *= k; tinte[o + 1] *= k; tinte[o + 2] *= k * 1.02;
      }
    }
  }
  const col = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const o = celda[v] * 3;
    col[v * 4] = tinte[o]; col[v * 4 + 1] = tinte[o + 1]; col[v * 4 + 2] = tinte[o + 2]; col[v * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, col, false, 4);
  mesh.hasVertexAlpha = false;
  if (mesh.material) mesh.material.markAsDirty(Material.AttributesDirtyFlag);
  return { vertices: n, ms: Math.round(performance.now() - t0), sombraMedia: sombraSuma / n };
}

/* ---------------- Flora y rocas: un tinte propio por instancia ---------------- */

const ES_ARBOL = /^(araucaria|arbol)/i, ES_ARBUSTO = /^(arbusto|helecho)/i, ES_ROCA = /^(roca|guijarro)/i;

/** Nombre del objeto de Blender al que pertenece una malla ("araucaria_adulta_3_primitive1" -> "araucaria_adulta_3"). */
const objeto = (m: AbstractMesh): string => (m.parent instanceof TransformNode && m.parent.name !== "__root__" ? m.parent.name : m.name.replace(/_primitive\d+$/, ""));

export interface ResumenFlora { instancias: number; variadas: number }

/**
 * Da a cada árbol, arbusto y roca su propio tinte (más claro/oscuro, más amarillo o azulado, algunos arbustos secos) y una
 * pequeña variación de proporciones y giro. Se llama antes de congelar las matrices de las mallas.
 */
export function variarFlora(ctx: GameContext, container: AssetContainer): ResumenFlora {
  const calido = ctx.worldKey === "atacamatitan" || ctx.worldKey === "arackar";
  const nodosListos = new Set<TransformNode>();
  const fuentes = new Set<Mesh>();
  let instancias = 0, variadas = 0;
  for (const m of container.meshes) {
    if (!(m instanceof InstancedMesh || m instanceof Mesh)) continue;
    const nombre = objeto(m);
    const tipo = ES_ARBOL.test(nombre) ? "arbol" : ES_ARBUSTO.test(nombre) ? "arbusto" : ES_ROCA.test(nombre) ? "roca" : "";
    if (!tipo) continue;
    instancias++;
    const rnd = semilla(`${ctx.worldKey}:${nombre}`), rndT = semilla(`${ctx.worldKey}:${nombre}:tinte`);

    // proporciones y giro (una vez por objeto, no por cada primitiva)
    const nodo = m.parent instanceof TransformNode && m.parent.name !== "__root__" ? m.parent : null;
    if (nodo && !nodosListos.has(nodo)) {
      nodosListos.add(nodo);
      const ancho = 1 + (rnd() - 0.5) * (tipo === "roca" ? 0.3 : 0.24), alto = 1 + (rnd() - 0.5) * (tipo === "roca" ? 0.34 : 0.36);
      nodo.scaling.set(nodo.scaling.x * ancho, nodo.scaling.y * alto, nodo.scaling.z * ancho);
      const giro = rnd() * 6.2832, inclina = (rnd() - 0.5) * (tipo === "roca" ? 0.2 : tipo === "arbol" ? 0.09 : 0.24);   // ningún árbol crece a plomo
      const q = Quaternion.RotationYawPitchRoll(giro, inclina, inclina * 0.6);
      nodo.rotationQuaternion = (nodo.rotationQuaternion ?? Quaternion.RotationYawPitchRoll(nodo.rotation.y, nodo.rotation.x, nodo.rotation.z)).multiply(q);
    }

    // tinte propio (buffer de color por instancia)
    const fuente: Mesh | null = m instanceof InstancedMesh ? m.sourceMesh : m;
    if (!fuente) continue;
    if (!fuentes.has(fuente)) {
      fuentes.add(fuente);
      fuente.registerInstancedBuffer("instanceColor", 4);
      fuente.instancedBuffers.instanceColor = new Color4(1, 1, 1, 1);
    }
    const luz = 1 + (rndT() - 0.5) * (tipo === "roca" ? 0.3 : 0.24);
    let r = luz, g = luz, b = luz;
    if (tipo !== "roca") { r *= calido ? 1.1 : 1.22; g *= calido ? 0.9 : 0.84; b *= 0.9; }   // el verde de las hojas venía demasiado puro: más oliva
    if (tipo === "roca") {
      const tibio = (rndT() - 0.5) * 0.1;
      r *= 1 + tibio; b *= 1 - tibio;
    } else {
      const verde = (rndT() - 0.5) * 0.14, amarillo = (rndT() - 0.5) * 0.12;
      g *= 1 + verde; r *= 1 + amarillo; b *= 1 - amarillo * 1.4;
      if (tipo === "arbusto" && rndT() < (calido ? 0.2 : 0.1)) {
        // algunos arbustos secos o dorados
        r *= calido ? 1.18 : 1.1; g *= calido ? 0.94 : 1.0; b *= calido ? 0.72 : 0.82;
      }
    }
    if (m instanceof InstancedMesh) {
      // todas las primitivas de un mismo objeto reciben el mismo tinte
      m.instancedBuffers.instanceColor = new Color4(r, g, b, 1);
    } else {
      fuente.instancedBuffers.instanceColor = new Color4(r, g, b, 1);
    }
    variadas++;
  }
  return { instancias, variadas };
}

