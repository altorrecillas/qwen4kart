// Service Worker: precache del shell + cache-first con actualización en segundo plano
const VERSION = 'karts-gp-v1.8.0';
const PRECACHE = [
  './',
  './index.html',
  './css/style.css',
  './css/tactil.css',
  './js/main.js',
  './js/track.js',
  './js/sky.js',
  './js/kart.js',
  './js/ai.js',
  './js/input.js',
  './js/audio.js',
  './js/ui.js',
  './js/quality.js',
  './js/fx.js',
  './js/gauge.js',
  './js/records.js',
  './js/modos.js',
  './js/ghost.js',
  './js/flechas.js',
  './js/tracks-data.js',
  './assets/lib/three.module.js',
  './assets/addons/GLTFLoader.js',
  './assets/utils/BufferGeometryUtils.js',
  './assets/models/tree.glb',
  './assets/models/rock.glb',
  './assets/models/person.glb',
  './assets/models/kart.glb',
  './assets/models/arch.glb',
  './assets/models/stand.glb',
  './assets/audio/garraf_carga.flac',
  './assets/audio/garraf_retencion.flac',
  './assets/audio/derrape_arrastra.flac',
  './assets/audio/golpe_fuerte_1.flac',
  './assets/audio/golpe_fuerte_2.flac',
  './assets/audio/golpe_medio_1.flac',
  './assets/audio/golpe_medio_2.flac',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  const isAsset = sameOrigin || url.hostname.includes('unpkg.com');
  if (!isAsset) return;

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
