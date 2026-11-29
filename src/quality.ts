/**
 * Calidad automática según el equipo (como en la versión original): baja, media o alta.
 * Se puede forzar con ?q=baja|media|alta o con el botón ⚙ (se recuerda en el navegador).
 */
export type QualityLevel = "baja" | "media" | "alta";
const FACTOR: Record<QualityLevel, number> = { alta: 1, media: 0.6, baja: 0.35 };

function detect(): QualityLevel {
  const param = new URLSearchParams(location.search).get("q");
  if (param === "baja" || param === "media" || param === "alta") return param;
  try { const saved = localStorage.getItem("huellasQ"); if (saved === "baja" || saved === "media" || saved === "alta") return saved; } catch { /* sin almacenamiento */ }
  const cores = navigator.hardwareConcurrency || 8, memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 8;
  if (cores <= 4 || memory <= 3) return "baja";
  // en celulares (y el casco) se parte en media: hay muchos modelos reales en pantalla; ⚙ permite subir a alta
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  return mobile ? "media" : "alta";
}

let level: QualityLevel = detect();
export const quality = {
  get level(): QualityLevel { return level; },
  get factor(): number { return FACTOR[level]; },
  next(): QualityLevel {
    const order: QualityLevel[] = ["baja", "media", "alta"];
    level = order[(order.indexOf(level) + 1) % order.length];
    try { localStorage.setItem("huellasQ", level); } catch { /* sin almacenamiento */ }
    return level;
  }
};
