import { BoundingInfo, SubMesh, Vector3, type Mesh } from "@babylonjs/core";

/**
 * Parte una malla anular (las montañas que rodean el mundo, que el jugador no puede escalar) en sectores angulares
 * alrededor del origen, cada uno como sub-malla con su propia caja. Babylon descarta las sub-mallas fuera del cuadro
 * de la cámara, así que en vez de procesar las ~65 000 triángulos de todo el anillo solo pasan los del sector que se mira
 * (~1/3). La forma, los colores y el material no cambian: solo se reordenan los índices.
 * Devuelve cuántas sub-mallas quedaron (0 si la malla no se pudo partir).
 */
export function partirEnSectores(mesh: Mesh, sectores = 12): number {
  const pos = mesh.getVerticesData("position"), idx = mesh.getIndices();
  if (!pos || !idx || idx.length < sectores * 3) return 0;
  mesh.computeWorldMatrix(true);
  const w = mesh.getWorldMatrix().m;
  const wx = (i: number): number => w[0] * pos[i * 3] + w[4] * pos[i * 3 + 1] + w[8] * pos[i * 3 + 2] + w[12];
  const wz = (i: number): number => w[2] * pos[i * 3] + w[6] * pos[i * 3 + 1] + w[10] * pos[i * 3 + 2] + w[14];
  const nTri = idx.length / 3, cubeta = new Uint8Array(nTri), cuenta = new Uint32Array(sectores);
  for (let t = 0; t < nTri; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    const ang = Math.atan2((wz(a) + wz(b) + wz(c)) / 3, (wx(a) + wx(b) + wx(c)) / 3);
    const s = Math.min(sectores - 1, Math.floor(((ang + Math.PI) / (2 * Math.PI)) * sectores));
    cubeta[t] = s; cuenta[s]++;
  }
  const inicio = new Uint32Array(sectores + 1);
  for (let s = 0; s < sectores; s++) inicio[s + 1] = inicio[s] + cuenta[s] * 3;
  const relleno = inicio.slice(0, sectores);
  const nuevo = new Uint32Array(idx.length);
  const min = Array.from({ length: sectores }, () => new Vector3(1e9, 1e9, 1e9)), max = Array.from({ length: sectores }, () => new Vector3(-1e9, -1e9, -1e9));
  for (let t = 0; t < nTri; t++) {
    const s = cubeta[t];
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      nuevo[relleno[s]++] = v;
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      min[s].x = Math.min(min[s].x, x); min[s].y = Math.min(min[s].y, y); min[s].z = Math.min(min[s].z, z);
      max[s].x = Math.max(max[s].x, x); max[s].y = Math.max(max[s].y, y); max[s].z = Math.max(max[s].z, z);
    }
  }
  const total = mesh.getTotalVertices();
  mesh.setIndices(nuevo, total);
  mesh.subMeshes = [];
  let n = 0;
  for (let s = 0; s < sectores; s++) {
    if (!cuenta[s]) continue;
    const sub = SubMesh.AddToMesh(0, 0, total, inicio[s], cuenta[s] * 3, mesh);
    sub.setBoundingInfo(new BoundingInfo(min[s], max[s]));
    sub.updateBoundingInfo(mesh.getWorldMatrix());
    n++;
  }
  return n;
}
