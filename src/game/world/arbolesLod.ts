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
 *  - de 30 m en adelante: ~50 % de los triángulos (antes 55 m: en Stegouros ~66 araucarias quedaban todas a detalle completo, 300 mil triángulos)
 *  - de 70 m en adelante: ~22 % de los triángulos (antes 120 m)
 *
 * El simplificador (meshoptimizer, MIT) respeta las costuras de UV y las normales, y el error máximo tolerado es ~1,5 % del tamaño de
 * la malla (≈ 20 cm en un árbol de 15 m), invisible a esas distancias.
 */
const NIVELES: { distancia: number; fraccion: number; error: number }[] = [
  { distancia: 30, fraccion: 0.5, error: 0.012 },
  { distancia: 70, fraccion: 0.22, error: 0.03 }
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
