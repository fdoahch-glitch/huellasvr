/* Huellas VR · v39 · caché persistente (Service Worker)
   - "huellas-static": modelos, imágenes y librería Babylon. Se conserva entre versiones.
     Si cambias un archivo, cambia su ?v= en index.html y se descargará el nuevo.
   - "huellas-app-N": index.html, css y js. Se renueva en cada versión (sube APP_VER). */
const APP_VER = 39, APP = 'huellas-app-' + APP_VER, STATIC = 'huellas-static';
const SHELL = ['./', 'index.html', 'css/game.css', 'js/main.js', 'img/logo.png', 'img/home.jpg'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(APP);
    await Promise.all(SHELL.map(u => c.add(u).catch(() => { })));   // si un archivo falla, no se cancela la instalación
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('huellas-app-') && k !== APP) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isStatic = u => /\.(glb|jpg|jpeg|png|webp|woff2?|mp3|ogg)$/i.test(u.pathname) || /aframe\.min\.js$/.test(u.pathname);
const put = async (name, req, res) => { try { if (res && res.ok && res.status === 200) await (await caches.open(name)).put(req, res.clone()); } catch (e) { } };   // si no hay espacio, se ignora

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url); if (u.origin !== location.origin || req.headers.has('range')) return;
  if (u.pathname.endsWith('/sw.js')) return;

  // Modelos, imágenes y librería: primero la caché (instantáneo); si no está, red y se guarda.
  if (isStatic(u)) {
    e.respondWith((async () => {
      const hit = await caches.match(req, { cacheName: STATIC }); if (hit) return hit;
      const res = await fetch(req); e.waitUntil(put(STATIC, req, res)); return res;
    })()); return;
  }
  // JS y CSS con ?v=NN: la versión va en la dirección, así que la caché es segura.
  if (/\.(js|css)$/.test(u.pathname) && u.searchParams.has('v')) {
    e.respondWith((async () => {
      const hit = await caches.match(req, { cacheName: APP }); if (hit) return hit;
      const res = await fetch(req); e.waitUntil(put(APP, req, res)); return res;
    })()); return;
  }
  // Página (index.html): primero la red (para ver actualizaciones); si tarda más de 2,5 s o no hay internet, la copia guardada.
  e.respondWith((async () => {
    const cache = await caches.open(APP), key = req.mode === 'navigate' ? req : req;
    const net = fetch(req).then(res => { e.waitUntil(put(APP, req, res)); return res; });
    try { return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(), 2500))]); }
    catch (err) { const hit = (await cache.match(req, { ignoreSearch: false })) || (await cache.match(req, { ignoreSearch: true })) || (await cache.match('index.html')); return hit || net; }
  })());
});

// La página puede pedir descargar en segundo plano lo que se usará después (modelos de los otros mundos)
self.addEventListener('message', e => {
  const d = e.data || {}; if (d.type !== 'prefetch' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    const c = await caches.open(STATIC);
    for (const u of d.urls) { try { if (await c.match(u)) continue; const res = await fetch(u); await put(STATIC, new Request(u), res); } catch (err) { } }
  })());
});
