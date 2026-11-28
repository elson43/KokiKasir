const CACHE_NAME = 'kokikasir-v1.0.0';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/logo.svg'
];

/**
 * Ekstrak URL aset build Vite same-origin (/assets/...) dari HTML index.html
 * agar kunjungan pertama langsung siap offline tanpa perlu refresh ulang.
 */
function extractViteAssetsFromHtml(html) {
  const urls = new Set();
  const attrRegex = /<(?:script|link)\b[^>]+?(?:src|href)=["']([^"']+)["']/gi;
  let match;

  while ((match = attrRegex.exec(html)) !== null) {
    try {
      const resolved = new URL(match[1], self.location.origin);
      if (resolved.origin === self.location.origin && resolved.pathname.startsWith('/assets/')) {
        urls.add(resolved.pathname + resolved.search);
      }
    } catch {
      // Abaikan URL yang tidak valid
    }
  }

  return Array.from(urls);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL);

      try {
        const res = await fetch('/index.html', { cache: 'reload' });
        if (res && res.ok) {
          const html = await res.clone().text();
          await cache.put('/index.html', res);

          const assetUrls = extractViteAssetsFromHtml(html);
          if (assetUrls.length > 0) {
            await Promise.allSettled(assetUrls.map((url) => cache.add(url)));
          }
        }
      } catch {
        // Tetap lanjutkan instalasi SW dengan app shell bila fetch gagal
      }
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve()))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;

  const isNavigation =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html';

  if (isNavigation) {
    // Network-First untuk navigasi & index.html
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Stale-While-Revalidate untuk aset statis (/assets/*, JS, CSS, SVG, gambar, font)
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cachedResponse) => {
        const networkFetch = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || networkFetch;
      })
    )
  );
});
