// e-Control (contrôle technique) — mise en cache pour s'ouvrir même sans réseau.
// Changer VERSION (partout où figure le numéro : ici, index.html et VERSION_OUTIL dans app.js) à chaque mise à jour de la page pour que les appareils la récupèrent.
const VERSION = 'e-control-v8';
const FILES = ['./', './index.html', './style.css?v=8', './moteur.js?v=8', './base-demo.js?v=8', './base-firebase.js?v=8', './app.js?v=8', './fonts/barlow-latin-400-normal.woff2', './fonts/barlow-latin-600-normal.woff2', './fonts/barlow-latin-700-normal.woff2', './fonts/barlow-condensed-latin-700-normal.woff2', './fonts/ibm-plex-mono-latin-500-normal.woff2', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (dernière version), cache si pas de réseau.
// Seuls les fichiers de la page et le SDK Firebase (www.gstatic.com) sont mis en cache.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const mine = url.origin === self.location.origin, sdk = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (!mine && !sdk) return;
  e.respondWith(
    // no-cache : le navigateur vérifie toujours s'il existe une version plus récente, au lieu de garder la sienne 10 minutes
    (mine ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)).catch(() => {}); }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || (mine ? caches.match('./index.html') : Response.error())))
  );
});
