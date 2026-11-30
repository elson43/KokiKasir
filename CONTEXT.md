# KokiKasir — Konteks Proyek (PWA POS v1.0.1)

Aplikasi Point of Sales berbasis web (PWA), 100% responsif (mobile, tablet, laptop), untuk koki yang merangkap kasir. Fokus pada sistem **Open Bill**: tanpa nomor meja, tanpa manajemen stok, tanpa diskon.

## Tech Stack
- React 18 + Vite 5 (`npm run dev` → http://localhost:3000, `npm run build`, `npm run preview`)
- Tailwind CSS 3, `lucide-react` (ikon), `xlsx` (export Excel), `jsqr` & `qrcode` (decode & render QRIS offline), `clsx`, `tailwind-merge`
- PWA: `public/manifest.json`, `public/sw.js` (`CACHE_NAME = 'kokikasir-v1.0.1'`, didaftarkan di `index.html`), `public/logo.svg`
- Tanpa router: navigasi lewat state `activeNav` di `AppContext` (`home | dashboard | menu | reports | settings`), dirender di `src/App.jsx`
- Tanpa TypeScript, tanpa test runner

## Struktur `src/`
| Path | Isi |
|---|---|
| `main.jsx` | Entry; membungkus `<App/>` dengan `ErrorBoundary`, memasang `window.onerror` & `onunhandledrejection` → `logError` |
| `App.jsx` | `AppProvider`, Splash Screen 2 detik, `Layout`, switch halaman |
| `context/AppContext.jsx` | State global (menu, orders, draftOrder, QRIS, storeSettings, activeNav), `restoreBackup()`, koreksi PAID (`updatePaidOrderPayment`, `reopenPaidOrder`, `deletePaidOrder`), `recordManualBackup()`, `pruneOldPaidOrders()`, `storageUsage`, auto-reconnect printer |
| `components/` | `Layout` (banner update SW, pengingat pemeliharaan kapasitas, peringatan memori), `Sidebar` (desktop), `BottomNav` (mobile/tablet), `Header`, `SplashScreen`, `Logo`, `ErrorBoundary`, `QrisStatusBadge` |
| `pages/` | `HomePage`, `DashboardPage`, `MenuManagementPage`, `ReportsPage`, `SettingsPage` |
| `hooks/useNetworkStatus.js` | `{ isOnline }` (event online/offline browser) |
| `utils/dateHelper.js` | Semua tanggal/jam WIB (`Asia/Jakarta`), filter 7/30 hari, grouping per tanggal, `formatWIBDateTime`, `getOldPaidOrders` (>150 hari), `isBackupOverdue` (>7 hari) |
| `utils/imageHelper.js` | Kompresi gambar agresif per preset (`menu`, `logo`, `qris`) → Base64 |
| `utils/menuImageHelper.js` | Peta gambar bawaan 37 menu (`DEFAULT_MENU_IMAGES`) + 4 fallback kategori di `public/menu-images/`, helper `getMenuImage`, `getDefaultMenuImage`, `getCategoryFallbackImage` |
| `utils/qrisHelper.js` | Static-to-Dynamic QRIS offline (EMVCo TLV parser/serializer, CRC-16/CCITT-FALSE, decode multi-pass `jsqr`, render `qrcode`, `generateQrisShareCardBlob` kartu gambar QRIS ringkas: Nama Toko, Total `Rp`, gambar QRIS, `SCAN QRIS`) |
| `utils/bluetoothPrinter.js` | Web Bluetooth, smart auto-reconnect (`knownPrinters` + lifecycle/gesture), dan encoder ESC/POS 58mm (32 karakter/baris) |
| `utils/errorLogger.js` | Log error senyap (maks 100, `APP_VERSION = '1.0.1'`, data sensitif di-scrub) |

## Service Worker & Pembaruan Aplikasi
- `public/sw.js` memakai `CACHE_NAME = 'kokikasir-v1.0.1'`. Pada `install`, selain precache app shell (`/`, `/index.html`, `/manifest.json`, `/logo.svg`) dan 41 aset statis `/menu-images/*.svg` (via `Promise.allSettled`), SW mengambil `/index.html` (`cache: 'reload'`), mengekstrak seluruh aset build Vite same-origin `/assets/...` dari tag `<script>`/`<link>`, dan menyimpannya dengan `Promise.allSettled` agar offline kunjungan pertama langsung berjalan tanpa refresh ulang. Tidak memanggil `skipWaiting()` di `install` (tetap lewat `{ type: 'SKIP_WAITING' }`). Pada `activate`, hapus cache lama dan panggil `self.clients.claim()`.
- Strategi `fetch` (khusus `GET` same-origin): **Network-First** untuk navigasi & `/index.html` (fallback cache saat offline) dan **Stale-While-Revalidate** untuk aset statis (`/assets/*`, JS, CSS, SVG, gambar, font).
- `index.html` mendeteksi `registration.waiting` & `updatefound`; `Layout.jsx` menampilkan banner non-blocking **"Pembaruan aplikasi tersedia"** + tombol **"Muat Ulang"** yang mengirim `{ type: 'SKIP_WAITING' }` dan reload saat `controllerchange`.

## Kompresi Gambar
`compressImageToBase64(file, preset)` di `utils/imageHelper.js` (output WebP, fallback JPEG untuk `menu`/`qris` dan PNG untuk `logo`; kualitas diturunkan bertahap, lalu dimensi diperkecil bila masih terlalu besar):
- `menu`: maks 280×280 px, kualitas 0.6 → 0.35, Base64 < ~45 KB (dipakai foto menu)
- `logo`: maks 200×200 px, auto-trim margin transparan (`alpha < 16`), mempertahankan transparansi (WebP / fallback PNG, tidak pernah JPEG), Base64 < ~35 KB (dipakai logo toko)
- `qris`: maks 520×520 px, kualitas 0.78 (min 0.6), latar putih agar terbaca scanner, Base64 < ~120 KB (dipakai QRIS di Dashboard)
- `AppContext` menulis ke penyimpanan lewat `safeWrite`: error kuota dicatat senyap via `errorLogger` dan memunculkan banner ramah (di `Layout`): "Memori perangkat hampir penuh. Hapus sebagian foto menu atau lakukan backup data."

## Printer Bluetooth 58mm & Auto-Reconnect
`utils/bluetoothPrinter.js` (hanya Chrome/Android/Laptop; cek `isBluetoothSupported()`):
- `connectPrinter()` memakai `acceptAllDevices` + `optionalServices` (UUID 18f0, ff00, 49535343-…, e7810a71-…, ae30), mencari karakteristik pertama yang mendukung `write`/`writeWithoutResponse`, dan mengembalikan `{ id, name }` untuk disimpan sebagai `lastPrinterId` & `lastPrinterName`.
- **Smart Auto-Reconnect (hanya saat `printerMode === 'bluetooth'`):** dikontrol lewat `configureAutoReconnect({ enabled, lastPrinterId, lastPrinterName, knownPrinters, onConnected })` dari `AppContext`. Saat mode `none`/`browser`, semua timer/watcher langsung dihentikan. Setiap koneksi sukses mencatat `connectCount` & `lastConnectedAt` ke `knownPrinters` (maks 5 perangkat, diurutkan paling sering & terakhir terhubung). Reconnect via `navigator.bluetooth.getDevices()` memprioritaskan `lastPrinterId`, lalu urutan `knownPrinters`, lalu `lastPrinterName`; dipicu saat buka aplikasi, `visibilitychange`, `pageshow`, `focus`, dan fallback 1× `pointerdown` (`once: true`). Tetap memakai single-flight lock, timeout GATT 6 detik, `watchAdvertisements` / backoff terbatas (`3s→6s→12s→24s→30s`, maks 5×), jeda saat `document.hidden`, dan berhenti senyap bila `getDevices()` kosong/tak didukung.
- `encodeLogoToEscPos(logoDataUrl, threshold = 165)` & `renderLogoThermalPreview(logoDataUrl, threshold = 165)`: memakai rasterizer bersama (maks 184×96 px, lebar kelipatan 8, `alpha < 128` → putih, `luminance < threshold` → titik hitam) sehingga hasil ESC/POS `GS v 0` dan pratinjau di Pengaturan cocok 1:1.
- `buildReceiptEscPos(order, storeSettings)` (async): init, logo kustom raster di tengah dengan `storeSettings.logoThreshold ?? 165` (fallback senyap jika gagal), nama toko tebal tengah, telepon/jam, garis pemisah, tanggal & jam WIB, tipe pesanan (tanpa nama pelanggan), baris `Kasir  : [nama]` bila `storeSettings.cashierName` diisi, item (nama, qty × harga, subtotal rata kanan), baris `Ongkir` bila `order.deliveryFee > 0`, TOTAL, metode (Tunai + Uang Diterima + Kembalian, atau QRIS), pesan penutup, 4 baris kosong. Teks dikonversi ke ASCII; data dikirim per 20 byte dengan jeda 20 ms.

## Penyimpanan Data (5 Key `localStorage`)
Semua data disimpan di perangkat lewat `localStorage` (bukan IndexedDB/Dexie). Key harus tetap persis:
`kokikasir_menu`, `kokikasir_orders`, `kokikasir_qris_image`, `kokikasir_store_settings` (termasuk `cashierName`, `deliveryFee` default `2000`, `printerMode`, `autoPrint`, `lastPrinterId`, `lastPrinterName`, `knownPrinters` maks 5, `logoThreshold` default `165`, `qrisPayload`, `qrisMerchantName`, `qrisMerchantCity`, `lastBackupAt` default `null`), `kokikasir_error_logs`.
- Transaksi PAID **tidak** dihapus otomatis saat pergantian hari; riwayat minimal 30 hari tetap tersimpan.
- Teks UI untuk pengguna tidak boleh menyebut istilah teknis ("LocalStorage", "IndexedDB", "Dexie", "Penyimpanan Lokal"). Gunakan: "Tersimpan otomatis di perangkat", "Mode Offline — data tersimpan otomatis di perangkat", "Data di perangkat ini".

## Aturan Desain (Jade Ornament, friendly minimalist)
- Latar `bg-emerald-50`; kartu `bg-white` + `shadow-sm shadow-emerald-100/50`
- Aksi utama `bg-emerald-500` (hover lebih gelap); aksi sekunder `bg-stone-100`/`bg-stone-200`; bahaya `bg-rose-500`
- Teks `text-emerald-950` / `text-stone-800` (hindari hitam pekat)
- Sudut `rounded-2xl`/`rounded-3xl` (elemen besar), `rounded-xl` (tombol)
- Logo (topi koki + tablet, line-art `text-emerald-600`) tampil di Splash, Header/Sidebar, dan Struk Digital
- Bahasa UI: Indonesia

## Modul Aplikasi

### 1. Home (Buat Pesanan)
- Wajib isi **Nama Pelanggan**; toggle 3 tipe pesanan: **Makan Sini | Bungkus | Pesan Antar** (bila **Pesan Antar**, otomatis menambah ongkir sebesar `storeSettings.deliveryFee` ke ringkasan & Grand Total, dan menyimpan `order.deliveryFee` pada objek order agar transaksi lama tidak berubah)
- Filter kategori (chips): `Semua | Makanan | Minuman | Snack | Tambahan | Dll`, katalog grid (2 kolom di HP). Menu "Habis" di-gray-out, "Sembunyikan" tidak tampil
- Kontrol qty (+/−, input langsung), catatan item muncul jika qty > 0
- Ringkasan + Grand Total real-time; tombol **"Simpan & Buka Tagihan"** → status UNPAID, pindah ke Dashboard
- Mode edit (Tambah Pesanan) memakai `draftOrder.editingOrderId`: menghitung ulang ongkir sesuai tipe pesanan aktif; item lama yang berstatus `Habis`, `Sembunyikan`, atau sudah dihapus tetap ditampilkan di kartu **"Pesanan Sudah Tercatat di Tagihan"** dengan harga asli saat dipesan (tombol `−` tetap aktif, `+` nonaktif untuk `Habis`/terhapus). Jika semua item dikosongkan (qty 0), tombol simpan dinonaktifkan dan muncul tombol **"Batalkan Tagihan Ini"** (konfirmasi merah soft `bg-rose-500`) untuk menghapus order `UNPAID` dan kembali ke Dashboard

### 2. Manajemen Menu
- Inisialisasi otomatis 37 item `DEFAULT_MENU` (`Makanan` 14, `Tambahan` 8, `Minuman` 10, `Dll` 5, semua `status: 'Tersedia'`, `image: '/menu-images/<slug>.svg'`) di `AppContext.jsx`: bila `kokikasir_menu` kosong/belum ada langsung diisi `DEFAULT_MENU`; bila sudah ada menu, item lama yang `image`-nya masih kosong otomatis diisi path gambar bawaan (tanpa menimpa foto upload/URL custom) dan item default yang belum ada digabungkan. Seluruh 37 gambar + 4 fallback kategori disimpan sebagai SVG ringan di `public/menu-images/` (bukan Base64 di `localStorage`). Tombol **"Muat Menu Default"** muncul bila ada item default yang terhapus, dan modal edit menyediakan tombol **"Gunakan Gambar Bawaan"** bila pengguna mengganti foto dengan unggahan sendiri
- Kartu pengaturan ringkas **Ongkir Pesan Antar** (input Rupiah, default `2000`, min `0`) tersimpan ke `storeSettings.deliveryFee`
- Tambah/edit/hapus menu: gambar (upload/URL), nama, kategori (`Makanan | Minuman | Snack | Tambahan | Dll`), harga, status `Tersedia | Habis | Sembunyikan`
- Daftar menu berupa **accordion per kategori**; saat halaman dimuat semua kategori **tertutup** (`expandedCategories = []`), terbuka hanya jika header diklik
- Perubahan harga tidak mengubah transaksi PAID lama

### 3. Dashboard (2 tab)
- Tombol 1-tap **"Sambungkan Printer"** tampil di atas tab saat `printerMode === 'bluetooth'` dan printer belum terhubung (dan tidak sedang menyambungkan).
- **Unpaid:** pesanan belum lunas, terlama di atas. Detail menampilkan baris **Ongkir** bila `order.deliveryFee > 0` dan punya aksi **Tambah Pesanan**, **Batalkan Tagihan** (konfirmasi merah soft), **Bayar**
- **Bayar:** QRIS atau Tunai. Tunai: input "Uang Diterima", kembalian otomatis, tombol nominal cepat (Uang Pas, 50.000, 100.000). QRIS: jika `qrisPayload` tersedia, render QRIS Dinamis dengan nominal terkunci, badge "QRIS Dinamis", nama merchant terverifikasi, pengingat cek layar pembeli dengan jam WIB di atas tombol **Konfirmasi Lunas**, serta toggle "Tampilkan gambar QRIS asli". Di bawah QRIS tersedia tombol **Share ke WA** (Web Share API `files` dengan kartu gambar PNG dari `generateQrisShareCardBlob`, fallback desktop salin clipboard + `wa.me`) dan **Salin Gambar** (`ClipboardItem`). Jika belum terbaca, fallback otomatis ke gambar QRIS statis (`kokikasir_qris_image`). Foto QRIS lama otomatis dicoba dibaca satu kali saat aplikasi dibuka
- **History (Riwayat Lunas):** 30 hari terakhir (WIB), terbaru ke terlama, dikelompokkan per tanggal. Tiap baris memiliki tombol **"Koreksi"** yang membuka modal **Koreksi Transaksi** (Ubah Metode Pembayaran QRIS/Tunai, Kembalikan ke Belum Lunas dengan konfirmasi inline, Hapus Transaksi dengan konfirmasi bahaya). Perubahan langsung memperbarui laporan & Bestseller.
- **Struk Digital** (preview 58mm; logo kustom dirender langsung tanpa bingkai/border/background dengan `mix-blend-multiply` agar logo JPG menyatu mulus di preview maupun `#receipt-print`, default `<Logo />` hanya tampil jika belum ada logo kustom; tidak menampilkan nama pelanggan — hanya tanggal & jam WIB, tipe pesanan, baris **Kasir** bila `storeSettings.cashierName` diisi, dan baris **Ongkir** bila `order.deliveryFee > 0`) hanya punya dua tombol: **Cetak Nota** (sekunder) dan **Selesai** (utama; menutup modal dan tetap di Dashboard tanpa mereset `draftOrder` atau pindah ke Home)
- **Auto-Print:** jika `autoPrint` aktif dan mode bukan `none`, setelah **Konfirmasi Lunas** modal Struk Digital dilewati dan nota langsung dicetak satu kali (`bluetooth` langsung kirim ESC/POS, hanya membuka modal sebagai fallback bila printer belum terhubung/gagal; `browser` merender `#receipt-print` off-screen lalu menjalankan `window.print()` dan membersihkan state cetak setelah selesai). Membuka struk dari tab Riwayat Lunas tidak pernah memicu Auto-Print
- Struk Digital tidak memiliki tombol share WhatsApp (fitur Share ke WA hanya ada pada kartu QRIS di modal Pembayaran)

### 4. Laporan
- Filter: **Hari Ini | 7 Hari | 30 Hari (default) | Custom** (WIB)
- Indikator: Total Omset, Total QRIS, Total Tunai, jumlah transaksi — dihitung ulang sesuai filter
- Riwayat transaksi dikelompokkan per tanggal, plus tabel Bestseller (Item Terjual)
- Tombol **Export Excel (.xlsx)** mengekspor persis data sesuai filter aktif

### 5. Pengaturan
- **Personalisasi Nota & Toko:** logo (kamera/galeri, menerima PNG/JPG/WebP), **Pratinjau Cetak Thermal** langsung + slider **Kepekatan Logo** (80–230, step 5, tombol Reset ke 165), nama, telepon, **Nama Kasir (tampil di nota)** opsional (`cashierName`), jam operasional, pesan penutup struk
- **QRIS Pembayaran:** unggah/foto QRIS langsung di Pengaturan (selain modal Bayar) lewat `saveQrisFromFile()` dengan status `QrisStatusBadge` ("QRIS Dinamis Aktif" + nama merchant, atau catatan statis jika buram). Reset QRIS menghapus `kokikasir_qris_image` sekaligus `qrisPayload`/`qrisMerchantName`/`qrisMerchantCity`
- **Pengaturan Nota & Printer:** mode `printerMode` = `none` | `browser` | `bluetooth`, toggle `autoPrint`, `lastPrinterId`, `lastPrinterName`. Panel Bluetooth menampilkan badge `"Terhubung: [nama]"` / `"Menyambungkan..."` / `"Belum terhubung"`, tombol Cari & Hubungkan Printer, Putuskan, Tes Cetak
- **Backup & Restore (.json):** manual offline saja (`Backup Data (Download)` → `kokikasir-backup-YYYY-MM-DD.json` sekaligus mencatat `lastBackupAt`, dan `Restore Data (Import)` dengan validasi & modal konfirmasi; field cloud lama diabaikan tanpa error). Menampilkan status `"Belum pernah backup data"` atau `"Terakhir backup: [WIB]"` + pengingat lembut bila > 7 hari
- **Pemeliharaan Data:** menampilkan bar indikator ramah `"Kapasitas Data di Perangkat: [X]%"` (`Aman` <70%, `Mulai penuh` 70–85%, `Hampir penuh` >85%) dan jumlah transaksi PAID > 150 hari (5 bulan) dengan modal **Export Excel & Bersihkan** (`kokikasir-arsip-lama-YYYY-MM-DD.xlsx` + `pruneOldPaidOrders(150)`) atau **Bersihkan Tanpa Export** (tidak pernah menyentuh `UNPAID`). `Layout.jsx` menampilkan banner pengingat ramah (dapat ditutup sementara) bila kapasitas ≥80% atau ≥70% dengan transaksi lama > 5 bulan
- **Reset Data:** pilih granular (transaksi / menu / QRIS), konfirmasi 2 langkah (ketik `HAPUS`)
- Footer versi minimalis `KokiKasir v1.0.1 • Developed by Elson Silverone` (kredit developer juga tampil di bagian bawah Splash Screen, tidak di struk/Home/Dashboard); tidak ada UI log error/diagnostik untuk pengguna

## Status Jaringan & Error Handling
- `Header` menampilkan badge **Online** (Wifi hijau) atau **Offline** (WifiOff abu-abu)
- Crash fatal: `ErrorBoundary` hanya menampilkan "Terjadi kendala. Muat ulang aplikasi." + tombol **Muat Ulang**. Detail error dicatat senyap lewat `errorLogger` (`APP_VERSION = '1.0.1'`); token/password/header sensitif di-scrub sebelum disimpan

## Konvensi Kerja
- Semua tanggal/jam lewat `utils/dateHelper.js` (WIB), jangan pakai `new Date()` mentah untuk logika tanggal laporan
- Verifikasi perubahan dengan `npx vite build` (peringatan chunk > 500 kB normal)
- Di PowerShell gunakan `;` bukan `&&`
- Setiap kali menambah/mengubah fitur, struktur `src/`, atau alur sistem, wajib perbarui file konteks ini agar selalu sinkron dengan kondisi kode terbaru.
