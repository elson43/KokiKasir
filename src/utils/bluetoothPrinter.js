/**
 * KokiKasir — Printer Bluetooth Thermal 58mm (Web Bluetooth + ESC/POS)
 *
 * Koneksi disimpan di memori modul selama aplikasi terbuka.
 * Lebar kertas 58mm = 32 karakter per baris.
 */

import { formatDateToDDMMYYYY, getLocalDate, getWIBTimeString } from './dateHelper';

const SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ae30-0000-1000-8000-00805f9b34fb'
];

const LINE_WIDTH = 32;
const DIVIDER = '-'.repeat(LINE_WIDTH);
const CHUNK_SIZE = 20;
const CHUNK_DELAY_MS = 20;
const GATT_TIMEOUT_MS = 6000;
const BACKOFF_DELAYS_MS = [3000, 6000, 12000, 24000, 30000];

// Status koneksi & auto-reconnect di memori
let activeDevice = null;
let activeCharacteristic = null;
let isConnecting = false;
let intentionalDisconnect = false;
let backoffAttempt = 0;
let reconnectTimer = null;
let watchAbortController = null;
let lifecycleBound = false;
let gestureFallbackBound = false;
let autoConfig = {
  enabled: false,
  lastPrinterId: '',
  lastPrinterName: '',
  knownPrinters: [],
  onConnected: null
};
const listeners = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function notifyStatus() {
  const status = getPrinterStatus();
  listeners.forEach((cb) => {
    try {
      cb(status);
    } catch {
      // abaikan error listener
    }
  });
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function stopAdvertisementWatch() {
  if (watchAbortController) {
    try {
      watchAbortController.abort();
    } catch {
      // abaikan
    }
    watchAbortController = null;
  }
}

function stopAllReconnectActivity() {
  clearReconnectTimer();
  stopAdvertisementWatch();
  backoffAttempt = 0;
}

/** Browser mendukung Web Bluetooth? */
export function isBluetoothSupported() {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

/** Status koneksi printer saat ini. */
export function getPrinterStatus() {
  const connected = Boolean(activeDevice?.gatt?.connected && activeCharacteristic);
  return {
    connected,
    connecting: !connected && isConnecting,
    id: connected ? activeDevice?.id || '' : '',
    name: connected ? activeDevice?.name || 'Printer Bluetooth' : ''
  };
}

export function isPrinterConnected() {
  return getPrinterStatus().connected;
}

/** Berlangganan perubahan status koneksi. Mengembalikan fungsi unsubscribe. */
export function subscribePrinterStatus(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Cari karakteristik pertama yang bisa ditulis (write / writeWithoutResponse). */
async function findWritableCharacteristic(server) {
  let services = [];
  try {
    services = await server.getPrimaryServices();
  } catch {
    services = [];
  }

  for (const service of services) {
    let characteristics = [];
    try {
      characteristics = await service.getCharacteristics();
    } catch {
      continue;
    }
    const found = characteristics.find(
      (c) => c.properties.writeWithoutResponse || c.properties.write
    );
    if (found) return found;
  }
  return null;
}

/** Sambungkan ke perangkat GATT dengan batas waktu 6 detik dan ambil karakteristik tulis. */
async function connectGattWithTimeout(device) {
  const server = await withTimeout(
    device.gatt.connect(),
    GATT_TIMEOUT_MS,
    'Waktu sambung printer habis.'
  );
  const characteristic = await withTimeout(
    findWritableCharacteristic(server),
    GATT_TIMEOUT_MS,
    'Printer tidak merespons.'
  );
  if (!characteristic) {
    try {
      server.disconnect();
    } catch {
      // abaikan
    }
    throw new Error('Perangkat ini bukan printer thermal yang didukung.');
  }
  return characteristic;
}

function attachDeviceDisconnectListener(device) {
  if (!device || device.__kokikasirListenerAttached) return;
  device.addEventListener('gattserverdisconnected', handleDisconnected);
  device.__kokikasirListenerAttached = true;
}

/**
 * Urutkan perangkat yang diingat dari navigator.bluetooth.getDevices():
 * 1) lastPrinterId, 2) urutan prioritas knownPrinters (connectCount tertinggi, lalu terakhir terhubung),
 * 3) fallback lastPrinterName.
 */
async function getOrderedRememberedDevices() {
  const candidates = [];
  const seen = new Set();
  const pushUnique = (dev) => {
    if (!dev) return;
    const key = dev.id || dev.name || '';
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    candidates.push(dev);
  };

  if (activeDevice) pushUnique(activeDevice);
  if (!isBluetoothSupported() || typeof navigator.bluetooth.getDevices !== 'function') {
    return candidates;
  }

  try {
    const devices = await navigator.bluetooth.getDevices();
    if (!Array.isArray(devices) || devices.length === 0) return candidates;

    // 1. Prioritas utama: lastPrinterId
    if (autoConfig.lastPrinterId) {
      const byLastId = devices.find((d) => d.id === autoConfig.lastPrinterId);
      if (byLastId) pushUnique(byLastId);
    }

    // 2. Urutan knownPrinters (connectCount tertinggi, lalu lastConnectedAt terbaru)
    const sortedKnown = [...(Array.isArray(autoConfig.knownPrinters) ? autoConfig.knownPrinters : [])]
      .sort((a, b) => {
        const countDiff = (b.connectCount || 0) - (a.connectCount || 0);
        if (countDiff !== 0) return countDiff;
        return String(b.lastConnectedAt || '').localeCompare(String(a.lastConnectedAt || ''));
      });

    sortedKnown.forEach((kp) => {
      const match =
        (kp.id && devices.find((d) => d.id === kp.id)) ||
        (kp.name && devices.find((d) => d.name === kp.name));
      if (match) pushUnique(match);
    });

    // 3. Fallback: lastPrinterName
    if (autoConfig.lastPrinterName) {
      const byName = devices.find((d) => d.name === autoConfig.lastPrinterName);
      if (byName) pushUnique(byName);
    }

    return candidates;
  } catch {
    return candidates;
  }
}

function notifyConnectedDevice(device) {
  if (!device || typeof autoConfig.onConnected !== 'function') return;
  try {
    autoConfig.onConnected({
      id: device.id || '',
      name: device.name || 'Printer Bluetooth'
    });
  } catch {
    // abaikan error callback
  }
}

function scheduleBackoffReconnect() {
  if (!autoConfig.enabled || intentionalDisconnect || isPrinterConnected()) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (backoffAttempt >= BACKOFF_DELAYS_MS.length) return;

  clearReconnectTimer();
  const delay = BACKOFF_DELAYS_MS[backoffAttempt];
  backoffAttempt += 1;

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (!autoConfig.enabled || intentionalDisconnect || isPrinterConnected()) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const ok = await tryAutoReconnect();
    if (!ok && autoConfig.enabled && !intentionalDisconnect && !isPrinterConnected()) {
      scheduleBackoffReconnect();
    }
  }, delay);
}

async function startWatchOrBackoff(device) {
  if (!autoConfig.enabled || intentionalDisconnect || isPrinterConnected()) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  if (device && typeof device.watchAdvertisements === 'function') {
    stopAdvertisementWatch();
    try {
      const controller = new AbortController();
      watchAbortController = controller;

      const onAdv = () => {
        device.removeEventListener('advertisementreceived', onAdv);
        stopAdvertisementWatch();
        tryAutoReconnect();
      };

      device.addEventListener('advertisementreceived', onAdv, { once: true });
      await device.watchAdvertisements({ signal: controller.signal });
      return;
    } catch {
      stopAdvertisementWatch();
    }
  }

  scheduleBackoffReconnect();
}

function handleDisconnected(event) {
  if (event?.target && event.target !== activeDevice) return;
  activeCharacteristic = null;
  notifyStatus();

  if (autoConfig.enabled && !intentionalDisconnect && isBluetoothSupported()) {
    backoffAttempt = 0;
    startWatchOrBackoff(activeDevice);
  }
}

function handleAppResume() {
  if (typeof document !== 'undefined' && document.hidden) return;
  if (autoConfig.enabled && !intentionalDisconnect && !isPrinterConnected() && isBluetoothSupported()) {
    backoffAttempt = 0;
    tryAutoReconnect();
  }
}

function handleVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    clearReconnectTimer();
    stopAdvertisementWatch();
    return;
  }
  handleAppResume();
}

function handleFirstGestureReconnect() {
  gestureFallbackBound = false;
  handleAppResume();
}

function bindGestureFallback() {
  if (gestureFallbackBound || typeof window === 'undefined') return;
  window.addEventListener('pointerdown', handleFirstGestureReconnect, { once: true, passive: true });
  gestureFallbackBound = true;
}

function unbindGestureFallback() {
  if (!gestureFallbackBound || typeof window === 'undefined') return;
  window.removeEventListener('pointerdown', handleFirstGestureReconnect);
  gestureFallbackBound = false;
}

function bindLifecycleListeners() {
  if (lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') return;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pageshow', handleAppResume);
  window.addEventListener('focus', handleAppResume);
  lifecycleBound = true;
}

function unbindLifecycleListeners() {
  if (!lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') return;
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('pageshow', handleAppResume);
  window.removeEventListener('focus', handleAppResume);
  lifecycleBound = false;
}

/**
 * Konfigurasi auto-reconnect Bluetooth.
 * Aktif HANYA bila `enabled === true` (mode printer Bluetooth) dan browser mendukung Web Bluetooth.
 */
export function configureAutoReconnect({
  enabled = false,
  lastPrinterId = '',
  lastPrinterName = '',
  knownPrinters = [],
  onConnected = null
} = {}) {
  const canRun = Boolean(enabled) && isBluetoothSupported();
  autoConfig = {
    enabled: canRun,
    lastPrinterId: lastPrinterId || '',
    lastPrinterName: lastPrinterName || '',
    knownPrinters: Array.isArray(knownPrinters) ? knownPrinters : [],
    onConnected: typeof onConnected === 'function' ? onConnected : null
  };

  if (!canRun) {
    stopAllReconnectActivity();
    unbindLifecycleListeners();
    unbindGestureFallback();
    notifyStatus();
    return;
  }

  bindLifecycleListeners();

  const hasSavedPrinter = Boolean(
    activeDevice ||
    autoConfig.lastPrinterId ||
    autoConfig.lastPrinterName ||
    autoConfig.knownPrinters.length > 0
  );

  if (!isPrinterConnected() && !intentionalDisconnect && hasSavedPrinter) {
    backoffAttempt = 0;
    bindGestureFallback();
    tryAutoReconnect();
  }
}

/**
 * Coba sambung ulang secara senyap ke printer yang diingat (single-flight + timeout 6 detik).
 * @returns {Promise<boolean>}
 */
export async function tryAutoReconnect() {
  if (!autoConfig.enabled || !isBluetoothSupported()) return false;
  if (intentionalDisconnect || isConnecting || isPrinterConnected()) return false;
  if (typeof document !== 'undefined' && document.hidden) return false;

  isConnecting = true;
  notifyStatus();

  try {
    const candidates = await getOrderedRememberedDevices();
    if (candidates.length === 0) {
      // Tidak ada perangkat yang diingat (mis. browser tidak mendukung getDevices) — berhenti senyap
      stopAllReconnectActivity();
      unbindGestureFallback();
      return false;
    }

    for (const device of candidates) {
      try {
        attachDeviceDisconnectListener(device);
        const characteristic = await connectGattWithTimeout(device);
        activeDevice = device;
        activeCharacteristic = characteristic;
        stopAllReconnectActivity();
        unbindGestureFallback();
        notifyConnectedDevice(device);
        return true;
      } catch {
        // Coba kandidat prioritas berikutnya
      }
    }

    activeCharacteristic = null;
    return false;
  } finally {
    isConnecting = false;
    notifyStatus();
  }
}

/**
 * Cari printer di sekitar, sambungkan, dan siapkan karakteristik tulis.
 * Harus dipanggil dari aksi pengguna (klik tombol).
 * @returns {Promise<{id: string, name: string}>} Info printer terhubung
 */
export async function connectPrinter() {
  if (!isBluetoothSupported()) {
    throw new Error('Browser ini belum mendukung printer Bluetooth.');
  }

  stopAllReconnectActivity();
  intentionalDisconnect = false;

  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: SERVICE_UUIDS
  });

  attachDeviceDisconnectListener(device);

  isConnecting = true;
  notifyStatus();

  try {
    const characteristic = await connectGattWithTimeout(device);
    activeDevice = device;
    activeCharacteristic = characteristic;

    const info = {
      id: device.id || '',
      name: device.name || 'Printer Bluetooth'
    };

    autoConfig = {
      ...autoConfig,
      lastPrinterId: info.id,
      lastPrinterName: info.name
    };

    unbindGestureFallback();
    notifyConnectedDevice(device);
    return info;
  } finally {
    isConnecting = false;
    notifyStatus();
  }
}

/** Putuskan koneksi printer secara sengaja (tidak akan menyambung otomatis). */
export function disconnectPrinter() {
  intentionalDisconnect = true;
  stopAllReconnectActivity();
  unbindGestureFallback();
  try {
    if (activeDevice?.gatt?.connected) activeDevice.gatt.disconnect();
  } catch {
    // abaikan
  }
  activeCharacteristic = null;
  activeDevice = null;
  notifyStatus();
}

/** Coba sambung ulang cepat sebelum mencetak bila koneksi sempat terputus. */
async function ensureConnected() {
  if (activeDevice && activeCharacteristic && activeDevice.gatt.connected) return true;
  if (isConnecting) return false;

  const candidates = await getOrderedRememberedDevices();
  if (candidates.length === 0) return false;

  isConnecting = true;
  notifyStatus();
  try {
    for (const device of candidates) {
      try {
        attachDeviceDisconnectListener(device);
        const characteristic = await connectGattWithTimeout(device);
        activeDevice = device;
        activeCharacteristic = characteristic;
        notifyConnectedDevice(device);
        return true;
      } catch {
        // lanjut kandidat berikutnya
      }
    }
    activeCharacteristic = null;
    return false;
  } finally {
    isConnecting = false;
    notifyStatus();
  }
}

/** Kirim byte ke printer dalam potongan 20 byte dengan jeda 20ms. */
async function sendBytes(bytes) {
  if (!activeCharacteristic) throw new Error('Printer belum terhubung.');

  const canWriteNoResponse =
    activeCharacteristic.properties.writeWithoutResponse &&
    typeof activeCharacteristic.writeValueWithoutResponse === 'function';

  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.slice(i, i + CHUNK_SIZE);
    if (canWriteNoResponse) {
      await activeCharacteristic.writeValueWithoutResponse(chunk);
    } else {
      await activeCharacteristic.writeValue(chunk);
    }
    await sleep(CHUNK_DELAY_MS);
  }
}

/* ───────────────────────── ESC/POS ENCODER ───────────────────────── */

const ESC = 0x1b;
const LF = 0x0a;

/** Printer murah umumnya hanya ASCII: hilangkan aksen & karakter non-ASCII. */
function toAscii(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?');
}

function formatNumber(n) {
  const value = Math.round(Number(n) || 0);
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const rupiah = (n) => `Rp ${formatNumber(n)}`;

function wrapText(text, width = LINE_WIDTH) {
  const words = toAscii(text).split(' ').filter(Boolean);
  const lines = [];
  let current = '';

  words.forEach((word) => {
    let w = word;
    while (w.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (!current) {
      current = w;
    } else if ((current + ' ' + w).length <= width) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  });

  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function twoColumns(left, right) {
  const r = toAscii(right);
  let l = toAscii(left);
  const maxLeft = LINE_WIDTH - r.length - 1;
  if (l.length > maxLeft) l = l.slice(0, Math.max(0, maxLeft));
  return l + ' '.repeat(Math.max(1, LINE_WIDTH - l.length - r.length)) + r;
}

class EscPosBuilder {
  constructor() {
    this.bytes = [];
  }

  raw(...values) {
    this.bytes.push(...values);
    return this;
  }

  init() {
    return this.raw(ESC, 0x40);
  }

  align(mode) {
    // 0 kiri, 1 tengah, 2 kanan
    return this.raw(ESC, 0x61, mode);
  }

  bold(on) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  line(text = '') {
    const ascii = toAscii(text);
    for (let i = 0; i < ascii.length; i += 1) this.bytes.push(ascii.charCodeAt(i));
    this.bytes.push(LF);
    return this;
  }

  feed(count = 1) {
    for (let i = 0; i < count; i += 1) this.bytes.push(LF);
    return this;
  }

  toUint8Array() {
    return Uint8Array.from(this.bytes);
  }
}

/**
 * Muat logo dan ubah ke piksel monokrom 58mm (maks 184x96 px, lebar kelipatan 8).
 * Dipakai bersama oleh encoder ESC/POS dan pratinjau cetak thermal agar hasilnya 1:1.
 *
 * @param {string} logoDataUrl
 * @param {number} threshold
 * @returns {Promise<{width: number, height: number, pixels: Uint8Array} | null>}
 */
function rasterizeLogoPixels(logoDataUrl, threshold = 165) {
  return new Promise((resolve, reject) => {
    if (!logoDataUrl) {
      resolve(null);
      return;
    }

    const cutoff = Number.isFinite(Number(threshold)) ? Number(threshold) : 165;
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(null);
          return;
        }

        const scale = Math.min(1, 184 / srcW, 96 / srcH);
        const scaledW = Math.max(8, Math.round(srcW * scale));
        const width = Math.max(8, Math.floor(scaledW / 8) * 8);
        const height = Math.max(1, Math.min(96, Math.round((srcH * width) / srcW)));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const { data } = ctx.getImageData(0, 0, width, height);
        const pixels = new Uint8Array(width * height);

        for (let i = 0; i < width * height; i += 1) {
          const px = i * 4;
          const a = data[px + 3];
          if (a >= 128) {
            const lum = 0.299 * data[px] + 0.587 * data[px + 1] + 0.114 * data[px + 2];
            if (lum < cutoff) pixels[i] = 1;
          }
        }

        resolve({ width, height, pixels });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (err) => reject(err);
    img.src = logoDataUrl;
  });
}

/**
 * Konversi logo toko (data URL) menjadi raster bit image ESC/POS (GS v 0) untuk kertas 58mm.
 * Piksel transparan (alpha < 128) selalu dicetak putih (0) agar logo tanpa latar tidak menghitam.
 *
 * @param {string} logoDataUrl
 * @param {number} threshold
 * @returns {Promise<Uint8Array>}
 */
export async function encodeLogoToEscPos(logoDataUrl, threshold = 165) {
  const raster = await rasterizeLogoPixels(logoDataUrl, threshold);
  if (!raster) return new Uint8Array(0);

  const { width, height, pixels } = raster;
  const widthBytes = width / 8;
  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;

  const out = new Uint8Array(8 + widthBytes * height);
  // GS v 0 (raster bit image, normal mode m=0)
  out[0] = 0x1d;
  out[1] = 0x76;
  out[2] = 0x30;
  out[3] = 0x00;
  out[4] = xL;
  out[5] = xH;
  out[6] = yL;
  out[7] = yH;

  let offset = 8;
  for (let y = 0; y < height; y += 1) {
    for (let byteIdx = 0; byteIdx < widthBytes; byteIdx += 1) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = byteIdx * 8 + bit;
        if (pixels[y * width + x]) {
          byte |= 1 << (7 - bit);
        }
      }
      out[offset] = byte;
      offset += 1;
    }
  }

  return out;
}

/**
 * Render pratinjau cetak thermal hitam-putih (#111111 di atas #FFFFFF) 1:1 dengan hasil ESC/POS.
 *
 * @param {string} logoDataUrl
 * @param {number} threshold
 * @returns {Promise<string>} data URL PNG
 */
export async function renderLogoThermalPreview(logoDataUrl, threshold = 165) {
  const raster = await rasterizeLogoPixels(logoDataUrl, threshold);
  if (!raster) return '';

  const { width, height, pixels } = raster;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(width, height);
  const out = imgData.data;

  for (let i = 0; i < pixels.length; i += 1) {
    const px = i * 4;
    const v = pixels[i] ? 17 : 255; // #111111 vs #FFFFFF
    out[px] = v;
    out[px + 1] = v;
    out[px + 2] = v;
    out[px + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Susun struk ESC/POS untuk kertas thermal 58mm (32 karakter per baris).
 * @param {object} order
 * @param {object} storeSettings
 * @returns {Promise<Uint8Array>}
 */
export async function buildReceiptEscPos(order, storeSettings = {}) {
  const b = new EscPosBuilder();
  const items = Array.isArray(order?.items) ? order.items : [];
  const time = order?.paidAt || order?.createdAt || getWIBTimeString();
  const dateText = formatDateToDDMMYYYY(order?.date || getLocalDate());

  b.init();
  b.align(1);

  // Logo toko kustom (raster bitmap GS v 0) bila tersedia
  if (storeSettings?.logo) {
    try {
      const logoBytes = await encodeLogoToEscPos(
        storeSettings.logo,
        storeSettings?.logoThreshold ?? 165
      );
      if (logoBytes && logoBytes.length > 0) {
        b.raw(...logoBytes).feed(1);
      }
    } catch {
      // Abaikan bila gagal decode logo agar struk teks tetap tercetak
    }
  }

  // Header toko
  b.bold(true);
  wrapText((storeSettings?.name || 'KokiKasir').toUpperCase()).forEach((l) => b.line(l));
  b.bold(false);
  if (storeSettings?.phone) wrapText(storeSettings.phone).forEach((l) => b.line(l));
  if (storeSettings?.hours) wrapText(storeSettings.hours).forEach((l) => b.line(l));

  b.align(0).line(DIVIDER);
  b.line(`${dateText} ${time} WIB`);
  b.line(`Pelanggan: ${order?.customerName || '-'}`);
  b.line(`Tipe: ${order?.orderType || '-'}`);
  const cashier = String(storeSettings?.cashierName || '').trim();
  if (cashier) b.line(`Kasir  : ${cashier}`);
  b.line(DIVIDER);

  // Daftar item
  items.forEach((it) => {
    const qty = Number(it.quantity) || 0;
    const subtotal = Number(it.subtotal) || 0;
    const unitPrice = it.price != null ? Number(it.price) : qty ? subtotal / qty : 0;

    wrapText(it.name).forEach((l) => b.line(l));
    b.line(twoColumns(`  ${qty} x ${formatNumber(unitPrice)}`, formatNumber(subtotal)));
    if (it.notes) wrapText(`  *${it.notes}`).forEach((l) => b.line(l));
  });

  b.line(DIVIDER);

  // Ongkir (jika Pesan Antar / deliveryFee > 0)
  const deliveryFee = Number(order?.deliveryFee) || 0;
  if (deliveryFee > 0) {
    b.line(twoColumns('Ongkir', rupiah(deliveryFee)));
  }

  // Total & pembayaran
  b.bold(true).line(twoColumns('TOTAL', rupiah(order?.total))).bold(false);
  b.line(twoColumns('Metode', order?.paymentMethod === 'TUNAI' ? 'Tunai' : order?.paymentMethod || '-'));
  if (order?.paymentMethod === 'TUNAI') {
    b.line(twoColumns('Uang Diterima', rupiah(order?.cashGiven)));
    b.line(twoColumns('Kembalian', rupiah(order?.change)));
  }

  b.line(DIVIDER);

  // Pesan penutup
  b.align(1);
  wrapText(storeSettings?.bio || 'Terima kasih atas kunjungannya!').forEach((l) => b.line(l));

  // 4 baris kosong agar kertas keluar dari mulut printer
  b.feed(4);

  return b.toUint8Array();
}

/**
 * Cetak struk pesanan ke printer Bluetooth.
 * Mencoba menyambung ulang otomatis bila koneksi terputus.
 */
export async function printReceipt(order, storeSettings = {}) {
  const ready = await ensureConnected();
  if (!ready) throw new Error('Printer belum terhubung.');
  const bytes = await buildReceiptEscPos(order, storeSettings);
  await sendBytes(bytes);
}

/** Cetak struk contoh untuk uji koneksi. */
export async function printTestReceipt(storeSettings = {}) {
  const testOrder = {
    date: getLocalDate(),
    createdAt: getWIBTimeString(),
    customerName: 'Tes Printer',
    orderType: 'Makan Sini',
    items: [
      { name: 'Nasi Goreng Spesial', quantity: 2, price: 20000, subtotal: 40000, notes: 'pedas' },
      { name: 'Es Teh Manis', quantity: 1, price: 5000, subtotal: 5000 }
    ],
    total: 45000,
    paymentMethod: 'TUNAI',
    cashGiven: 50000,
    change: 5000
  };

  await printReceipt(testOrder, storeSettings);
}
