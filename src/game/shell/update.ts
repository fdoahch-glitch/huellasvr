declare const __BUILD__: number;

/** Dirección de la versión web publicada (GitHub Pages). La app se actualiza cargando el juego desde aquí. */
export const REMOTO = "https://fdoahch-glitch.github.io/huellasvr/";

const qs = new URLSearchParams(location.search);
if (qs.get("app") === "1") { try { localStorage.setItem("huellasApp", "1"); } catch { /* sin almacenamiento */ } }

/** ¿Es la app instalada (APK) o su versión actualizada? En la web normal no hace falta: siempre carga lo último. */
export const esApp = (): boolean => {
  try { if (localStorage.getItem("huellasApp") === "1") return true; } catch { /* sin almacenamiento */ }
  return !!(window as unknown as { Capacitor?: unknown }).Capacitor || qs.get("update") === "1";
};

const enRemoto = (): boolean => location.origin === new URL(REMOTO).origin;

/** Al abrir la app: si ya se actualizó antes y hay internet, abre directo la versión web (más nueva). */
export function irARemotoSiCorresponde(): boolean {
  try {
    if (!enRemoto() && localStorage.getItem("huellasRemoto") === "1" && navigator.onLine && (window as unknown as { Capacitor?: unknown }).Capacitor) {
      location.replace(REMOTO + "?app=1" + (location.search ? "&" + location.search.slice(1) : ""));
      return true;
    }
  } catch { /* sin almacenamiento */ }
  return false;
}

const MB = (b: number): string => (b / 1048576).toFixed(0);

/** Descarga modelos e imágenes de la versión publicada, con progreso, mediante el Service Worker. */
async function descargar(manifest: { build: number; files: { s: number }[] }, estado: (t: string) => void): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return true;
  const reg = await navigator.serviceWorker.register(REMOTO + "sw.js");
  await navigator.serviceWorker.ready;
  const sw = reg.active ?? reg.waiting ?? reg.installing;
  if (!sw) return false;
  return new Promise<boolean>((ok) => {
    navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
      const d = e.data as { type?: string; hecho?: number; total?: number; fallos?: number };
      if (d.type === "progreso" && d.total) estado("Descargando " + MB(d.hecho ?? 0) + " de " + MB(d.total) + " MB (" + Math.round(((d.hecho ?? 0) / d.total) * 100) + "%)");
      if (d.type === "listo") ok(!d.fallos);
    });
    sw.postMessage({ type: "descargar", manifest });
  });
}

/** Botón Actualizar: compara la versión, descarga lo nuevo con progreso y recarga el juego. */
export async function actualizarApp(estado: (t: string) => void): Promise<void> {
  try {
    estado("Buscando…");
    const r = await fetch(REMOTO + "version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const remoto = (await r.json() as { build?: number }).build ?? 0;
    const actual = typeof __BUILD__ === "number" ? __BUILD__ : 0;
    if (!enRemoto()) {
      // App instalada (APK): pasa a la versión web y allí descarga
      try { localStorage.setItem("huellasRemoto", "1"); } catch { /* sin almacenamiento */ }
      location.href = REMOTO + "?app=1&autoupdate=1&v=" + remoto;
      return;
    }
    const m = await fetch(REMOTO + "assets.json?t=" + Date.now(), { cache: "no-store" });
    if (m.ok) {
      const completo = await descargar(await m.json() as { build: number; files: { s: number }[] }, estado);
      if (!completo) { estado("Descarga incompleta. Vuelve a tocar Actualizar"); return; }
    }
    if (remoto > actual) {
      estado("Instalando compilación " + remoto + "…");
      location.href = REMOTO + "?app=1&v=" + remoto + "&t=" + Date.now();
      return;
    }
    estado("Listo: ya tienes la última versión (compilación " + actual + ")");
  } catch {
    estado("No se pudo actualizar. Revisa tu conexión");
  }
}
