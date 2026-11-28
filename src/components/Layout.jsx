import React, { useState, useEffect, useMemo } from 'react';
import { AlertTriangle, Archive, RefreshCw, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getOldPaidOrders } from '../utils/dateHelper';
import Sidebar from './Sidebar';
import Header from './Header';
import BottomNav from './BottomNav';

export default function Layout({ children }) {
  const { orders, storageUsage, storageWarning, dismissStorageWarning, activeNav, setActiveNav } = useApp();
  const [updateAvailable, setUpdateAvailable] = useState(() => Boolean(window.__KOKIKASIR_SW_WAITING));
  const [maintenanceDismissed, setMaintenanceDismissed] = useState(false);

  const oldPaidCount = useMemo(() => getOldPaidOrders(orders, 150).length, [orders]);
  const showMaintenanceReminder =
    !maintenanceDismissed &&
    activeNav !== 'settings' &&
    (storageUsage.percent >= 80 || (oldPaidCount > 0 && storageUsage.percent >= 70));

  useEffect(() => {
    const onSwUpdate = () => setUpdateAvailable(true);
    window.addEventListener('kokikasir-sw-update', onSwUpdate);
    if (window.__KOKIKASIR_SW_WAITING) setUpdateAvailable(true);
    return () => window.removeEventListener('kokikasir-sw-update', onSwUpdate);
  }, []);

  const handleApplyUpdate = () => {
    if (typeof window.__KOKIKASIR_APPLY_SW_UPDATE === 'function') {
      window.__KOKIKASIR_APPLY_SW_UPDATE();
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="min-h-screen bg-emerald-50 print:bg-white flex flex-col lg:flex-row font-sans text-emerald-950">
      {/* Desktop Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-6 print:pb-0 print:p-0">
        {/* Top Header */}
        <Header />

        {/* Banner pembaruan aplikasi (non-blocking) */}
        {updateAvailable && (
          <div className="mx-3 md:mx-6 lg:mx-8 mt-3 px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs font-bold flex items-center justify-between gap-3 shadow-xs print:hidden">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>Pembaruan aplikasi tersedia</span>
            </div>
            <button
              type="button"
              onClick={handleApplyUpdate}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs shadow-sm shadow-emerald-500/20 active:scale-95 transition-all flex-shrink-0"
            >
              Muat Ulang
            </button>
          </div>
        )}

        {/* Banner pengingat pemeliharaan kapasitas data */}
        {showMaintenanceReminder && (
          <div className="mx-3 md:mx-6 lg:mx-8 mt-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold flex items-center justify-between gap-3 shadow-xs print:hidden">
            <div className="flex items-start gap-2 flex-1">
              <Archive className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                Kapasitas data di perangkat sudah {storageUsage.percent}%.
                {oldPaidCount > 0
                  ? ` Ada ${oldPaidCount} transaksi lunas lebih dari 5 bulan yang bisa diarsipkan & dibersihkan di Pengaturan.`
                  : ' Disarankan backup dan bersihkan data lama di Pengaturan.'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setActiveNav('settings')}
                className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs active:scale-95 transition-all"
              >
                Pengaturan
              </button>
              <button
                type="button"
                onClick={() => setMaintenanceDismissed(true)}
                className="w-7 h-7 rounded-full hover:bg-amber-100 flex items-center justify-center text-amber-800"
                aria-label="Tutup pengingat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Peringatan memori perangkat hampir penuh */}
        {storageWarning && (
          <div className="mx-3 md:mx-6 lg:mx-8 mt-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-start gap-2.5 print:hidden">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed">{storageWarning}</span>
            <button
              type="button"
              onClick={dismissStorageWarning}
              className="w-6 h-6 rounded-full hover:bg-amber-100 flex items-center justify-center flex-shrink-0"
              aria-label="Tutup peringatan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Dynamic Page Body */}
        <main className="flex-1 p-3 md:p-6 lg:p-8 max-w-7xl w-full mx-auto print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      {/* Mobile/Tablet Bottom Navigation Bar */}
      <BottomNav />
    </div>
  );
}
