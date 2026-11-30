import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { logError } from '../utils/errorLogger';
import { compressImageToBase64 } from '../utils/imageHelper';
import { decodeQrisFromImage } from '../utils/qrisHelper';
import { configureAutoReconnect } from '../utils/bluetoothPrinter';
import { getOldPaidOrders } from '../utils/dateHelper';
import { getDefaultMenuImage } from '../utils/menuImageHelper';

const STORAGE_KEYS = [
  'kokikasir_menu',
  'kokikasir_orders',
  'kokikasir_qris_image',
  'kokikasir_store_settings',
  'kokikasir_error_logs'
];
const SAFE_STORAGE_LIMIT_BYTES = 4.5 * 1024 * 1024;

/**
 * Estimasi ringan penggunaan kapasitas data perangkat dari 5 key penyimpanan KokiKasir.
 * @returns {{bytes: number, percent: number, level: 'safe'|'warn'|'danger'}}
 */
export function estimateDeviceStorageUsage() {
  let bytes = 0;
  try {
    STORAGE_KEYS.forEach((key) => {
      const val = localStorage.getItem(key);
      if (val) {
        bytes += (key.length + val.length) * 2;
      }
    });
  } catch {
    // Abaikan jika browser membatasi akses
  }
  const percent = Math.min(100, Math.round((bytes / SAFE_STORAGE_LIMIT_BYTES) * 100));
  const level = percent > 85 ? 'danger' : percent >= 70 ? 'warn' : 'safe';
  return { bytes, percent, level };
}

export const DEFAULT_MENU = [
  // Makanan (14 item)
  { id: 'default-makanan-1', name: 'Ayam Penyet + Es teh', category: 'Makanan', price: 16000, status: 'Tersedia', image: '/menu-images/ayam-penyet-es-teh.svg' },
  { id: 'default-makanan-2', name: 'Ayam Geprek + Es teh', category: 'Makanan', price: 16000, status: 'Tersedia', image: '/menu-images/ayam-geprek-es-teh.svg' },
  { id: 'default-makanan-3', name: 'Paket Lele', category: 'Makanan', price: 16000, status: 'Tersedia', image: '/menu-images/paket-lele.svg' },
  { id: 'default-makanan-4', name: 'Paket Nila', category: 'Makanan', price: 21000, status: 'Tersedia', image: '/menu-images/paket-nila.svg' },
  { id: 'default-makanan-5', name: 'Chicken Katsu + Nasi', category: 'Makanan', price: 16000, status: 'Tersedia', image: '/menu-images/chicken-katsu-nasi.svg' },
  { id: 'default-makanan-6', name: 'Jeroan Ati Ampela', category: 'Makanan', price: 7000, status: 'Tersedia', image: '/menu-images/jeroan-ati-ampela.svg' },
  { id: 'default-makanan-7', name: 'Tempe + Tahu', category: 'Makanan', price: 6000, status: 'Tersedia', image: '/menu-images/tempe-tahu.svg' },
  { id: 'default-makanan-8', name: 'Telur Dadar', category: 'Makanan', price: 7000, status: 'Tersedia', image: '/menu-images/telur-dadar.svg' },
  { id: 'default-makanan-9', name: 'Telur Dadar + Tahu', category: 'Makanan', price: 11000, status: 'Tersedia', image: '/menu-images/telur-dadar-tahu.svg' },
  { id: 'default-makanan-10', name: 'Nasi Telur', category: 'Makanan', price: 11000, status: 'Tersedia', image: '/menu-images/nasi-telur.svg' },
  { id: 'default-makanan-11', name: 'Nasi Goreng + Telur', category: 'Makanan', price: 13000, status: 'Tersedia', image: '/menu-images/nasi-goreng-telur.svg' },
  { id: 'default-makanan-12', name: 'Nasi Goreng + Ayam', category: 'Makanan', price: 16000, status: 'Tersedia', image: '/menu-images/nasi-goreng-ayam.svg' },
  { id: 'default-makanan-13', name: 'Nasi Goreng + Katsu', category: 'Makanan', price: 23000, status: 'Tersedia', image: '/menu-images/nasi-goreng-katsu.svg' },
  { id: 'default-makanan-14', name: 'Kupat Tahu', category: 'Makanan', price: 15000, status: 'Tersedia', image: '/menu-images/kupat-tahu.svg' },
  // Tambahan (8 item)
  { id: 'default-tambahan-1', name: 'Kol Goreng', category: 'Tambahan', price: 4000, status: 'Tersedia', image: '/menu-images/kol-goreng.svg' },
  { id: 'default-tambahan-2', name: 'Cah Kangkung', category: 'Tambahan', price: 6000, status: 'Tersedia', image: '/menu-images/cah-kangkung.svg' },
  { id: 'default-tambahan-3', name: 'Sate Usus', category: 'Tambahan', price: 2500, status: 'Tersedia', image: '/menu-images/sate-usus.svg' },
  { id: 'default-tambahan-4', name: 'Paket Gorengan', category: 'Tambahan', price: 6000, status: 'Tersedia', image: '/menu-images/paket-gorengan.svg' },
  { id: 'default-tambahan-5', name: 'French Fries', category: 'Tambahan', price: 9000, status: 'Tersedia', image: '/menu-images/french-fries.svg' },
  { id: 'default-tambahan-6', name: 'Sosis', category: 'Tambahan', price: 7000, status: 'Tersedia', image: '/menu-images/sosis.svg' },
  { id: 'default-tambahan-7', name: 'Nugget', category: 'Tambahan', price: 7000, status: 'Tersedia', image: '/menu-images/nugget.svg' },
  { id: 'default-tambahan-8', name: 'Mix Platter', category: 'Tambahan', price: 16000, status: 'Tersedia', image: '/menu-images/mix-platter.svg' },
  // Minuman (10 item)
  { id: 'default-minuman-1', name: 'Es Teh', category: 'Minuman', price: 3000, status: 'Tersedia', image: '/menu-images/es-teh.svg' },
  { id: 'default-minuman-2', name: 'Es Teh Tawar', category: 'Minuman', price: 2000, status: 'Tersedia', image: '/menu-images/es-teh-tawar.svg' },
  { id: 'default-minuman-3', name: 'Es Jeruk', category: 'Minuman', price: 4000, status: 'Tersedia', image: '/menu-images/es-jeruk.svg' },
  { id: 'default-minuman-4', name: 'Es Kopi', category: 'Minuman', price: 5000, status: 'Tersedia', image: '/menu-images/es-kopi.svg' },
  { id: 'default-minuman-5', name: 'Es Nutrisari', category: 'Minuman', price: 4000, status: 'Tersedia', image: '/menu-images/es-nutrisari.svg' },
  { id: 'default-minuman-6', name: 'Teh Hangat', category: 'Minuman', price: 3000, status: 'Tersedia', image: '/menu-images/teh-hangat.svg' },
  { id: 'default-minuman-7', name: 'Goodday', category: 'Minuman', price: 5000, status: 'Tersedia', image: '/menu-images/goodday.svg' },
  { id: 'default-minuman-8', name: 'Kopi Hitam Panas', category: 'Minuman', price: 3000, status: 'Tersedia', image: '/menu-images/kopi-hitam-panas.svg' },
  { id: 'default-minuman-9', name: 'Air Es', category: 'Minuman', price: 2000, status: 'Tersedia', image: '/menu-images/air-es.svg' },
  { id: 'default-minuman-10', name: 'Ice Cream Bingso', category: 'Minuman', price: 11000, status: 'Tersedia', image: '/menu-images/ice-cream-bingso.svg' },
  // Dll (5 item)
  { id: 'default-dll-1', name: 'Indomie Telor', category: 'Dll', price: 11000, status: 'Tersedia', image: '/menu-images/indomie-telor.svg' },
  { id: 'default-dll-2', name: 'Indomie Biasa', category: 'Dll', price: 7000, status: 'Tersedia', image: '/menu-images/indomie-biasa.svg' },
  { id: 'default-dll-3', name: 'Nasi Putih', category: 'Dll', price: 5000, status: 'Tersedia', image: '/menu-images/nasi-putih.svg' },
  { id: 'default-dll-4', name: 'Nasi Putih 1/2', category: 'Dll', price: 3000, status: 'Tersedia', image: '/menu-images/nasi-putih-setengah.svg' },
  { id: 'default-dll-5', name: 'Extra Sambal', category: 'Dll', price: 2500, status: 'Tersedia', image: '/menu-images/extra-sambal.svg' }
];

const DEFAULT_MENU_BY_ID = new Map(DEFAULT_MENU.map((m) => [m.id, m]));
const normalizeMenuName = (name) => String(name || '').trim().toLowerCase();

/**
 * Migrasi satu kali: isi path gambar bawaan untuk item yang `image`-nya masih kosong ('')
 * berdasarkan kecocokan id atau nama, tanpa menimpa foto upload/URL custom pengguna.
 */
function hydrateDefaultMenuImages(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    if (!item || (typeof item.image === 'string' && item.image.trim())) return item;
    const byId = item.id ? DEFAULT_MENU_BY_ID.get(item.id) : null;
    return {
      ...item,
      image: byId?.image || getDefaultMenuImage(item)
    };
  });
}

/**
 * Gabungkan item DEFAULT_MENU yang belum ada (berdasar nama huruf kecil/trim)
 * tanpa menimpa harga, foto, atau status menu milik pengguna.
 */
export function mergeMissingDefaultMenu(existingList) {
  if (!Array.isArray(existingList) || existingList.length === 0) {
    return DEFAULT_MENU.map((item) => ({ ...item }));
  }
  const hydrated = hydrateDefaultMenuImages(existingList);
  const existingNames = new Set(hydrated.map((m) => normalizeMenuName(m?.name)));
  const missing = DEFAULT_MENU.filter((m) => !existingNames.has(normalizeMenuName(m.name)))
    .map((item) => ({ ...item }));
  return missing.length > 0 ? [...hydrated, ...missing] : hydrated;
}

const DEFAULT_STORE_SETTINGS = {
  logo: '',
  name: 'KokiKasir',
  phone: '',
  hours: '08:00 - 22:00 WIB',
  bio: 'Terima kasih atas kunjungannya! Semoga menikmati hidangan koki kami.',
  cashierName: '',
  // Ongkir otomatis untuk tipe Pesan Antar
  deliveryFee: 2000,
  // Pengaturan printer
  printerMode: 'none', // 'none' | 'browser' | 'bluetooth'
  autoPrint: false,
  lastPrinterId: '',
  lastPrinterName: '',
  knownPrinters: [], // [{ id, name, connectCount, lastConnectedAt }], maks 5
  logoThreshold: 165,
  // QRIS dinamis (hasil baca foto QRIS statis)
  qrisPayload: '',
  qrisMerchantName: '',
  qrisMerchantCity: '',
  // Waktu backup manual terakhir (.json)
  lastBackupAt: null
};

const STORAGE_FULL_MESSAGE =
  'Memori perangkat hampir penuh. Hapus sebagian foto menu atau lakukan backup data.';

function isQuotaExceededError(e) {
  return (
    e &&
    (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014)
  );
}

/** Bersihkan field cadangan cloud lama saat membaca pengaturan atau file backup. */
function normalizeStoreSettings(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_STORE_SETTINGS;
  // eslint-disable-next-line no-unused-vars
  const { cloudBackupUrl, cloudBackupPin, ...rest } = raw;
  const normalizedPrinters = Array.isArray(rest.knownPrinters)
    ? rest.knownPrinters
        .filter((p) => p && typeof p === 'object' && (p.id || p.name))
        .map((p) => ({
          id: typeof p.id === 'string' ? p.id : '',
          name: typeof p.name === 'string' && p.name ? p.name : 'Printer Bluetooth',
          connectCount: Number.isFinite(Number(p.connectCount)) && Number(p.connectCount) > 0 ? Number(p.connectCount) : 1,
          lastConnectedAt: typeof p.lastConnectedAt === 'string' ? p.lastConnectedAt : ''
        }))
        .slice(0, 5)
    : [];

  return {
    ...DEFAULT_STORE_SETTINGS,
    ...rest,
    cashierName: typeof rest.cashierName === 'string' ? rest.cashierName : '',
    deliveryFee:
      Number.isFinite(Number(rest.deliveryFee)) && Number(rest.deliveryFee) >= 0
        ? Math.round(Number(rest.deliveryFee))
        : 2000,
    lastPrinterId: typeof rest.lastPrinterId === 'string' ? rest.lastPrinterId : '',
    knownPrinters: normalizedPrinters,
    logoThreshold: Number.isFinite(Number(rest.logoThreshold)) ? Number(rest.logoThreshold) : 165,
    lastBackupAt: typeof rest.lastBackupAt === 'string' && rest.lastBackupAt ? rest.lastBackupAt : null
  };
}

const AppContext = createContext();

export function AppProvider({ children }) {
  // Navigation active tab: 'home' | 'dashboard' | 'menu' | 'reports' | 'settings'
  const [activeNav, setActiveNav] = useState('home');

  // Peringatan memori penuh (ramah pengguna, tanpa detail teknis)
  const [storageWarning, setStorageWarning] = useState('');

  // Menu Master Data (otomatis terisi DEFAULT_MENU jika kosong, atau digabung tanpa menimpa menu pengguna)
  const [menuItems, setMenuItems] = useState(() => {
    try {
      const saved = localStorage.getItem('kokikasir_menu');
      if (!saved) return DEFAULT_MENU.map((item) => ({ ...item }));
      const parsed = JSON.parse(saved);
      return mergeMissingDefaultMenu(Array.isArray(parsed) ? parsed : []);
    } catch {
      return DEFAULT_MENU.map((item) => ({ ...item }));
    }
  });

  // Orders / Bills (tersimpan di perangkat; tidak dihapus otomatis saat tengah malam sehingga riwayat 30+ hari tetap ada)
  const [orders, setOrders] = useState(() => {
    try {
      const saved = localStorage.getItem('kokikasir_orders');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Static QRIS Image (string Base64)
  const [qrisImage, setQrisImage] = useState(() => {
    try {
      return localStorage.getItem('kokikasir_qris_image') || '';
    } catch {
      return '';
    }
  });

  // Store Personalization Settings (Logo, Nama Toko, Telp, Jam Buka, Bio, Printer, QRIS)
  const [storeSettings, setStoreSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('kokikasir_store_settings');
      return saved ? normalizeStoreSettings(JSON.parse(saved)) : DEFAULT_STORE_SETTINGS;
    } catch {
      return DEFAULT_STORE_SETTINGS;
    }
  });

  // Active Draft Order in progress (for Home Screen)
  // Supports 'Makan Sini' | 'Bungkus' | 'Pesan Dulu'
  const [draftOrder, setDraftOrder] = useState({
    customerName: '',
    orderType: 'Makan Sini',
    items: {}, // { [menuId]: { quantity: number, notes: string } }
    editingOrderId: null
  });

  /**
   * Tulis ke penyimpanan perangkat dengan aman.
   * Error kuota dicatat senyap lewat errorLogger dan ditampilkan sebagai peringatan ramah.
   * @returns {boolean} true jika berhasil
   */
  const safeWrite = (key, value) => {
    try {
      if (value === null || value === undefined) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
      return true;
    } catch (e) {
      logError({
        message: `Gagal menyimpan ${key}: ${e?.name || 'Error'} ${e?.message || ''}`,
        stack: e?.stack,
        route: 'storage'
      });
      if (isQuotaExceededError(e)) {
        setStorageWarning(STORAGE_FULL_MESSAGE);
      }
      return false;
    }
  };

  // Simpan perubahan ke perangkat
  useEffect(() => {
    safeWrite('kokikasir_menu', JSON.stringify(menuItems));
  }, [menuItems]);

  useEffect(() => {
    safeWrite('kokikasir_orders', JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    safeWrite('kokikasir_qris_image', qrisImage || null);
  }, [qrisImage]);

  useEffect(() => {
    safeWrite('kokikasir_store_settings', JSON.stringify(storeSettings));
  }, [storeSettings]);

  /* ───────────── Auto-reconnect Printer Bluetooth (hanya saat mode bluetooth) ───────────── */

  const recordConnectedPrinter = ({ id = '', name = 'Printer Bluetooth' } = {}) => {
    if (!id && !name) return;
    const nowIso = new Date().toISOString();
    setStoreSettings((prev) => {
      const list = Array.isArray(prev.knownPrinters) ? [...prev.knownPrinters] : [];
      const idx = list.findIndex((p) => (id && p.id === id) || (!id && p.name === name));
      if (idx >= 0) {
        list[idx] = {
          ...list[idx],
          id: id || list[idx].id,
          name: name || list[idx].name,
          connectCount: (list[idx].connectCount || 0) + 1,
          lastConnectedAt: nowIso
        };
      } else {
        list.push({ id, name, connectCount: 1, lastConnectedAt: nowIso });
      }
      list.sort((a, b) => {
        const diff = (b.connectCount || 0) - (a.connectCount || 0);
        if (diff !== 0) return diff;
        return String(b.lastConnectedAt || '').localeCompare(String(a.lastConnectedAt || ''));
      });
      return {
        ...prev,
        lastPrinterId: id || prev.lastPrinterId || '',
        lastPrinterName: name || prev.lastPrinterName || '',
        knownPrinters: list.slice(0, 5)
      };
    });
  };

  const knownPrintersKey = JSON.stringify(storeSettings?.knownPrinters || []);

  useEffect(() => {
    configureAutoReconnect({
      enabled: storeSettings?.printerMode === 'bluetooth',
      lastPrinterId: storeSettings?.lastPrinterId || '',
      lastPrinterName: storeSettings?.lastPrinterName || '',
      knownPrinters: storeSettings?.knownPrinters || [],
      onConnected: recordConnectedPrinter
    });

    return () => {
      configureAutoReconnect({ enabled: false });
    };
  }, [storeSettings?.printerMode, storeSettings?.lastPrinterId, storeSettings?.lastPrinterName, knownPrintersKey]);

  /* ───────────── QRIS: foto statis → QRIS dinamis (offline) ───────────── */

  const [qrisDecoding, setQrisDecoding] = useState(false);

  const applyQrisResult = (result) => {
    setStoreSettings(prev => ({
      ...prev,
      qrisPayload: result?.ok ? result.payload : '',
      qrisMerchantName: result?.ok ? result.merchantName : '',
      qrisMerchantCity: result?.ok ? result.merchantCity : ''
    }));
  };

  /**
   * Simpan foto QRIS baru: gambar dikompres ke `kokikasir_qris_image`, lalu dibaca otomatis.
   * Pembacaan memakai file asli (lebih tajam); jika gagal dicoba lagi dari gambar terkompresi.
   * @returns {Promise<{ok: boolean, merchantName?: string, merchantCity?: string, reason?: string}>}
   */
  const saveQrisFromFile = async (file) => {
    setQrisDecoding(true);
    try {
      const [base64, originalResult] = await Promise.all([
        compressImageToBase64(file, 'qris'),
        decodeQrisFromImage(file)
      ]);

      let result = originalResult;
      if (!result.ok) {
        result = await decodeQrisFromImage(base64);
      }

      setQrisImage(base64);
      applyQrisResult(result);
      return result;
    } catch (err) {
      logError({
        message: `Gagal memproses foto QRIS: ${err?.message || err}`,
        stack: err?.stack,
        route: 'qris-upload'
      });
      return { ok: false, reason: 'Foto QRIS belum bisa diproses.' };
    } finally {
      setQrisDecoding(false);
    }
  };

  // Hapus QRIS: gambar sekaligus data QRIS dinamis
  const clearQris = () => {
    setQrisImage('');
    applyQrisResult(null);
  };

  // Pengguna lama: gambar QRIS sudah ada tapi belum dibaca → upgrade otomatis sekali saat aplikasi dibuka
  const qrisUpgradeTriedRef = useRef(false);
  useEffect(() => {
    if (qrisUpgradeTriedRef.current) return;
    qrisUpgradeTriedRef.current = true;
    if (!qrisImage || storeSettings.qrisPayload) return;

    let cancelled = false;
    (async () => {
      try {
        const result = await decodeQrisFromImage(qrisImage);
        if (!cancelled && result.ok) applyQrisResult(result);
      } catch (err) {
        logError({
          message: `Gagal membaca QRIS tersimpan: ${err?.message || err}`,
          stack: err?.stack,
          route: 'qris-upgrade'
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /* ───────────── Koreksi Transaksi PAID (Human Error) ───────────── */

  /**
   * Ubah metode pembayaran transaksi PAID antara QRIS dan TUNAI.
   */
  const updatePaidOrderPayment = (orderId, { paymentMethod, cashReceived, change } = {}) => {
    const normalized = String(paymentMethod || '').toUpperCase() === 'TUNAI' ? 'TUNAI' : 'QRIS';
    setOrders(prev => prev.map(order => {
      if (order.id !== orderId || order.status !== 'PAID') return order;

      if (normalized === 'TUNAI') {
        const cash =
          cashReceived !== undefined && cashReceived !== '' && Number.isFinite(Number(cashReceived))
            ? Number(cashReceived)
            : order.total;
        const chg =
          change !== undefined && change !== '' && Number.isFinite(Number(change))
            ? Number(change)
            : Math.max(0, cash - order.total);
        return {
          ...order,
          paymentMethod: 'TUNAI',
          cashGiven: cash,
          change: chg
        };
      }

      // eslint-disable-next-line no-unused-vars
      const { cashGiven, change: _oldChange, ...rest } = order;
      return {
        ...rest,
        paymentMethod: 'QRIS'
      };
    }));
  };

  /**
   * Kembalikan transaksi PAID yang keliru ke status UNPAID agar muncul lagi di tab Belum Lunas.
   */
  const reopenPaidOrder = (orderId) => {
    setOrders(prev => prev.map(order => {
      if (order.id !== orderId || order.status !== 'PAID') return order;
      // eslint-disable-next-line no-unused-vars
      const { paidAt, paidTimestamp, paymentMethod, cashGiven, change, ...rest } = order;
      return {
        ...rest,
        status: 'UNPAID'
      };
    }));
  };

  /**
   * Hapus permanen transaksi PAID yang salah dicatat.
   */
  const deletePaidOrder = (orderId) => {
    setOrders(prev => prev.filter(order => order.id !== orderId));
  };

  /**
   * Catat waktu backup manual (.json) terakhir ke pengaturan toko.
   */
  const recordManualBackup = () => {
    const nowIso = new Date().toISOString();
    setStoreSettings(prev => ({ ...prev, lastBackupAt: nowIso }));
    return nowIso;
  };

  /**
   * Bersihkan hanya transaksi PAID yang lebih tua dari N hari (default 150 hari / 5 bulan).
   * Tidak pernah menyentuh transaksi UNPAID.
   * @returns {number} jumlah transaksi yang dibersihkan
   */
  const pruneOldPaidOrders = (days = 150) => {
    const oldList = getOldPaidOrders(orders, days);
    if (oldList.length === 0) return 0;
    const oldIds = new Set(oldList.map(o => o.id));
    setOrders(prev => prev.filter(order => !(order.status === 'PAID' && oldIds.has(order.id))));
    return oldIds.size;
  };

  // Estimasi kapasitas data di perangkat (diperbarui saat data utama berubah)
  const storageUsage = useMemo(
    () => estimateDeviceStorageUsage(),
    [menuItems, orders, qrisImage, storeSettings]
  );

  // Helper counts
  const unpaidCount = orders.filter(o => o.status === 'UNPAID').length;
  const paidCount = orders.filter(o => o.status === 'PAID').length;

  // Restore all app data from a validated backup object
  const restoreBackup = (backupData) => {
    const nextStoreSettings = normalizeStoreSettings(backupData.storeSettings || {});
    const nextQrisImage = typeof backupData.qrisImage === 'string' ? backupData.qrisImage : '';
    const nextMenuItems = Array.isArray(backupData.menuItems) ? backupData.menuItems : [];
    const nextOrders = Array.isArray(backupData.orders) ? backupData.orders : [];

    // Kosongkan data lama sebelum memasukkan data pulihan
    localStorage.removeItem('kokikasir_store_settings');
    localStorage.removeItem('kokikasir_qris_image');
    localStorage.removeItem('kokikasir_menu');
    localStorage.removeItem('kokikasir_orders');

    localStorage.setItem('kokikasir_store_settings', JSON.stringify(nextStoreSettings));
    if (nextQrisImage) {
      localStorage.setItem('kokikasir_qris_image', nextQrisImage);
    }
    localStorage.setItem('kokikasir_menu', JSON.stringify(nextMenuItems));
    localStorage.setItem('kokikasir_orders', JSON.stringify(nextOrders));

    setStoreSettings(nextStoreSettings);
    setQrisImage(nextQrisImage);
    setMenuItems(nextMenuItems);
    setOrders(nextOrders);

    // Cadangan lama tanpa data QRIS dinamis: baca gambar QRIS di latar belakang
    if (nextQrisImage && !nextStoreSettings.qrisPayload) {
      decodeQrisFromImage(nextQrisImage)
        .then((result) => {
          if (result.ok) applyQrisResult(result);
        })
        .catch(() => {});
    }
    setDraftOrder({
      customerName: '',
      orderType: 'Makan Sini',
      items: {},
      editingOrderId: null
    });

    return {
      storeSettings: nextStoreSettings,
      qrisImage: nextQrisImage,
      menuItems: nextMenuItems,
      orders: nextOrders
    };
  };

  return (
    <AppContext.Provider
      value={{
        activeNav,
        setActiveNav,
        menuItems,
        setMenuItems,
        orders,
        setOrders,
        qrisImage,
        setQrisImage,
        storeSettings,
        setStoreSettings,
        draftOrder,
        setDraftOrder,
        unpaidCount,
        paidCount,
        restoreBackup,
        saveQrisFromFile,
        clearQris,
        qrisDecoding,
        updatePaidOrderPayment,
        reopenPaidOrder,
        deletePaidOrder,
        recordManualBackup,
        pruneOldPaidOrders,
        storageUsage,
        storageWarning,
        dismissStorageWarning: () => setStorageWarning('')
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
