import { allDinos } from "../config";

/* ================= Ficha (infografía) ================= */
export const INFO: Record<string, { sci: string; size: string; m: number; diet: string; place: string; era: string }> = {
  atacamatitan: { sci: "Atacamatitan chilensis", size: "8 – 10 m", m: 9, diet: "Plantas (herbívoro)", place: "Cerca de Calama", era: "Cretácico superior" },
  arackar: { sci: "Arackar licanantay", size: "6 – 8 m", m: 7, diet: "Plantas (herbívoro)", place: "Norte de Copiapó", era: "Cretácico superior" },
  chilesaurus: { sci: "Chilesaurus diegosuarezi", size: "3 m", m: 3, diet: "Plantas (herbívoro)", place: "Lago General Carrera, Aysén", era: "Jurásico superior" },
  gonkoken: { sci: "Gonkoken nanoi", size: "3,5 – 4 m", m: 3.8, diet: "Plantas (pico de pato)", place: "Río de las Chinas", era: "Cretácico superior" },
  stegouros: { sci: "Stegouros elengassen", size: "1,8 – 2 m", m: 1.9, diet: "Plantas (cola con macana)", place: "Río de las Chinas", era: "Cretácico superior" }
};

export function drawCard(g: CanvasRenderingContext2D, W: number, H: number, id: string): void {
  const D = allDinos.find((x) => x.id === id);
  const I = INFO[id] ?? { sci: "", size: "", m: 3, diet: "", place: "", era: "" };
  const name = D?.name ?? id;
  const rr2 = (x: number, y: number, w: number, h: number, r: number): void => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  };
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, "#1f6b48"); gr.addColorStop(1, "#0f3b2b");
  rr2(6, 6, W - 12, H - 12, 56); g.fillStyle = gr; g.fill(); g.lineWidth = 10; g.strokeStyle = "#ffd45a"; g.stroke();
  g.textAlign = "center"; g.textBaseline = "alphabetic"; g.lineJoin = "round";
  g.font = '900 120px "Trebuchet MS", Verdana, sans-serif'; g.lineWidth = 16; g.strokeStyle = "#08241a"; g.strokeText(name, W / 2, 135); g.fillStyle = "#ffd45a"; g.fillText(name, W / 2, 135);
  g.font = "italic 52px Georgia, serif"; g.fillStyle = "#d9f2e2"; g.fillText(I.sci, W / 2, 205);
  // comparación de tamaño con un niño
  const x0 = 70, maxPx = W - 330, scale = maxPx / 11, bw = Math.max(80, I.m * scale), by = 320;
  rr2(40, 230, W - 80, 170, 28); g.fillStyle = "rgba(255,255,255,.12)"; g.fill();
  g.fillStyle = "#ffd45a"; g.beginPath(); g.arc(x0 + 40, by - 62, 17, 0, 7); g.fill(); g.fillRect(x0 + 28, by - 44, 24, 50);
  rr2(x0 + 95, by - 28, bw, 56, 28); g.fillStyle = "#7fd69a"; g.fill();
  g.font = '800 46px "Trebuchet MS", sans-serif'; g.fillStyle = "#08241a"; g.textAlign = "center"; g.fillText(I.size, x0 + 95 + bw / 2, by + 15);
  g.font = '700 36px "Trebuchet MS", sans-serif'; g.fillStyle = "#d9f2e2"; g.fillText("Tú", x0 + 40, by + 52); g.textAlign = "right"; g.fillText("Largo del dinosaurio", W - 70, by + 52);
  const rows: [string, string, string][] = [["🍃", "Come", I.diet], ["📍", "Vive", I.place], ["⏳", "Época", I.era]];
  rows.forEach((r, i) => {
    const y = 425 + i * 125;
    rr2(40, y, W - 80, 112, 28); g.fillStyle = "rgba(0,0,0,.3)"; g.fill();
    g.textAlign = "left"; g.font = '72px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff"; g.fillText(r[0], 62, y + 82);
    g.font = '800 36px "Trebuchet MS", sans-serif'; g.fillStyle = "#ffd45a"; g.fillText(r[1], 165, y + 42);
    g.font = '800 48px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff";
    let t = r[2] || "";
    const mw = W - 230;
    while (g.measureText(t).width > mw && t.length > 4) t = t.slice(0, -2);
    g.fillText(t === r[2] ? t : t + "…", 165, y + 92);
  });
}
