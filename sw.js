// Service Worker: precache del shell + cache-first para assets;
// la NAVEGACIÓN va red-primero para que el HTML nunca quede mezclado con JS viejo
const VERSION = 'karts-de-barrio-v1.119.0';
const PRECACHE = [
  './',
  './index.html',
  './css/style.css',
  './css/tactil.css',
  './js/main.js',
  './js/track.js',
  './js/sky.js',
  './js/weather.js',
  './js/kart.js',
  './js/ai.js',
  './js/input.js',
  './js/audio.js',
  './js/ui.js',
  './js/quality.js',
  './js/menufx.js',
  './js/fx.js',
  './js/gauge.js',
  './js/records.js',
  './js/modos.js',
  './js/daily.js',
  './js/ach.js',
  './js/ghost.js',
  './js/flechas.js',
  './js/tracks-data.js',
  './assets/lib/three.module.js',
  './assets/addons/GLTFLoader.js',
  './assets/addons/postprocessing/EffectComposer.js',
  './assets/addons/postprocessing/RenderPass.js',
  './assets/addons/postprocessing/ShaderPass.js',
  './assets/addons/postprocessing/UnrealBloomPass.js',
  './assets/addons/postprocessing/OutputPass.js',
  './assets/addons/postprocessing/Pass.js',
  './assets/addons/postprocessing/MaskPass.js',
  './assets/addons/shaders/CopyShader.js',
  './assets/addons/shaders/LuminosityHighPassShader.js',
  './assets/addons/shaders/OutputShader.js',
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
  './assets/avatars/camilo.png',
  './assets/avatars/rafa.png',
  './assets/avatars/alba.png',
  './assets/avatars/ivan.png',
  './assets/avatars/olsi.png',
  './assets/avatars/noemi.png',
  './assets/avatars/aleix.png',
  './assets/avatars/lidia.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION).then(async (cache) => {
      // 2 intentos por archivo: un 503 del CDN durante el despliegue no rompe el precache
      for (const url of PRECACHE) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try { await cache.add(url); break; }
          catch { if (attempt === 0) await new Promise((r) => setTimeout(r, 1500)); }
        }
      }
    }).then(() => {
      // v1.110: primera instalación sin SW previo → activa ya; con SW previo la
      // actualización queda en espera y el menú muestra el botón parpadeante
      if (self.registration.active) {
        self.clients.matchAll().then((cs) => cs.forEach((c) => c.postMessage({ type: 'UPDATE_READY' })));
      } else {
        self.skipWaiting();
      }
    })
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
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

  // Navegación: red primero (HTML siempre de la última versión publicada)
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
        return res;
      }).catch(() => caches.match('./index.html').then((c) => c || Response.error()))
    );
    return;
  }

  // Assets: cache-first con relleno desde la red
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
