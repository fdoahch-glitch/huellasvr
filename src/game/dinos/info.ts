import { allDinos } from "../config";

/* ================= Ficha (infografía) ================= */
export const INFO: Record<string, { sci: string; size: string; m: number; diet: string; place: string; era: string }> = {
  atacamatitan: { sci: "Atacamatitan chilensis", size: "8 – 10 m", m: 9, diet: "Plantas (herbívoro)", place: "Cerca de Calama", era: "Cretácico superior" },
  arackar: { sci: "Arackar licanantay", size: "6 – 8 m", m: 7, diet: "Plantas (herbívoro)", place: "Norte de Copiapó", era: "Cretácico superior" },
  chilesaurus: { sci: "Chilesaurus diegosuarezi", size: "3 m", m: 3, diet: "Plantas (herbívoro)", place: "Lago General Carrera, Aysén", era: "Jurásico superior" },
  gonkoken: { sci: "Gonkoken nanoi", size: "3,5 – 4 m", m: 3.8, diet: "Plantas (pico de pato)", place: "Río de las Chinas", era: "Cretácico superior" },
  stegouros: { sci: "Stegouros elengassen", size: "1,8 – 2 m", m: 1.9, diet: "Plantas (cola con macana)", place: "Río de las Chinas", era: "Cretácico superior" }
};

/** Proporción alto/ancho de la ficha compacta. */
export const CARD_ASPECT = 0.62;

/** Ficha compacta: nombre, tamaño frente a un niño y tres datos. Pensada para verse pequeña y legible. */
export function drawCard(g: CanvasRenderingContext2D, W: number, H: number, id: string): void {
  const D = allDinos.find((x) => x.id === id);
  const I = INFO[id] ?? { sci: "", size: "", m: 3, diet: "", place: "", era: "" };
  const name = D?.name ?? id;
  const rr2 = (x: number, y: number, w: number, h: number, r: number): void => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  };
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, "#1f6b48"); gr.addColorStop(1, "#0f3b2b");
  rr2(6, 6, W - 12, H - 12, 48); g.fillStyle = gr; g.fill(); g.lineWidth = 10; g.strokeStyle = "#ffd45a"; g.stroke();
  g.textAlign = "center"; g.textBaseline = "alphabetic"; g.lineJoin = "round";
  // nombre: se achica si es largo
  let ns = 112;
  g.font = `900 ${ns}px "Trebuchet MS", Verdana, sans-serif`;
  while (g.measureText(name).width > W - 100 && ns > 60) { ns -= 6; g.font = `900 ${ns}px "Trebuchet MS", Verdana, sans-serif`; }
  g.lineWidth = 14; g.strokeStyle = "#08241a"; g.strokeText(name, W / 2, 112); g.fillStyle = "#ffd45a"; g.fillText(name, W / 2, 112);
  g.font = "italic 46px Georgia, serif"; g.fillStyle = "#d9f2e2"; g.fillText(I.sci, W / 2, 168);
  // comparación de tamaño con un niño
  const x0 = 64, maxPx = W - 300, scale = maxPx / 11, bw = Math.max(80, I.m * scale), by = 262;
  rr2(34, 186, W - 68, 126, 26); g.fillStyle = "rgba(255,255,255,.12)"; g.fill();
  g.fillStyle = "#ffd45a"; g.beginPath(); g.arc(x0 + 30, by - 44, 15, 0, 7); g.fill(); g.fillRect(x0 + 19, by - 28, 22, 38);
  rr2(x0 + 80, by - 30, bw, 56, 28); g.fillStyle = "#7fd69a"; g.fill();
  g.font = '800 46px "Trebuchet MS", sans-serif'; g.fillStyle = "#08241a"; g.fillText(I.size, x0 + 80 + bw / 2, by + 14);
  g.font = '700 30px "Trebuchet MS", sans-serif'; g.fillStyle = "#d9f2e2"; g.fillText("Tú", x0 + 30, by + 40);
  const rows: [string, string, string][] = [["🍃", "Come", I.diet], ["📍", "Vive", I.place], ["⏳", "Época", I.era]];
  rows.forEach((r, i) => {
    const y = 326 + i * 102;
    rr2(34, y, W - 68, 92, 26); g.fillStyle = "rgba(0,0,0,.3)"; g.fill();
    g.textAlign = "left"; g.font = '60px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff"; g.fillText(r[0], 54, y + 66);
    g.font = '800 38px "Trebuchet MS", sans-serif'; g.fillStyle = "#ffd45a"; g.fillText(r[1], 140, y + 60);
    let fs = 46;
    g.font = `800 ${fs}px "Trebuchet MS", sans-serif`; g.fillStyle = "#fff";
    const mw = W - 325;
    while (g.measureText(r[2] || "").width > mw && fs > 28) { fs -= 2; g.font = `800 ${fs}px "Trebuchet MS", sans-serif`; }
    g.fillText(r[2] || "", 285, y + 60);
  });
}
