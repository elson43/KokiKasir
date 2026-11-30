const CACHE_NAME = 'kokikasir-v1.0.1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/logo.svg'
];

const MENU_IMAGE_ASSETS = [
  '/menu-images/ayam-penyet-es-teh.svg',
  '/menu-images/ayam-geprek-es-teh.svg',
  '/menu-images/paket-lele.svg',
  '/menu-images/paket-nila.svg',
  '/menu-images/chicken-katsu-nasi.svg',
  '/menu-images/jeroan-ati-ampela.svg',
  '/menu-images/tempe-tahu.svg',
  '/menu-images/telur-dadar.svg',
  '/menu-images/telur-dadar-tahu.svg',
  '/menu-images/nasi-telur.svg',
  '/menu-images/nasi-goreng-telur.svg',
  '/menu-images/nasi-goreng-ayam.svg',
  '/menu-images/nasi-goreng-katsu.svg',
  '/menu-images/kupat-tahu.svg',
  '/menu-images/kol-goreng.svg',
  '/menu-images/cah-kangkung.svg',
  '/menu-images/sate-usus.svg',
  '/menu-images/paket-gorengan.svg',
  '/menu-images/french-fries.svg',
  '/menu-images/sosis.svg',
  '/menu-images/nugget.svg',
  '/menu-images/mix-platter.svg',
  '/menu-images/es-teh.svg',
  '/menu-images/es-teh-tawar.svg',
  '/menu-images/es-jeruk.svg',
  '/menu-images/es-kopi.svg',
  '/menu-images/es-nutrisari.svg',
  '/menu-images/teh-hangat.svg',
  '/menu-images/goodday.svg',
  '/menu-images/kopi-hitam-panas.svg',
  '/menu-images/air-es.svg',
  '/menu-images/ice-cream-bingso.svg',
  '/menu-images/indomie-telor.svg',
  '/menu-images/indomie-biasa.svg',
  '/menu-images/nasi-putih.svg',
  '/menu-images/nasi-putih-setengah.svg',
  '/menu-images/extra-sambal.svg',
  '/menu-images/fallback-makanan.svg',
  '/menu-images/fallback-tambahan.svg',
  '/menu-images/fallback-minuman.svg',
  '/menu-images/fallback-dll.svg'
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
      await Promise.allSettled(MENU_IMAGE_ASSETS.map((url) => cache.add(url)));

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
