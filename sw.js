const CACHE = 'powerpace-v64';
const SHELL = ['./', './index.html', './manifest.json', './powerpace.png', './powerpace.svg', './training-metrics.js', './world-textures.js', './world-biomes.js', './world-props.js', './world-streaming.js', './world-cyclist.js', './world-avatar-look.js', './map3d.js', './assets/map3d/Xbot.glb'];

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
  // Ignore non-http(s) schemes like chrome-extension
  if (!req.url.startsWith('http')) return;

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