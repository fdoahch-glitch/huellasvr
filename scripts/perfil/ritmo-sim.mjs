// Simulación del ritmo en una pantalla de 90 Hz (vsync cada 11,11 ms) con doble búfer: un cuadro se muestra en el primer
// vsync posterior a terminar de dibujarse, y el siguiente solo empieza cuando el anterior ya se mostró.
// Compara dibujar en cada vsync (cad 1) contra 1 de cada 2 (cad 2, 45 fps), con distintos costos de cuadro.
// Es un MODELO, no una medición del celular: sirve para ver por qué un costo cercano a 11 ms se siente a tirones.
const V = 1000 / 90;
let sem = 12345; const rnd = () => ((sem = (sem * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
function sim(costoMs, sigma, cad, n = 5400) {
  let t = 0, ultimaMuestra = 0; const iv = [];
  for (let i = 0; i < n; i++) {
    const inicio = Math.ceil(t / V - 1e-9) * V;   // empieza en un vsync
    const fin = inicio + Math.max(2, costoMs + sigma * gauss());
    let mostrado = Math.ceil(fin / V - 1e-9) * V;
    if (cad === 2) mostrado = Math.ceil(fin / (2 * V) - 1e-9) * 2 * V;   // dibuja uno sí y uno no: se muestra en el vsync par
    if (ultimaMuestra) iv.push(mostrado - ultimaMuestra);
    ultimaMuestra = mostrado; t = cad === 2 ? Math.max(mostrado, inicio + 2 * V - 1e-6) : mostrado;
  }
  iv.sort((a, b) => a - b);
  const prom = iv.reduce((s, v) => s + v, 0) / iv.length;
  const dist = {}; iv.forEach((v) => { const k = v.toFixed(1); dist[k] = (dist[k] || 0) + 1; });
  const moda = Math.max(...Object.values(dist)), irregular = 1 - moda / iv.length;   // cuadros cuyo intervalo no es el más común
  return { fps: +(1000 / prom).toFixed(1), intervalosMezclados: +(irregular * 100).toFixed(0) + " %", intervalosMs: Object.entries(dist).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => `${k} ms ×${((c / iv.length) * 100).toFixed(0)}%`).join(", ") };
}
console.log("costo medio por cuadro (ms), desviación 1,5 ms");
for (const c of [9, 11, 13, 15, 17]) {
  console.log(`\ncosto ${c} ms`);
  console.log("  cada vsync (90 Hz):", JSON.stringify(sim(c, 1.5, 1)));
  console.log("  1 de cada 2 (45 fps):", JSON.stringify(sim(c, 1.5, 2)));
}
