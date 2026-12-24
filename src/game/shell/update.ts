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

/** Número de compilación de este código (el que se ve en «?debug=1» y en el estado de Actualizar). */
export const compilacionInstalada = (): number => (typeof __BUILD__ === "number" ? __BUILD__ : 0);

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
interface Resultado { ok: boolean; nuevos: number; bajados: number; total: number }

async function descargar(manifest: { build: number; files: { s: number }[] }, estado: (t: string) => void): Promise<Resultado> {
  const falla: Resultado = { ok: false, nuevos: 0, bajados: 0, total: manifest.files.length };
  if (!("serviceWorker" in navigator)) return falla; // sin Service Worker no hay dónde guardar: no se finge que se descargó
  const reg = await navigator.serviceWorker.register(REMOTO + "sw.js");
  await navigator.serviceWorker.ready;
  const sw = reg.active ?? reg.waiting ?? reg.installing;
  if (!sw) return falla;
  return new Promise<Resultado>((fin) => {
    let espera = window.setTimeout(() => fin(falla), 90000); // si no responde, no queda colgado en «Buscando»
    navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
      const d = e.data as { type?: string; hecho?: number; total?: number; fallos?: number; nuevos?: number; bajados?: number };
      if (d.type === "progreso" && d.total) {
        window.clearTimeout(espera); espera = window.setTimeout(() => fin(falla), 90000);
        estado("Descargando " + MB(d.hecho ?? 0) + " de " + MB(d.total) + " MB (" + Math.round(((d.hecho ?? 0) / d.total) * 100) + "%)");
      }
      if (d.type === "listo") { window.clearTimeout(espera); fin({ ok: !d.fallos, nuevos: d.nuevos ?? 0, bajados: d.bajados ?? 0, total: manifest.files.length }); }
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
      // App instalada (APK): pasa a la versión web y allí descarga (el APK en sí solo cambia instalando uno nuevo)
      estado("Compilación instalada " + actual + ", publicada " + remoto + ". Descargando…");
      try { localStorage.setItem("huellasRemoto", "1"); } catch { /* sin almacenamiento */ }
      location.href = REMOTO + "?app=1&autoupdate=1&v=" + remoto;
      return;
    }
    let res: Resultado | null = null;
    const m = await fetch(REMOTO + "assets.json?t=" + Date.now(), { cache: "no-store" });
    if (m.ok) {
      const r2 = await descargar(await m.json() as { build: number; files: { s: number }[] }, estado);
      if (!r2.ok) { estado("Descarga incompleta. Vuelve a tocar Actualizar"); return; }
      res = r2;
    }
    if (remoto > actual) {
      estado("Instalando compilación " + remoto + " (tenías la " + actual + ")…");
      location.href = REMOTO + "?app=1&v=" + remoto + "&t=" + Date.now();
      return;
    }
    const det = res
      ? res.nuevos > 0 ? " Se descargaron " + res.nuevos + " archivos nuevos (" + MB(res.bajados) + " MB)." : " Los " + res.total + " archivos del juego ya estaban guardados y al día."
      : "";
    estado("Ya tienes la última versión: compilación " + actual + " (publicada: " + remoto + ")." + det);
  } catch {
    estado("No se pudo actualizar. Revisa tu conexión");
  }
}
