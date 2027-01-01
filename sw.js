const CACHE = 'powerpace-v68';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './powerpace.png',
  './powerpace.svg',
  './training-metrics.js',
  './world-textures.js',
  './world-biomes.js',
  './world-props.js',
  './world-streaming.js',
  './world-cyclist.js',
  './world-avatar-look.js',
  './map3d.js',
  './assets/map3d/Xbot.glb',
  './api/world-lut.bin'
];

const IMMUTABLE_RE = /(\.glb|\.bin|\/api\/world-lut\.bin|world-[a-z-]+\.js|map3d\.js|\.(png|svg|woff2?))(\?|$)/i;

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (!req.url.startsWith('http')) return;

  // Cache-first para assets pesados/imutáveis do mapa 3D (reabertura instantânea do disco local)
  if (IMMUTABLE_RE.test(req.url)) {
    e.respondWith(
      caches.match(req).then(hit => {
        if (hit) return hit;
        return fetch(req).then(res => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-first para HTML/API dinâmica (garante atualizações do app)
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req))
  );
});