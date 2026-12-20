declare const __BUILD__: number;

const API = "https://api.github.com/repos/fdoahch-glitch/huellasvr/releases/tags/ultima";

/** ¿Es la app instalada (Capacitor/APK)? En la web no hace falta actualizar: siempre carga lo último. */
export const esApp = (): boolean => !!(window as unknown as { Capacitor?: unknown }).Capacitor || new URLSearchParams(location.search).get("update") === "1";

/** Revisa la última compilación publicada; si es más nueva descarga el APK, que Android instala encima de la actual. */
export async function actualizarApp(estado: (t: string) => void): Promise<void> {
  try {
    estado("Buscando…");
    const r = await fetch(API, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const rel = await r.json() as { body?: string; assets?: { name: string; browser_download_url: string }[] };
    const remoto = parseInt(/build:(\d+)/.exec(rel.body ?? "")?.[1] ?? "0", 10);
    const apk = rel.assets?.find((a) => a.name.endsWith(".apk"));
    if (!apk) throw new Error("sin APK");
    if (remoto <= (typeof __BUILD__ === "number" ? __BUILD__ : 0)) { estado("Ya tienes la última versión"); return; }
    estado("Descargando versión " + remoto + "… al terminar toca el archivo para instalar");
    window.open(apk.browser_download_url, "_system");
  } catch {
    estado("No se pudo buscar. Revisa tu conexión");
  }
}
