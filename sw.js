const CACHE = 'fcp162-v240';
// Andere apps van de gebruiker draaien op hetzelfde domein (daadwerkelijk.github.io)
// en delen de cache-opslag: alleen caches met dit voorvoegsel zijn van fcp16-2.
const VOORVOEGSEL = 'fcp162-';
// Lettertype (Google Fonts) apart bewaren, los van het versienummer: zo blijft het
// ook offline en na een update beschikbaar. Eigen voorvoegsel, dus van fcp16-2.
const FONT_CACHE = 'fcp162-fonts';
const ASSETS = [
  '/fcp16-2/',
  '/fcp16-2/index.html',
  '/fcp16-2/spelerformulier.html',
  '/fcp16-2/check.html',
  '/fcp16-2/live.html',
  '/fcp16-2/app.js',
  '/fcp16-2/ui-v2.css',
  '/fcp16-2/responsive-layer.css',
  '/fcp16-2/manifest.json',
  '/fcp16-2/icon192.png',
  '/fcp16-2/icon512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    // cache: 'reload' slaat de HTTP-cache van de browser over (GitHub Pages geeft
    // max-age=600), anders kan een nieuwe versie oude bestanden in zijn cache krijgen.
    caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith(VOORVOEGSEL) && k !== CACHE && k !== FONT_CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Google Fonts: uit de eigen cache als het er is (ook offline), op de achtergrond
  // verversen. Zonder dit viel de app zonder bereik terug op een systeemlettertype.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONT_CACHE).then(async c => {
      const bewaard = await c.match(e.request);
      const vers = fetch(e.request).then(r => {
        if (r.ok || r.type === 'opaque') c.put(e.request, r.clone());
        return r;
      });
      if (bewaard) { e.waitUntil(vers.catch(() => {})); return bewaard; }
      return vers;
    }));
    return;
  }
  // Supabase en CDN altijd live ophalen
  if (
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('googleapis') ||
    url.hostname.includes('gstatic') ||
    url.hostname.includes('cdnjs') ||
    url.hostname.includes('jsdelivr')
  ) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }
  // App bestanden: cache-first, bij missen ophalen en cachen
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(r => {
        const cl = r.clone();
        caches.open(CACHE).then(cache => cache.put(e.request, cl));
        return r;
      });
    })
  );
});
