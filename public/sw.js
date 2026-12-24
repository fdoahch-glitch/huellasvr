/* Huellas VR · caché de modelos e imágenes con huella (hash).
   - Cada archivo se guarda con su huella (?h=…): si el archivo cambia, la huella cambia y se descarga de nuevo.
   - Solo se guarda lo que pide el botón Actualizar (mensaje "descargar"); el resto va siempre por la red.
   - Reemplaza al Service Worker antiguo (v39), que guardaba para siempre y mostraba arte viejo. */
const CACHE = 'huellas-assets-v2';
const KEY = (f) => f.u + '?h=' + f.h;
let mapa = null; // pathname -> clave en caché

const cargarMapa = async () => {
  if (mapa) return mapa;
  mapa = new Map();
  try {
    const r = await (await caches.open(CACHE)).match('manifest.json');
    if (r) for (const f of (await r.json()).files) mapa.set(new URL(f.u, self.registration.scope).pathname, KEY(f));
  } catch (e) { /* sin manifiesto */ }
  return mapa;
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k); // cachés de versiones antiguas
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;
  e.respondWith((async () => {
    const m = await cargarMapa(), k = m.get(u.pathname);
    if (k) { const hit = await (await caches.open(CACHE)).match(k); if (hit) return hit; }
    return fetch(req);
  })());
});

const avisar = async (msg) => { for (const c of await self.clients.matchAll()) c.postMessage(msg); };

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type !== 'descargar' || !d.manifest) return;
  e.waitUntil((async () => {
    const man = d.manifest, c = await caches.open(CACHE);
    const total = man.files.reduce((a, f) => a + f.s, 0);
    let hecho = 0, fallos = 0, nuevos = 0, bajados = 0;
    for (const f of man.files) {
      const k = KEY(f);
      if (await c.match(k)) { hecho += f.s; continue; }
      try {
        const res = await fetch(new URL(f.u, self.registration.scope).href, { cache: 'reload' });
        if (!res.ok || res.status !== 200) throw new Error(String(res.status));
        await c.put(k, res);
      } catch (err) { fallos++; }
      hecho += f.s;
      nuevos++; bajados += f.s;
      await avisar({ type: 'progreso', hecho, total });
    }
    const vigentes = new Set(man.files.map(KEY));
    for (const r of await c.keys()) { const n = new URL(r.url); if (n.pathname.endsWith('manifest.json')) continue; if (![...vigentes].some((v) => r.url.endsWith(v))) await c.delete(r); }
    if (!fallos) await c.put('manifest.json', new Response(JSON.stringify(man)));
    mapa = null;
    await avisar({ type: 'listo', build: man.build, fallos, nuevos, bajados, total: man.files.length });
  })());
});
