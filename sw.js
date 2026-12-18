const PREFIX = 'traininglog-shell:' + self.registration.scope + ':';
const CACHE = PREFIX + "2.1.0";
const FILES = ['./', './index.html', './style.css', './ui.js', './model.js', './db.js', './plan-import.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png', './tab0.svg', './tab1.svg', './tab2.svg', './tab3.svg', './tab4.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(url => new Request(url, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys())
    if (k.startsWith(PREFIX) && k !== CACHE)
        await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => { if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin)
    return; e.respondWith((async () => { const c = await caches.open(CACHE); if (e.request.mode === 'navigate')
    return (await c.match('./index.html')) || fetch(e.request); return (await c.match(e.request)) || fetch(e.request); })()); });
