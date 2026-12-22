/* Huellas VR · service worker retirado.
   Versiones antiguas del juego registraron aquí un Service Worker que guardaba modelos e imágenes
   "para siempre" (primero la caché), por eso el juego podía mostrar arte viejo aunque ya hubiera una versión nueva.
   Este archivo reemplaza al antiguo: al activarse borra todas las cachés, se desinstala y recarga las pestañas abiertas. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) { try { c.navigate(c.url); } catch (err) { /* sin acceso */ } }
  })());
});
