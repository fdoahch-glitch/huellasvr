import { Mesh, VertexBuffer, type AbstractMesh } from "@babylonjs/core";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";

/**
 * Niveles de detalle de los árboles en celular.
 *
 * Cada árbol del GLB "media" trae ~3 400 triángulos de hojas y ~1 900 de corteza, y se ven a decenas de metros, donde un
 * triángulo mide menos de un píxel. En Mali (GPU por teselas) esos triángulos se pagan enteros al repartirlos en teselas, así que se
 * generan al cargar dos versiones simplificadas de cada malla de vegetación (solo las ~32 mallas fuente: las copias del bosque son
 * instancias y heredan estos niveles) y el motor cambia de una a otra según la distancia a cada instancia.
 *
 *  - de 42 m en adelante: ~60 % de los triángulos (PR 46 lo bajó a 30 m / 50 % y los árboles medianos se veían facetados y pixelados)
 *  - de 90 m en adelante: ~30 % de los triángulos (PR 46: 70 m / 22 %)
 *
 * El simplificador (meshoptimizer, MIT) respeta las costuras de UV y las normales, y el error máximo tolerado es ~1,5 % del tamaño de
 * la malla (≈ 20 cm en un árbol de 15 m), invisible a esas distancias.
 */
const NIVELES: { distancia: number; fraccion: number; error: number }[] = [
  { distancia: 42, fraccion: 0.6, error: 0.008 },
  { distancia: 90, fraccion: 0.3, error: 0.02 }
];

/** Mallas de vegetación con suficientes triángulos para que valga la pena simplificarlas. */
const MIN_TRIS = 250;
const VEGETACION = /^(hojas|corteza)$/;

let listo: Promise<void> | null = null;
const preparar = (): Promise<void> => (listo ??= MeshoptSimplifier.ready);

/** Crea los niveles de detalle de una malla fuente; devuelve cuántos triángulos ahorra en total por instancia (para el registro). */
function simplificar(m: Mesh): { antes: number; despues: number[] } | null {
  const pos = m.getVerticesData(VertexBuffer.PositionKind);
  const idxOrig = m.getIndices();
  if (!pos || !idxOrig || idxOrig.length < MIN_TRIS * 3) return null;
  const idx = idxOrig instanceof Uint32Array ? idxOrig : Uint32Array.from(idxOrig);
  const nVert = pos.length / 3;
  const posF = pos instanceof Float32Array ? pos : Float32Array.from(pos);

  // Atributos que deben conservarse al juntar vértices: UV (costuras de la corteza) y normal (hojas y troncos redondeados).
  const nor = m.getVerticesData(VertexBuffer.NormalKind), uv = m.getVerticesData(VertexBuffer.UVKind);
  const stride = (nor ? 3 : 0) + (uv ? 2 : 0);
  let atr: Float32Array | null = null;
  const pesos: number[] = [];
  if (stride > 0) {
    atr = new Float32Array(nVert * stride);
    for (let v = 0; v < nVert; v++) {
      let o = v * stride;
      if (nor) { atr[o++] = nor[v * 3]; atr[o++] = nor[v * 3 + 1]; atr[o++] = nor[v * 3 + 2]; }
      if (uv) { atr[o++] = uv[v * 2]; atr[o++] = uv[v * 2 + 1]; }
    }
    if (nor) pesos.push(0.5, 0.5, 0.5);
    if (uv) pesos.push(1, 1);
  }

  const despues: number[] = [];
  for (const nivel of NIVELES) {
    const objetivo = Math.max(36, Math.floor((idx.length * nivel.fraccion) / 3) * 3);
    const [nuevo] = atr
      ? MeshoptSimplifier.simplifyWithAttributes(idx, posF, 3, atr, stride, pesos, null, objetivo, nivel.error)
      : MeshoptSimplifier.simplify(idx, posF, 3, objetivo, nivel.error);
    if (nuevo.length < 18 || nuevo.length >= idx.length * 0.9) continue;   // no simplificó nada útil
    // La malla de nivel comparte transformación, material y vértices con la fuente; solo cambian los índices.
    const lod = m.clone(`${m.name}_lod${despues.length + 1}`, m.parent, true, false);
    if (!lod) continue;
    lod.makeGeometryUnique();
    lod.setIndices(nuevo);
    lod.isVisible = false;   // solo se dibuja cuando una instancia (o la fuente) la elige por distancia
    lod.isPickable = false;
    lod.receiveShadows = m.receiveShadows;
    m.addLODLevel(nivel.distancia, lod);
    despues.push(nuevo.length / 3);
  }
  return despues.length ? { antes: idx.length / 3, despues } : null;
}

/** Aplica niveles de detalle a las mallas de vegetación del mundo (solo celular: ver blenderWorld.ts). Devuelve un resumen. */
export async function crearLodArboles(mallas: readonly AbstractMesh[]): Promise<{ mallas: number; trisAntes: number; trisNivel1: number; trisNivel2: number }> {
  await preparar();
  const r = { mallas: 0, trisAntes: 0, trisNivel1: 0, trisNivel2: 0 };
  for (const m of mallas) {
    if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    if (!VEGETACION.test(m.material?.name ?? "")) continue;
    const s = simplificar(m);
    if (!s) continue;
    r.mallas++;
    r.trisAntes += s.antes;
    r.trisNivel1 += s.despues[0] ?? s.antes;
    r.trisNivel2 += s.despues[1] ?? s.despues[0] ?? s.antes;
  }
  return r;
}

/**
 * Montañas del horizonte (a 140-320 m): el GLB las trae con 65 520 triángulos de menos de un píxel. Se quitan los que no cambian la silueta
 * (error máximo 0,15 % del tamaño: ~1 m a 300 m). Lo que se ahorra paga las plantas que ahora crecen junto al jugador.
 */
export async function aligerarMontanas(mallas: readonly AbstractMesh[]): Promise<number[]> {
  await preparar();
  const r: number[] = [];
  for (const m of mallas) {
    if (!(m instanceof Mesh) || m.material?.name !== "montanas") continue;
    const pos = m.getVerticesData(VertexBuffer.PositionKind), nor = m.getVerticesData(VertexBuffer.NormalKind), idx = m.getIndices();
    if (!pos || !nor || !idx || idx.length < 30000) continue;
    const i32 = idx instanceof Uint32Array ? idx : Uint32Array.from(idx);
    const [nuevo] = MeshoptSimplifier.simplifyWithAttributes(i32, pos instanceof Float32Array ? pos : Float32Array.from(pos), 3, nor instanceof Float32Array ? nor : Float32Array.from(nor), 3, [0.35, 0.35, 0.35], null, Math.floor((i32.length * 0.33) / 3) * 3, 0.004, ["LockBorder"]);
    if (nuevo.length < 3000) continue;
    m.setIndices(nuevo, m.getTotalVertices());
    r.push(i32.length / 3, nuevo.length / 3);
  }
  return r;
}
