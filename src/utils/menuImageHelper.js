/**
 * KokiKasir — Helper Gambar Bawaan Menu & Fallback Kategori
 *
 * Seluruh gambar bawaan disimpan sebagai aset statis ringan di `public/menu-images/`
 * (tidak pernah disimpan sebagai Base64 di localStorage).
 */

export const CATEGORY_FALLBACK_IMAGES = {
  makanan: '/menu-images/fallback-makanan.svg',
  tambahan: '/menu-images/fallback-tambahan.svg',
  snack: '/menu-images/fallback-tambahan.svg',
  minuman: '/menu-images/fallback-minuman.svg',
  dll: '/menu-images/fallback-dll.svg'
};

export const DEFAULT_MENU_IMAGES = {
  // Makanan (14)
  'ayam penyet + es teh': '/menu-images/ayam-penyet-es-teh.svg',
  'ayam geprek + es teh': '/menu-images/ayam-geprek-es-teh.svg',
  'paket lele': '/menu-images/paket-lele.svg',
  'paket nila': '/menu-images/paket-nila.svg',
  'chicken katsu + nasi': '/menu-images/chicken-katsu-nasi.svg',
  'jeroan ati ampela': '/menu-images/jeroan-ati-ampela.svg',
  'tempe + tahu': '/menu-images/tempe-tahu.svg',
  'telur dadar': '/menu-images/telur-dadar.svg',
  'telur dadar + tahu': '/menu-images/telur-dadar-tahu.svg',
  'nasi telur': '/menu-images/nasi-telur.svg',
  'nasi goreng + telur': '/menu-images/nasi-goreng-telur.svg',
  'nasi goreng + ayam': '/menu-images/nasi-goreng-ayam.svg',
  'nasi goreng + katsu': '/menu-images/nasi-goreng-katsu.svg',
  'kupat tahu': '/menu-images/kupat-tahu.svg',

  // Tambahan (8)
  'kol goreng': '/menu-images/kol-goreng.svg',
  'cah kangkung': '/menu-images/cah-kangkung.svg',
  'sate usus': '/menu-images/sate-usus.svg',
  'paket gorengan': '/menu-images/paket-gorengan.svg',
  'french fries': '/menu-images/french-fries.svg',
  'sosis': '/menu-images/sosis.svg',
  'nugget': '/menu-images/nugget.svg',
  'mix platter': '/menu-images/mix-platter.svg',

  // Minuman (10)
  'es teh': '/menu-images/es-teh.svg',
  'es teh tawar': '/menu-images/es-teh-tawar.svg',
  'es jeruk': '/menu-images/es-jeruk.svg',
  'es kopi': '/menu-images/es-kopi.svg',
  'es nutrisari': '/menu-images/es-nutrisari.svg',
  'teh hangat': '/menu-images/teh-hangat.svg',
  'goodday': '/menu-images/goodday.svg',
  'kopi hitam panas': '/menu-images/kopi-hitam-panas.svg',
  'air es': '/menu-images/air-es.svg',
  'ice cream bingso': '/menu-images/ice-cream-bingso.svg',

  // Dll (5)
  'indomie telor': '/menu-images/indomie-telor.svg',
  'indomie biasa': '/menu-images/indomie-biasa.svg',
  'nasi putih': '/menu-images/nasi-putih.svg',
  'nasi putih 1/2': '/menu-images/nasi-putih-setengah.svg',
  'extra sambal': '/menu-images/extra-sambal.svg'
};

export const ALL_MENU_IMAGE_ASSETS = [
  ...new Set([
    ...Object.values(DEFAULT_MENU_IMAGES),
    ...Object.values(CATEGORY_FALLBACK_IMAGES)
  ])
];

const KEYWORD_MATCHERS = [
  { keywords: ['geprek'], path: '/menu-images/ayam-geprek-es-teh.svg' },
  { keywords: ['penyet'], path: '/menu-images/ayam-penyet-es-teh.svg' },
  { keywords: ['lele'], path: '/menu-images/paket-lele.svg' },
  { keywords: ['nila'], path: '/menu-images/paket-nila.svg' },
  { keywords: ['katsu'], path: '/menu-images/chicken-katsu-nasi.svg' },
  { keywords: ['nasi goreng', 'nasgor'], path: '/menu-images/nasi-goreng-telur.svg' },
  { keywords: ['kupat'], path: '/menu-images/kupat-tahu.svg' },
  { keywords: ['kangkung'], path: '/menu-images/cah-kangkung.svg' },
  { keywords: ['sate'], path: '/menu-images/sate-usus.svg' },
  { keywords: ['gorengan'], path: '/menu-images/paket-gorengan.svg' },
  { keywords: ['kentang', 'fries'], path: '/menu-images/french-fries.svg' },
  { keywords: ['sosis'], path: '/menu-images/sosis.svg' },
  { keywords: ['nugget'], path: '/menu-images/nugget.svg' },
  { keywords: ['indomie', 'mie'], path: '/menu-images/indomie-biasa.svg' },
  { keywords: ['sambal'], path: '/menu-images/extra-sambal.svg' },
  { keywords: ['jeruk'], path: '/menu-images/es-jeruk.svg' },
  { keywords: ['kopi'], path: '/menu-images/es-kopi.svg' },
  { keywords: ['teh'], path: '/menu-images/es-teh.svg' },
  { keywords: ['bingso', 'es krim', 'ice cream'], path: '/menu-images/ice-cream-bingso.svg' },
  { keywords: ['nasi'], path: '/menu-images/nasi-putih.svg' }
];

const normalize = (str) => String(str || '').trim().toLowerCase();

/** Kembalikan path gambar fallback sesuai kategori menu. */
export function getCategoryFallbackImage(category) {
  const key = normalize(category);
  return CATEGORY_FALLBACK_IMAGES[key] || CATEGORY_FALLBACK_IMAGES.dll;
}

/**
 * Cari path gambar bawaan yang cocok untuk item (berdasar nama persis, kata kunci, atau fallback kategori).
 */
export function getDefaultMenuImage(item) {
  const nameKey = normalize(item?.name);
  if (nameKey && DEFAULT_MENU_IMAGES[nameKey]) {
    return DEFAULT_MENU_IMAGES[nameKey];
  }
  if (nameKey) {
    const matched = KEYWORD_MATCHERS.find(({ keywords }) =>
      keywords.some((kw) => nameKey.includes(kw))
    );
    if (matched) return matched.path;
  }
  return getCategoryFallbackImage(item?.category);
}

/**
 * Resolusi gambar menu untuk ditampilkan di UI:
 * 1) item.image bila sudah ada (foto upload custom / path bawaan),
 * 2) cocokkan nama ke DEFAULT_MENU_IMAGES atau kata kunci,
 * 3) fallback sesuai kategori.
 */
export function getMenuImage(item) {
  if (item?.image && typeof item.image === 'string' && item.image.trim()) {
    return item.image;
  }
  return getDefaultMenuImage(item);
}

/** Cek apakah gambar saat ini adalah foto custom (bukan gambar bawaan /menu-images/). */
export function isCustomMenuImage(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return false;
  return !imageUrl.startsWith('/menu-images/');
}
