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

/** Botón Actualizar: compara la versión instalada con la publicada y, si hay una nueva, la carga dentro del juego. */
export async function actualizarApp(estado: (t: string) => void): Promise<void> {
  try {
    estado("Buscando…");
    const r = await fetch(REMOTO + "version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const remoto = (await r.json() as { build?: number }).build ?? 0;
    const actual = typeof __BUILD__ === "number" ? __BUILD__ : 0;
    if (remoto <= actual && enRemoto()) { estado("Ya tienes la última versión"); return; }
    estado("Actualizando…");
    if (enRemoto()) {
      try { for (const k of await caches.keys()) await caches.delete(k); } catch { /* sin caché */ }
      location.href = REMOTO + "?app=1&v=" + remoto;
      return;
    }
    try { localStorage.setItem("huellasRemoto", "1"); } catch { /* sin almacenamiento */ }
    location.href = REMOTO + "?app=1&v=" + remoto;
  } catch {
    estado("No se pudo buscar. Revisa tu conexión");
  }
}
