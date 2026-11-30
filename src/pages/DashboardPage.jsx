import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import Logo from '../components/Logo';
import QrisStatusBadge from '../components/QrisStatusBadge';
import {
  isBluetoothSupported,
  isPrinterConnected,
  getPrinterStatus,
  subscribePrinterStatus,
  connectPrinter,
  printReceipt
} from '../utils/bluetoothPrinter';
import { generateDynamicQrisPayload, renderQrisToDataUrl, generateQrisShareCardBlob } from '../utils/qrisHelper';
import { logError } from '../utils/errorLogger';
import {
  getLocalDate,
  getWIBTimeString,
  formatDateToDDMMYYYY,
  isTodayDate,
  isWithinLast30Days,
  sortOrdersNewestFirst,
  groupOrdersByDate
} from '../utils/dateHelper';
import {
  Clock,
  User,
  Utensils,
  ShoppingBag,
  PlusCircle,
  Trash2,
  CheckCircle,
  X,
  CreditCard,
  Banknote,
  Printer,
  AlertTriangle,
  Upload,
  Camera,
  Calendar,
  ChevronRight,
  ChevronDown,
  Info,
  Pencil,
  RotateCcw,
  Bluetooth,
  Share2,
  Copy,
  Truck
} from 'lucide-react';

export default function DashboardPage() {
  const {
    orders,
    setOrders,
    setDraftOrder,
    setActiveNav,
    qrisImage,
    saveQrisFromFile,
    clearQris,
    qrisDecoding,
    storeSettings,
    setStoreSettings,
    updatePaidOrderPayment,
    reopenPaidOrder,
    deletePaidOrder
  } = useApp();
  const [activeTab, setActiveTab] = useState('unpaid'); // 'unpaid' | 'history'

  // Modal states
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('QRIS'); // 'QRIS' | 'TUNAI'
  const [cashGiven, setCashGiven] = useState('');
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [silentPrintOrder, setSilentPrintOrder] = useState(null);
  const [printNotice, setPrintNotice] = useState('');

  // Status printer Bluetooth untuk tombol sambung cepat 1-tap di Dashboard
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());
  useEffect(() => subscribePrinterStatus(setPrinterStatus), []);

  const handleQuickConnectPrinter = async () => {
    try {
      const { id, name } = await connectPrinter();
      setStoreSettings(prev => ({ ...prev, lastPrinterId: id, lastPrinterName: name }));
    } catch {
      // Dibatalkan pengguna atau gagal — tidak mengganggu alur kasir
    }
  };

  // Modal Koreksi Transaksi PAID
  const [correctingOrder, setCorrectingOrder] = useState(null);
  const [correctMethod, setCorrectMethod] = useState('QRIS');
  const [correctCash, setCorrectCash] = useState('');
  const [correctActionStep, setCorrectActionStep] = useState(null); // null | 'reopen' | 'delete'

  const openCorrectionModal = (order) => {
    setCorrectingOrder(order);
    const currentMethod = String(order.paymentMethod || 'TUNAI').toUpperCase() === 'QRIS' ? 'QRIS' : 'TUNAI';
    setCorrectMethod(currentMethod);
    setCorrectCash(
      currentMethod === 'TUNAI'
        ? String(order.cashGiven ?? order.total ?? '')
        : String(order.total ?? '')
    );
    setCorrectActionStep(null);
  };

  const closeCorrectionModal = () => {
    setCorrectingOrder(null);
    setCorrectActionStep(null);
  };

  const handleSavePaymentCorrection = () => {
    if (!correctingOrder) return;
    if (correctMethod === 'TUNAI') {
      const parsedCash = parseInt(correctCash, 10);
      const finalCash = Number.isFinite(parsedCash) && parsedCash >= correctingOrder.total
        ? parsedCash
        : correctingOrder.total;
      updatePaidOrderPayment(correctingOrder.id, {
        paymentMethod: 'TUNAI',
        cashReceived: finalCash,
        change: Math.max(0, finalCash - correctingOrder.total)
      });
    } else {
      updatePaidOrderPayment(correctingOrder.id, { paymentMethod: 'QRIS' });
    }
    closeCorrectionModal();
  };

  const handleConfirmReopenPaid = () => {
    if (!correctingOrder) return;
    reopenPaidOrder(correctingOrder.id);
    closeCorrectionModal();
  };

  const handleConfirmDeletePaid = () => {
    if (!correctingOrder) return;
    deletePaidOrder(correctingOrder.id);
    closeCorrectionModal();
  };

  // Accordion state untuk Tab Riwayat Lunas (PAID)
  // Default: Hari ini otomatis terbuka, tanggal sebelumnya tertutup
  const todayKey = getLocalDate();
  const [expandedDates, setExpandedDates] = useState(() => ({
    [todayKey]: true
  }));

  const toggleDateAccordion = (rawDate) => {
    setExpandedDates(prev => ({
      ...prev,
      [rawDate]: !prev[rawDate]
    }));
  };

  // QRIS upload ref & Dynamic QRIS state
  const qrisFileInputRef = useRef(null);
  const [dynamicQrisUrl, setDynamicQrisUrl] = useState('');
  const [showOriginalQris, setShowOriginalQris] = useState(false);
  const [payTimeWib, setPayTimeWib] = useState('');
  const [qrisShareBusy, setQrisShareBusy] = useState(false);
  const [qrisShareFeedback, setQrisShareFeedback] = useState('');

  const showQrisToast = (msg) => {
    setQrisShareFeedback(msg);
    setTimeout(() => setQrisShareFeedback(''), 4000);
  };

  const buildCurrentQrisCard = async () => {
    if (!selectedOrder) return null;
    const isDynamic = Boolean(
      storeSettings?.qrisPayload && selectedOrder.total > 0 && dynamicQrisUrl && !showOriginalQris
    );
    const qrImageSrc = isDynamic ? dynamicQrisUrl : qrisImage;
    if (!qrImageSrc) return null;

    const blob = await generateQrisShareCardBlob({
      storeName: storeSettings?.name || 'KokiKasir',
      customerName: selectedOrder.customerName,
      totalAmount: selectedOrder.total,
      qrImageSrc,
      isDynamic,
      merchantName: storeSettings?.qrisMerchantName || ''
    });
    return { blob, isDynamic };
  };

  const copyBlobToClipboard = async (blob) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      throw new Error('Salin gambar tidak didukung di browser ini.');
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  };

  // Share QRIS ke WA (Web Share API dengan file di HP/PWA; salin clipboard + wa.me di desktop)
  const handleShareQrisToWa = async () => {
    if (!selectedOrder || qrisShareBusy) return;
    setQrisShareBusy(true);
    setQrisShareFeedback('');
    try {
      const built = await buildCurrentQrisCard();
      if (!built) return;

      const storeName = storeSettings?.name || 'KokiKasir';
      const totalFormatted = selectedOrder.total.toLocaleString('id-ID');
      const shareText = `Halo ${selectedOrder.customerName}, berikut QRIS pembayaran ${storeName} sebesar Rp ${totalFormatted}. Terima kasih!`;
      const file = new File([built.blob], 'qris-pembayaran.png', { type: 'image/png' });

      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: `QRIS ${storeName}`,
            text: shareText,
            files: [file]
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }

      // Fallback desktop: salin gambar ke clipboard + buka WhatsApp
      try {
        await copyBlobToClipboard(built.blob);
        showQrisToast('Gambar disalin! Tinggal Paste (Ctrl+V) di WhatsApp');
      } catch {
        showQrisToast('Membuka WhatsApp dengan rincian nominal...');
      }
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
    } catch (err) {
      logError({
        message: `Gagal membagikan QRIS: ${err?.message || err}`,
        stack: err?.stack,
        route: 'qris-share'
      });
      showQrisToast('Gagal menyiapkan gambar QRIS.');
    } finally {
      setQrisShareBusy(false);
    }
  };

  // Salin kartu QRIS langsung ke clipboard
  const handleCopyQrisImage = async () => {
    if (!selectedOrder || qrisShareBusy) return;
    setQrisShareBusy(true);
    setQrisShareFeedback('');
    try {
      const built = await buildCurrentQrisCard();
      if (!built) return;
      await copyBlobToClipboard(built.blob);
      showQrisToast('QRIS tersalin! Tinggal Paste di WA.');
    } catch (err) {
      logError({
        message: `Gagal menyalin QRIS: ${err?.message || err}`,
        stack: err?.stack,
        route: 'qris-copy'
      });
      showQrisToast('Browser ini belum mendukung salin gambar langsung.');
    } finally {
      setQrisShareBusy(false);
    }
  };

  // Generate QRIS dinamis setiap kali modal bayar QRIS terbuka untuk pesanan aktif
  useEffect(() => {
    if (!showPayModal || paymentMethod !== 'QRIS') {
      return;
    }

    setPayTimeWib(getWIBTimeString());
    const timer = setInterval(() => setPayTimeWib(getWIBTimeString()), 15000);

    const staticPayload = storeSettings?.qrisPayload;
    const total = selectedOrder?.total || 0;

    if (!staticPayload || total <= 0) {
      setDynamicQrisUrl('');
      return () => clearInterval(timer);
    }

    let cancelled = false;
    (async () => {
      try {
        const dynamicPayload = generateDynamicQrisPayload(staticPayload, total);
        const dataUrl = await renderQrisToDataUrl(dynamicPayload);
        if (!cancelled) setDynamicQrisUrl(dataUrl);
      } catch (err) {
        logError({
          message: `Gagal membuat QRIS dinamis: ${err?.message || err}`,
          stack: err?.stack,
          route: 'dashboard-qris'
        });
        if (!cancelled) setDynamicQrisUrl('');
      }
    })();

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [showPayModal, paymentMethod, storeSettings?.qrisPayload, selectedOrder?.total]);

  // Reset toggle gambar asli saat ganti pesanan / buka modal bayar
  useEffect(() => {
    if (showPayModal) setShowOriginalQris(false);
  }, [showPayModal, selectedOrder?.id]);

  // 1. Filter UNPAID Orders (semua tagihan terbuka, urutkan jam lama ke baru per tanggal)
  const unpaidOrders = orders
    .filter(o => o.status === 'UNPAID')
    .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  const unpaidGroups = groupOrdersByDate(unpaidOrders);

  // 2. Filter PAID Orders (30 HARI TERAKHIR berdasarkan waktu lokal WIB, terbaru ke terlama)
  const paidOrders = sortOrdersNewestFirst(
    orders
      .filter(o => o.status === 'PAID')
      .filter(o => isWithinLast30Days(o.date || todayKey))
  );
  const paidGroups = groupOrdersByDate(paidOrders);

  // Fast Cash calculations
  const numCashGiven = parseInt(cashGiven) || 0;
  const changeAmount = Math.max(0, numCashGiven - (selectedOrder?.total || 0));

  // Handler: Update Order (Redirect back to Home to inject items)
  const handleUpdateOrder = (order) => {
    const itemMap = {};
    order.items.forEach(item => {
      itemMap[item.id] = {
        quantity: item.quantity,
        notes: item.notes || '',
        name: item.name,
        price: item.price
      };
    });

    setDraftOrder({
      customerName: order.customerName,
      orderType: order.orderType || 'Makan Sini',
      items: itemMap,
      editingOrderId: order.id
    });

    setSelectedOrder(null);
    setActiveNav('home');
  };

  // Handler: Void Bill
  const handleVoidOrder = () => {
    if (!selectedOrder) return;
    setOrders(prev => prev.filter(o => o.id !== selectedOrder.id));
    setShowVoidConfirm(false);
    setSelectedOrder(null);
  };

  // Cetak lewat browser dengan CSS struk 58mm (aktif hanya selama proses cetak)
  const printViaBrowser = (onDone) => {
    document.body.classList.add('receipt-printing');
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('receipt-printing');
      window.removeEventListener('afterprint', cleanup);
      if (typeof onDone === 'function') onDone();
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  };

  // Trigger window.print() setelah elemen #receipt-print off-screen ter-render (Auto-Print mode browser)
  useEffect(() => {
    if (!silentPrintOrder) return;
    const rafId = requestAnimationFrame(() => {
      printViaBrowser(() => setSilentPrintOrder(null));
    });
    return () => cancelAnimationFrame(rafId);
  }, [silentPrintOrder]);

  // Handler terpadu cetak nota berdasarkan mode printer di Pengaturan
  const handlePrintReceipt = async (order, { isAutoPrint = false } = {}) => {
    if (!order) return;
    setPrintNotice('');

    if (storeSettings?.printerMode === 'bluetooth') {
      if (!isPrinterConnected()) {
        if (isAutoPrint) {
          setCompletedOrder(order);
          setPrintNotice('Printer Bluetooth belum terhubung. Silakan cetak manual atau hubungkan printer di menu Pengaturan.');
          setShowReceiptModal(true);
        } else {
          setPrintNotice('Printer Bluetooth belum terhubung. Mencetak lewat browser. Hubungkan printer di menu Pengaturan.');
          printViaBrowser();
        }
        return;
      }
      try {
        await printReceipt(order, storeSettings);
      } catch {
        if (isAutoPrint) {
          setCompletedOrder(order);
          setPrintNotice('Printer Bluetooth tidak merespons. Silakan cetak manual atau periksa koneksi printer.');
          setShowReceiptModal(true);
        } else {
          setPrintNotice('Printer Bluetooth tidak merespons. Mencetak lewat browser.');
          printViaBrowser();
        }
      }
      return;
    }

    // Mode 'browser' (Auto-Print tanpa modal) vs cetak manual dari modal
    if (isAutoPrint) {
      setSilentPrintOrder(order);
      return;
    }

    printViaBrowser();
  };

  // Handler: Confirm Payment
  const handleConfirmPayment = () => {
    if (!selectedOrder) return;
    const now = new Date();
    const paidTimeString = getWIBTimeString(now);

    const paidRecord = {
      ...selectedOrder,
      status: 'PAID',
      paymentMethod: paymentMethod,
      cashGiven: paymentMethod === 'TUNAI' ? numCashGiven : selectedOrder.total,
      change: paymentMethod === 'TUNAI' ? changeAmount : 0,
      paidAt: paidTimeString,
      paidTimestamp: now.getTime(),
      date: selectedOrder.date || getLocalDate()
    };

    setOrders(prev => prev.map(o => o.id === selectedOrder.id ? paidRecord : o));
    setShowPayModal(false);
    setSelectedOrder(null);
    setPrintNotice('');

    const shouldAutoPrint = Boolean(
      storeSettings?.autoPrint && storeSettings?.printerMode && storeSettings.printerMode !== 'none'
    );

    if (shouldAutoPrint) {
      // Lewati modal Struk Digital dan langsung cetak satu kali
      setShowReceiptModal(false);
      handlePrintReceipt(paidRecord, { isAutoPrint: true });
    } else {
      setCompletedOrder(paidRecord);
      setShowReceiptModal(true);
    }
  };

  // Handler: Upload QRIS Image (kompres + baca otomatis menjadi QRIS dinamis)
  const handleQRISFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setShowOriginalQris(false);
    await saveQrisFromFile(file);
  };

  // Order type badge visual helper
  const getOrderTypeBadge = (type) => {
    switch (type) {
      case 'Makan Sini':
        return (
          <span className="px-2.5 py-0.5 sm:py-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1 bg-emerald-100/80 text-emerald-800">
            <Utensils className="w-3 h-3" />
            <span>Makan Sini</span>
          </span>
        );
      case 'Bungkus':
        return (
          <span className="px-2.5 py-0.5 sm:py-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1 bg-amber-100 text-amber-800">
            <ShoppingBag className="w-3 h-3" />
            <span>Bungkus</span>
          </span>
        );
      case 'Pesan Antar':
        return (
          <span className="px-2.5 py-0.5 sm:py-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1 bg-teal-100 text-teal-800">
            <Truck className="w-3 h-3" />
            <span>Pesan Antar</span>
          </span>
        );
      case 'Pesan Dulu':
        return (
          <span className="px-2.5 py-0.5 sm:py-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1 bg-teal-100 text-teal-800">
            <Clock className="w-3 h-3" />
            <span>Pesan Dulu</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-xl text-xs font-bold bg-stone-100 text-stone-700">
            {type}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* 2-Tab Navigation (UNPAID vs HISTORY PAID) + One-Tap Bluetooth Reconnect */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-white/90 p-1.5 rounded-2xl border border-emerald-100 shadow-xs max-w-md w-full sm:w-auto flex-1">
          <button
            onClick={() => setActiveTab('unpaid')}
            className={`flex-1 py-2.5 px-3 sm:px-4 rounded-xl font-bold text-xs sm:text-sm transition-all duration-200 flex items-center justify-center gap-2 ${activeTab === 'unpaid'
              ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/25'
              : 'text-emerald-900/70 hover:bg-emerald-50'
              }`}
          >
            <span>Tagihan Terbuka</span>
            {unpaidOrders.length > 0 && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${activeTab === 'unpaid' ? 'bg-white text-emerald-700' : 'bg-amber-100 text-amber-800'
                }`}>
                {unpaidOrders.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`flex-1 py-2.5 px-3 sm:px-4 rounded-xl font-bold text-xs sm:text-sm transition-all duration-200 flex items-center justify-center gap-2 ${activeTab === 'history'
              ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/25'
              : 'text-emerald-900/70 hover:bg-emerald-50'
              }`}
          >
            <span>Riwayat Lunas</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${activeTab === 'history' ? 'bg-white text-emerald-700' : 'bg-emerald-100 text-emerald-800'
              }`}>
              {paidOrders.length}
            </span>
          </button>
        </div>

        {/* Tombol 1-tap Sambungkan Printer (hanya saat mode Bluetooth dan belum terhubung) */}
        {storeSettings?.printerMode === 'bluetooth' && isBluetoothSupported() && !printerStatus.connected && !printerStatus.connecting && (
          <button
            type="button"
            onClick={handleQuickConnectPrinter}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold shadow-xs active:scale-95 transition-all"
          >
            <Bluetooth className="w-3.5 h-3.5 text-emerald-600" />
            <span>Sambungkan Printer</span>
          </button>
        )}
      </div>

      {/* Tab 1: UNPAID Orders Grouped by Date */}
      {activeTab === 'unpaid' && (
        <div className="space-y-5">
          {unpaidGroups.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-emerald-200 p-8 shadow-xs">
              <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <CheckCircle className="w-8 h-8" />
              </div>
              <h3 className="font-extrabold text-emerald-950 text-lg mb-1">
                Tidak Ada Tagihan Terbuka
              </h3>
              <p className="text-xs text-emerald-700/70 max-w-sm mx-auto mb-4">
                Semua pesanan saat ini sudah selesai dibayar. Buka tab "Buat Pesanan" untuk melayani pelanggan baru.
              </p>
              <button
                onClick={() => setActiveNav('home')}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 text-white font-bold text-xs hover:bg-emerald-600 shadow-sm shadow-emerald-500/20"
              >
                + Buat Pesanan Baru
              </button>
            </div>
          ) : (
            unpaidGroups.map(group => (
              <div
                key={group.rawDate}
                className="bg-white rounded-3xl p-4 sm:p-5 border border-emerald-100 shadow-sm shadow-emerald-100/50"
              >
                {/* Header Tanggal (DD-MM-YYYY) */}
                <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-emerald-100/80">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-5 h-5 text-emerald-600" />
                    <h4 className="text-lg font-bold text-emerald-800 tracking-tight">
                      {group.formattedDate}
                    </h4>
                    {isTodayDate(group.rawDate) && (
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                        Hari Ini
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-100">
                    {group.orders.length} Tagihan
                  </span>
                </div>

                {/* Scrollable DIV per Tanggal */}
                <div className="max-h-80 overflow-y-auto pr-2 flex flex-col gap-3">
                  {group.orders.map(order => (
                    <div
                      key={order.id}
                      onClick={() => {
                        setSelectedOrder(order);
                        setCashGiven(order.total.toString());
                      }}
                      className="p-4 rounded-2xl bg-emerald-50/40 hover:bg-emerald-50/80 border border-emerald-100/90 hover:border-emerald-300 transition-all cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-semibold text-emerald-600">
                            {order.id}
                          </span>
                          <span className="text-stone-300">•</span>
                          <div className="flex items-center gap-1 text-xs text-stone-500">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{order.createdAt} WIB</span>
                          </div>
                          {getOrderTypeBadge(order.orderType)}
                        </div>

                        <h4 className="font-extrabold text-emerald-950 text-base leading-tight group-hover:text-emerald-700 transition-colors">
                          {order.customerName}
                        </h4>

                        {/* Rincian menu ringkas */}
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs text-emerald-900/80">
                          {order.items.map((item, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 border border-emerald-100 text-[11px]"
                            >
                              <span className="font-bold text-emerald-700">{item.quantity}x</span>
                              <span className="truncate max-w-[120px]">{item.name}</span>
                              {item.notes && <span className="text-amber-700 font-medium">({item.notes})</span>}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Total & Action Arrow */}
                      <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 pt-2 sm:pt-0 border-emerald-100">
                        <div className="text-[11px] text-stone-500 font-semibold sm:text-right">
                          Total Tagihan
                        </div>
                        <div className="text-lg font-black text-emerald-700">
                          Rp {order.total.toLocaleString('id-ID')}
                        </div>
                        <span className="text-[11px] text-emerald-600 font-bold group-hover:underline flex items-center gap-0.5 mt-0.5">
                          <span>Kelola / Bayar</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: HISTORY (PAID) Orders Grouped by Date dengan SISTEM ACCORDION */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {/* Banner Informasi Rentang 30 Hari Terakhir */}
          <div className="flex items-center justify-between px-4 py-2.5 bg-emerald-50/70 border border-emerald-100 rounded-2xl text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>
                Menampilkan riwayat lunas <strong>30 hari terakhir</strong>. Data arsip lengkap & ekspor Excel tersedia di halaman <strong>Laporan</strong>.
              </span>
            </div>
          </div>

          {paidGroups.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 text-center border border-emerald-100 text-stone-500 text-xs">
              Belum ada riwayat pesanan yang lunas dalam 30 hari terakhir.
            </div>
          ) : (
            paidGroups.map(group => {
              const isExpanded = !!expandedDates[group.rawDate];
              const groupTotalRevenue = group.orders.reduce((acc, o) => acc + (o.total || 0), 0);

              return (
                <div
                  key={group.rawDate}
                  className="bg-white rounded-3xl border border-emerald-100/90 shadow-sm shadow-emerald-100/40 overflow-hidden transition-all duration-200"
                >
                  {/* Header Tanggal (DD-MM-YYYY) berbentuk Bar Kotak yang Rapi & Clickable */}
                  <div
                    onClick={() => toggleDateAccordion(group.rawDate)}
                    className="w-full flex items-center justify-between p-4 sm:p-5 hover:bg-emerald-50/50 cursor-pointer select-none transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-2xl flex items-center justify-center transition-colors ${isExpanded ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/30' : 'bg-emerald-100 text-emerald-700'
                        }`}>
                        <Calendar className="w-4 h-4" />
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-base sm:text-lg font-bold text-emerald-950">
                            {group.formattedDate}
                          </h4>
                          {isTodayDate(group.rawDate) && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                              Hari Ini
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 font-medium mt-0.5">
                          {group.orders.length} Transaksi Selesai • Total: <strong className="text-emerald-700">Rp {groupTotalRevenue.toLocaleString('id-ID')}</strong>
                        </p>
                      </div>
                    </div>

                    {/* Chevron Icon (Buka / Tutup) */}
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-transform duration-200 ${isExpanded ? 'bg-emerald-100 text-emerald-800 rotate-180' : 'bg-stone-100 text-stone-600'
                        }`}>
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </div>
                  </div>

                  {/* Expandable DIV Berisi Daftar Transaksi pada Tanggal Tersebut */}
                  {isExpanded && (
                    <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-1 border-t border-emerald-50 animate-fade-in">
                      <div className="max-h-80 overflow-y-auto pr-2 flex flex-col gap-2.5">
                        {group.orders.map(order => (
                          <div
                            key={order.id}
                            onClick={() => {
                              setCompletedOrder(order);
                              setShowReceiptModal(true);
                            }}
                            className="py-3 px-3.5 rounded-2xl bg-stone-50/80 hover:bg-emerald-50/70 border border-stone-200/70 hover:border-emerald-200 transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-xs flex-shrink-0">
                                PAID
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="font-bold text-emerald-950 text-sm truncate">{order.customerName}</h4>
                                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-white border border-stone-200 font-semibold text-stone-600">
                                    {order.orderType}
                                  </span>
                                </div>
                                <p className="text-[11px] text-stone-500 mt-0.5">
                                  Jam {order.paidAt || order.createdAt} • {order.paymentMethod || 'TUNAI'} • {order.items.length} Menu
                                </p>
                              </div>
                            </div>

                            <div className="text-right flex-shrink-0 flex flex-col items-end gap-1">
                              <div className="font-extrabold text-emerald-700 text-sm">
                                Rp {order.total.toLocaleString('id-ID')}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCorrectionModal(order);
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 text-[10px] font-bold text-stone-600 hover:text-amber-800 inline-flex items-center gap-1 transition-colors"
                                >
                                  <Pencil className="w-2.5 h-2.5" />
                                  <span>Koreksi</span>
                                </button>
                                <span className="text-[10px] text-emerald-600 font-bold group-hover:underline">
                                  Lihat Struk
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MODAL 1: Detail Order & Action (3 Buttons: Tambah Pesanan, Batalkan/Void, Bayar) */}
      {selectedOrder && !showPayModal && !showVoidConfirm && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-emerald-100 animate-fade-in space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-emerald-100">
              <div>
                <span className="text-xs font-bold text-emerald-600">{selectedOrder.id}</span>
                <h3 className="text-xl font-black text-emerald-950">{selectedOrder.customerName}</h3>
                <span className="text-xs text-stone-500">
                  {selectedOrder.orderType} • Tanggal {formatDateToDDMMYYYY(selectedOrder.date)} Jam {selectedOrder.createdAt} WIB
                </span>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 flex items-center justify-center hover:bg-stone-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Items Breakdown with Notes */}
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {selectedOrder.items.map((item, idx) => (
                <div key={idx} className="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-100 flex items-start justify-between">
                  <div>
                    <div className="font-bold text-sm text-emerald-950">
                      {item.quantity}x {item.name}
                    </div>
                    {item.notes && (
                      <div className="text-xs text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md inline-block mt-1 font-medium">
                        Catatan: {item.notes}
                      </div>
                    )}
                  </div>
                  <div className="font-extrabold text-sm text-emerald-800">
                    Rp {item.subtotal.toLocaleString('id-ID')}
                  </div>
                </div>
              ))}
            </div>

            {/* Ongkir & Total */}
            <div className="pt-3 border-t border-emerald-100 space-y-1.5">
              {Number(selectedOrder.deliveryFee) > 0 && (
                <div className="flex items-center justify-between text-xs font-bold text-teal-800">
                  <span>Ongkir ({selectedOrder.orderType}):</span>
                  <span>Rp {Number(selectedOrder.deliveryFee).toLocaleString('id-ID')}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-stone-600">Total Tagihan:</span>
                <span className="text-2xl font-black text-emerald-700">
                  Rp {selectedOrder.total.toLocaleString('id-ID')}
                </span>
              </div>
            </div>

            {/* 3 Main Action Buttons as mandated by CONTEXT.md */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
              {/* 1. Tambah Pesanan (Update Order) */}
              <button
                onClick={() => handleUpdateOrder(selectedOrder)}
                className="py-3 px-3 rounded-2xl bg-emerald-100 text-emerald-900 font-bold text-xs hover:bg-emerald-200/80 transition-all flex items-center justify-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4 text-emerald-700" />
                <span>Tambah Menu</span>
              </button>

              {/* 2. Batalkan Tagihan (Void) */}
              <button
                onClick={() => setShowVoidConfirm(true)}
                className="py-3 px-3 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs hover:bg-rose-100 transition-all flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>Batalkan</span>
              </button>

              {/* 3. Bayar (Checkout) */}
              <button
                onClick={() => setShowPayModal(true)}
                className="py-3 px-3 rounded-2xl bg-emerald-500 text-white font-black text-xs hover:bg-emerald-600 shadow-md shadow-emerald-500/25 transition-all flex items-center justify-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                <span>Bayar Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POP-UP KONFIRMASI VOID (Warna Merah Soft / bg-rose-500 sesuai spek) */}
      {showVoidConfirm && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-rose-100 text-center animate-fade-in space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-lg font-black text-rose-950">Batalkan Tagihan Ini?</h4>
              <p className="text-xs text-stone-600 mt-1">
                Pesanan atas nama <strong>{selectedOrder?.customerName}</strong> akan dihapus permanen dari sistem.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setShowVoidConfirm(false)}
                className="py-2.5 rounded-xl bg-stone-100 text-stone-700 font-bold text-xs hover:bg-stone-200"
              >
                Kembali
              </button>
              <button
                onClick={handleVoidOrder}
                className="py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-xs shadow-md shadow-rose-500/20"
              >
                Ya, Batalkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PROSES BAYAR (QRIS Dinamis/Statis & TUNAI Cepat) */}
      {showPayModal && selectedOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl border border-emerald-100 animate-fade-in space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-emerald-100">
              <div>
                <h3 className="text-lg font-black text-emerald-950">Pembayaran Kasir</h3>
                <p className="text-xs text-stone-500">
                  Pelanggan: <strong className="text-emerald-900">{selectedOrder.customerName}</strong> ({selectedOrder.orderType})
                </p>
              </div>
              <button
                onClick={() => setShowPayModal(false)}
                className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 flex items-center justify-center hover:bg-stone-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Total tagihan highlight */}
            <div className="text-center p-4 rounded-2xl bg-emerald-50 border border-emerald-100">
              <span className="text-xs font-semibold text-emerald-800">Total yang harus dibayar:</span>
              <div className="text-3xl font-black text-emerald-700 mt-0.5">
                Rp {selectedOrder.total.toLocaleString('id-ID')}
              </div>
            </div>

            {/* Payment Method Switcher */}
            <div>
              <label className="block text-xs font-bold text-emerald-950 mb-2">Pilih Metode Pembayaran:</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('QRIS')}
                  className={`py-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 border transition-all ${paymentMethod === 'QRIS'
                    ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm shadow-emerald-500/25'
                    : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                    }`}
                >
                  <CreditCard className="w-4 h-4" />
                  <span>QRIS (Digital)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod('TUNAI')}
                  className={`py-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 border transition-all ${paymentMethod === 'TUNAI'
                    ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm shadow-emerald-500/25'
                    : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                    }`}
                >
                  <Banknote className="w-4 h-4" />
                  <span>TUNAI (Cash)</span>
                </button>
              </div>
            </div>

            {/* QRIS View (Dinamis otomatis jika terbaca, fallback ke gambar QRIS statis) */}
            {paymentMethod === 'QRIS' && (
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 text-center space-y-3 animate-fade-in">
                {/* Hidden File Input */}
                <input
                  type="file"
                  ref={qrisFileInputRef}
                  accept="image/*"
                  onChange={handleQRISFileChange}
                  className="hidden"
                />

                {storeSettings?.qrisPayload && selectedOrder.total > 0 && dynamicQrisUrl && !showOriginalQris ? (
                  <div className="space-y-2.5">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span>QRIS Dinamis</span>
                    </div>

                    <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-xs inline-block mx-auto">
                      <img
                        src={dynamicQrisUrl}
                        alt="QRIS Dinamis"
                        className="w-52 h-52 sm:w-56 sm:h-56 object-contain mx-auto"
                      />
                    </div>

                    <div className="space-y-0.5">
                      {storeSettings.qrisMerchantName && (
                        <div className="text-xs font-extrabold text-emerald-950 uppercase tracking-tight">
                          {storeSettings.qrisMerchantName}
                          {storeSettings.qrisMerchantCity ? ` • ${storeSettings.qrisMerchantCity}` : ''}
                        </div>
                      )}
                      <div className="text-xl font-black text-emerald-700">
                        Rp {selectedOrder.total.toLocaleString('id-ID')}
                      </div>
                      <p className="text-[11px] text-emerald-700/80 font-medium">
                        Nominal terisi otomatis saat pembeli scan.
                      </p>
                    </div>

                    {qrisImage && (
                      <button
                        type="button"
                        onClick={() => setShowOriginalQris(true)}
                        className="text-[11px] font-bold text-stone-500 hover:text-emerald-700 underline underline-offset-2"
                      >
                        Tampilkan gambar QRIS asli
                      </button>
                    )}

                    <div className="flex justify-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={qrisDecoding}
                        onClick={() => qrisFileInputRef.current?.click()}
                        className="text-xs px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{qrisDecoding ? 'Memproses...' : 'Ganti QRIS'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={clearQris}
                        className="text-xs px-3 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 font-bold shadow-xs"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ) : qrisImage ? (
                  <div className="space-y-2.5">
                    <div className="max-w-[220px] max-h-[220px] mx-auto bg-white p-2.5 rounded-2xl shadow-sm border border-emerald-200 overflow-hidden flex items-center justify-center">
                      <img
                        src={qrisImage}
                        alt="QRIS Toko"
                        className="w-full h-full object-contain rounded-xl"
                      />
                    </div>

                    {storeSettings?.qrisPayload ? (
                      <button
                        type="button"
                        onClick={() => setShowOriginalQris(false)}
                        className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline underline-offset-2"
                      >
                        Kembali ke QRIS Dinamis
                      </button>
                    ) : (
                      <QrisStatusBadge />
                    )}

                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        disabled={qrisDecoding}
                        onClick={() => qrisFileInputRef.current?.click()}
                        className="text-xs px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{qrisDecoding ? 'Memproses...' : 'Ganti QRIS'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={clearQris}
                        className="text-xs px-3 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 font-bold shadow-xs"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="py-4 px-2 space-y-2">
                    <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-2">
                      <CreditCard className="w-8 h-8" />
                    </div>
                    <div className="font-extrabold text-sm text-stone-800">
                      Belum Ada Gambar QRIS Toko
                    </div>
                    <p className="text-xs text-stone-500 max-w-xs mx-auto">
                      Foto atau unggah QRIS toko Anda agar nominal pesanan bisa terisi otomatis saat pembeli scan.
                    </p>
                    <button
                      type="button"
                      disabled={qrisDecoding}
                      onClick={() => qrisFileInputRef.current?.click()}
                      className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-xs inline-flex items-center gap-2 shadow-sm shadow-emerald-500/20"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{qrisDecoding ? 'Memproses...' : 'Foto / Upload QRIS Toko'}</span>
                    </button>
                  </div>
                )}

                {(dynamicQrisUrl || qrisImage) && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={qrisShareBusy}
                        onClick={handleShareQrisToWa}
                        className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-emerald-500/20 active:scale-95 transition-all"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>{qrisShareBusy ? 'Menyiapkan...' : 'Share ke WA'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={qrisShareBusy}
                        onClick={handleCopyQrisImage}
                        className="py-2.5 px-3 rounded-xl bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-800 border border-stone-200 font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all"
                      >
                        <Copy className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Salin Gambar</span>
                      </button>
                    </div>
                    {qrisShareFeedback && (
                      <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5">
                        {qrisShareFeedback}
                      </p>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-stone-500">
                  Pelanggan scan QRIS menggunakan GoPay, OVO, DANA, ShopeePay, BCA, BRI, Mandiri, dll.
                </p>
              </div>
            )}

            {/* TUNAI View (Fitur Tunai Cepat: Uang Diterima, Kembalian, Tombol Cepat) */}
            {paymentMethod === 'TUNAI' && (
              <div className="space-y-3 animate-fade-in">
                <div>
                  <label className="block text-xs font-bold text-emerald-950 mb-1">
                    Uang Diterima (Rp):
                  </label>
                  <input
                    type="number"
                    value={cashGiven}
                    onChange={(e) => setCashGiven(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl bg-emerald-50 text-emerald-950 font-black text-xl border border-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    placeholder="0"
                  />
                </div>

                {/* 3 Tombol Nominal Cepat: Uang Pas, 50.000, 100.000 */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setCashGiven(selectedOrder.total.toString())}
                    className="py-2 px-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs"
                  >
                    Uang Pas
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashGiven('50000')}
                    className="py-2 px-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs"
                  >
                    50.000
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashGiven('100000')}
                    className="py-2 px-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs"
                  >
                    100.000
                  </button>
                </div>

                {/* Real-time Kembalian */}
                <div className="p-3.5 rounded-2xl bg-emerald-100/60 border border-emerald-200/80 flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-900">Kembalian:</span>
                  <span className="text-xl font-black text-emerald-800">
                    Rp {changeAmount.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>
            )}

            {/* Pengingat verifikasi QRIS sebelum Konfirmasi Lunas */}
            {paymentMethod === 'QRIS' && (qrisImage || storeSettings?.qrisPayload) && (
              <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 text-emerald-900 text-[11px] flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-extrabold text-emerald-800">{payTimeWib || getWIBTimeString()} WIB</span>
                  {' — '}
                  Pastikan layar pembeli menampilkan status <strong>Berhasil</strong> dengan nominal yang sama sebelum konfirmasi.
                </div>
              </div>
            )}

            {/* Selesai Bayar Button */}
            <button
              onClick={handleConfirmPayment}
              disabled={paymentMethod === 'TUNAI' && numCashGiven < selectedOrder.total}
              className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white font-black text-base shadow-lg shadow-emerald-500/25 transition-all"
            >
              {paymentMethod === 'QRIS' ? 'Konfirmasi Lunas' : 'Konfirmasi & Cetak Struk'}
            </button>
          </div>
        </div>
      )}

      {/* STRUK DIGITAL (Digital Receipt Popup with Dynamic Store Settings) */}
      {showReceiptModal && completedOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-stone-200 animate-fade-in space-y-4">
            {/* Receipt Paper Styling */}
            <div id="receipt-print" className="border border-stone-200 rounded-2xl p-4 bg-stone-50/50 font-mono text-xs text-stone-800 space-y-3">
              {/* Logo & Header Dinamis Berdasarkan storeSettings */}
              <div className="text-center pb-2 border-b border-dashed border-stone-300">
                <div className="flex justify-center mb-1.5">
                  {storeSettings?.logo ? (
                    <img
                      src={storeSettings.logo}
                      alt="Logo Toko"
                      className="max-h-14 max-w-[140px] mx-auto bg-transparent border-0 rounded-none shadow-none p-0 object-contain mix-blend-multiply"
                    />
                  ) : (
                    <Logo size="sm" showText={false} />
                  )}
                </div>
                <h4 className="font-extrabold text-sm text-stone-900 tracking-tight uppercase">
                  {storeSettings?.name || 'KokiKasir'}
                </h4>
                {storeSettings?.phone && (
                  <p className="text-[10px] text-stone-600 font-semibold">{storeSettings.phone}</p>
                )}
                {storeSettings?.hours && (
                  <p className="text-[9px] text-stone-400">{storeSettings.hours}</p>
                )}
                <div className="text-[10px] text-stone-400 mt-1">
                  {completedOrder.id} • {formatDateToDDMMYYYY(completedOrder.date)} {completedOrder.paidAt || completedOrder.createdAt}
                </div>
              </div>

              {/* Customer, Type & Cashier */}
              <div className="text-[11px] pb-2 border-b border-dashed border-stone-300">
                <div>Pelanggan: <span className="font-bold">{completedOrder.customerName}</span></div>
                <div>Tipe: <span className="font-bold">{completedOrder.orderType}</span></div>
                {storeSettings?.cashierName?.trim() && (
                  <div>Kasir: <span className="font-bold">{storeSettings.cashierName.trim()}</span></div>
                )}
              </div>

              {/* Items */}
              <div className="space-y-1.5 pb-2 border-b border-dashed border-stone-300 text-[11px]">
                {completedOrder.items.map((it, idx) => (
                  <div key={idx}>
                    <div className="flex justify-between">
                      <span>{it.quantity}x {it.name}</span>
                      <span>Rp {it.subtotal.toLocaleString('id-ID')}</span>
                    </div>
                    {it.notes && (
                      <div className="text-[9px] text-stone-500 italic">*{it.notes}</div>
                    )}
                  </div>
                ))}
              </div>

              {/* Payment Details */}
              <div className="space-y-1 text-[11px] pt-1">
                {Number(completedOrder.deliveryFee) > 0 && (
                  <div className="flex justify-between text-stone-600">
                    <span>Ongkir</span>
                    <span>Rp {Number(completedOrder.deliveryFee).toLocaleString('id-ID')}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-stone-900 text-xs">
                  <span>TOTAL</span>
                  <span>Rp {completedOrder.total.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Metode</span>
                  <span>{completedOrder.paymentMethod}</span>
                </div>
                {completedOrder.paymentMethod === 'TUNAI' && (
                  <>
                    <div className="flex justify-between text-stone-600">
                      <span>Tunai Diterima</span>
                      <span>Rp {completedOrder.cashGiven?.toLocaleString('id-ID')}</span>
                    </div>
                    <div className="flex justify-between text-stone-600">
                      <span>Kembalian</span>
                      <span>Rp {completedOrder.change?.toLocaleString('id-ID')}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Bio / Pesan Penutup Dinamis */}
              <div className="text-center pt-2 text-[10px] text-stone-500 border-t border-dashed border-stone-300 leading-tight">
                {storeSettings?.bio || 'Terima kasih atas kunjungannya!\nSemoga menikmati hidangan koki kami.'}
              </div>
            </div>

            {/* Pemberitahuan cetak (tidak ikut tercetak) */}
            {printNotice && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-semibold print:hidden">
                {printNotice}
              </p>
            )}

            {/* Modal Actions */}
            <div className="flex gap-2 print:hidden">
              <button
                onClick={() => handlePrintReceipt(completedOrder)}
                className="flex-1 py-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Nota</span>
              </button>
              <button
                onClick={() => {
                  setShowReceiptModal(false);
                  setPrintNotice('');
                }}
                className="flex-1 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs shadow-md shadow-emerald-500/25 flex items-center justify-center gap-1.5"
              >
                <CheckCircle className="w-4 h-4" />
                <span>Selesai</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KOREKSI TRANSAKSI (PAID) */}
      {correctingOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-emerald-100 animate-fade-in space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-emerald-100">
              <div>
                <h3 className="text-lg font-black text-emerald-950">Koreksi Transaksi</h3>
                <p className="text-xs text-stone-500">
                  <strong className="text-emerald-900">{correctingOrder.customerName}</strong> • Rp {correctingOrder.total.toLocaleString('id-ID')}
                </p>
              </div>
              <button
                type="button"
                onClick={closeCorrectionModal}
                className="w-8 h-8 rounded-full bg-stone-100 text-stone-500 flex items-center justify-center hover:bg-stone-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Ubah Metode Pembayaran */}
            <div className="space-y-3 p-4 rounded-2xl bg-emerald-50/50 border border-emerald-100">
              <div className="text-xs font-extrabold text-emerald-950">1. Ubah Metode Pembayaran</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectMethod('QRIS')}
                  className={`py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all ${
                    correctMethod === 'QRIS'
                      ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                      : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>QRIS</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCorrectMethod('TUNAI');
                    if (!correctCash) setCorrectCash(String(correctingOrder.total));
                  }}
                  className={`py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all ${
                    correctMethod === 'TUNAI'
                      ? 'bg-emerald-500 text-white border-emerald-500 shadow-xs'
                      : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Tunai</span>
                </button>
              </div>

              {correctMethod === 'TUNAI' && (
                <div>
                  <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                    Uang Diterima (opsional)
                  </label>
                  <input
                    type="number"
                    value={correctCash}
                    onChange={(e) => setCorrectCash(e.target.value)}
                    placeholder={String(correctingOrder.total)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white border border-emerald-200 text-sm font-bold text-emerald-950 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleSavePaymentCorrection}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs shadow-sm shadow-emerald-500/20 active:scale-95 transition-all"
              >
                Simpan Perubahan
              </button>
            </div>

            {/* 2. Kembalikan ke Belum Lunas */}
            <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5">
              {correctActionStep === 'reopen' ? (
                <>
                  <p className="text-xs font-semibold text-stone-700 leading-relaxed">
                    Tagihan <strong>{correctingOrder.customerName}</strong> akan dipindahkan kembali ke tab <strong>Tagihan Terbuka</strong>. Lanjutkan?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCorrectActionStep(null)}
                      className="py-2 rounded-xl bg-white border border-stone-200 text-stone-700 font-bold text-xs"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmReopenPaid}
                      className="py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs"
                    >
                      Ya, Kembalikan
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setCorrectActionStep('reopen')}
                  className="w-full py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-800 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Kembalikan ke Belum Lunas</span>
                </button>
              )}
            </div>

            {/* 3. Hapus Transaksi */}
            <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-2.5">
              {correctActionStep === 'delete' ? (
                <>
                  <p className="text-xs font-semibold text-rose-900 leading-relaxed">
                    Transaksi ini akan dihapus permanen dari riwayat dan laporan penjualan. Lanjutkan?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCorrectActionStep(null)}
                      className="py-2 rounded-xl bg-white border border-stone-200 text-stone-700 font-bold text-xs"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeletePaid}
                      className="py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-xs shadow-sm shadow-rose-500/25"
                    >
                      Ya, Hapus
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setCorrectActionStep('delete')}
                  className="w-full py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-rose-500/20 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Transaksi</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OFF-SCREEN STRUK 58MM (Khusus Auto-Print mode browser tanpa membuka modal) */}
      {!showReceiptModal && silentPrintOrder && (
        <div className="fixed -left-[9999px] top-0 w-[58mm] pointer-events-none print:static">
          <div id="receipt-print" className="p-4 bg-white font-mono text-xs text-stone-800 space-y-3">
            <div className="text-center pb-2 border-b border-dashed border-stone-300">
              <div className="flex justify-center mb-1.5">
                {storeSettings?.logo ? (
                  <img
                    src={storeSettings.logo}
                    alt="Logo Toko"
                    className="max-h-14 max-w-[140px] mx-auto bg-transparent border-0 rounded-none shadow-none p-0 object-contain mix-blend-multiply"
                  />
                ) : (
                  <Logo size="sm" showText={false} />
                )}
              </div>
              <h4 className="font-extrabold text-sm text-stone-900 tracking-tight uppercase">
                {storeSettings?.name || 'KokiKasir'}
              </h4>
              {storeSettings?.phone && (
                <p className="text-[10px] text-stone-600 font-semibold">{storeSettings.phone}</p>
              )}
              {storeSettings?.hours && (
                <p className="text-[9px] text-stone-400">{storeSettings.hours}</p>
              )}
              <div className="text-[10px] text-stone-400 mt-1">
                {silentPrintOrder.id} • {formatDateToDDMMYYYY(silentPrintOrder.date)} {silentPrintOrder.paidAt || silentPrintOrder.createdAt}
              </div>
            </div>

            <div className="text-[11px] pb-2 border-b border-dashed border-stone-300">
              <div>Pelanggan: <span className="font-bold">{silentPrintOrder.customerName}</span></div>
              <div>Tipe: <span className="font-bold">{silentPrintOrder.orderType}</span></div>
              {storeSettings?.cashierName?.trim() && (
                <div>Kasir: <span className="font-bold">{storeSettings.cashierName.trim()}</span></div>
              )}
            </div>

            <div className="space-y-1.5 pb-2 border-b border-dashed border-stone-300 text-[11px]">
              {silentPrintOrder.items.map((it, idx) => (
                <div key={idx}>
                  <div className="flex justify-between">
                    <span>{it.quantity}x {it.name}</span>
                    <span>Rp {it.subtotal.toLocaleString('id-ID')}</span>
                  </div>
                  {it.notes && (
                    <div className="text-[9px] text-stone-500 italic">*{it.notes}</div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1 text-[11px] pt-1">
              {Number(silentPrintOrder.deliveryFee) > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Ongkir</span>
                  <span>Rp {Number(silentPrintOrder.deliveryFee).toLocaleString('id-ID')}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-stone-900 text-xs">
                <span>TOTAL</span>
                <span>Rp {silentPrintOrder.total.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Metode</span>
                <span>{silentPrintOrder.paymentMethod}</span>
              </div>
              {silentPrintOrder.paymentMethod === 'TUNAI' && (
                <>
                  <div className="flex justify-between text-stone-600">
                    <span>Tunai Diterima</span>
                    <span>Rp {silentPrintOrder.cashGiven?.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Kembalian</span>
                    <span>Rp {silentPrintOrder.change?.toLocaleString('id-ID')}</span>
                  </div>
                </>
              )}
            </div>

            <div className="text-center pt-2 text-[10px] text-stone-500 border-t border-dashed border-stone-300 leading-tight">
              {storeSettings?.bio || 'Terima kasih atas kunjungannya!\nSemoga menikmati hidangan koki kami.'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
