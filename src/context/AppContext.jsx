import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { logError } from '../utils/errorLogger';
import { compressImageToBase64 } from '../utils/imageHelper';
import { decodeQrisFromImage } from '../utils/qrisHelper';
import { configureAutoReconnect } from '../utils/bluetoothPrinter';
import { getOldPaidOrders } from '../utils/dateHelper';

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

const DEFAULT_STORE_SETTINGS = {
  logo: '',
  name: 'KokiKasir',
  phone: '',
  hours: '08:00 - 22:00 WIB',
  bio: 'Terima kasih atas kunjungannya! Semoga menikmati hidangan koki kami.',
  // Pengaturan printer
  printerMode: 'none', // 'none' | 'browser' | 'bluetooth'
  autoPrint: false,
  lastPrinterId: '',
  lastPrinterName: '',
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
  return {
    ...DEFAULT_STORE_SETTINGS,
    ...rest,
    lastPrinterId: typeof rest.lastPrinterId === 'string' ? rest.lastPrinterId : '',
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

  // Menu Master Data (Murni Kosong [] sebagai initial state default, tanpa data dummy)
  const [menuItems, setMenuItems] = useState(() => {
    try {
      const saved = localStorage.getItem('kokikasir_menu');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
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

  useEffect(() => {
    configureAutoReconnect({
      enabled: storeSettings?.printerMode === 'bluetooth',
      lastPrinterId: storeSettings?.lastPrinterId || '',
      lastPrinterName: storeSettings?.lastPrinterName || ''
    });

    return () => {
      configureAutoReconnect({ enabled: false });
    };
  }, [storeSettings?.printerMode, storeSettings?.lastPrinterId, storeSettings?.lastPrinterName]);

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
