import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateSwFn, setUpdateSwFn] = useState<((reloadPage?: boolean) => Promise<void>) | null>(
    null
  );

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisterError() {
        // Silently ignore SW registration failure in restricted sandboxes
      },
    });
    setUpdateSwFn(() => updateSW);
  }, []);

  if (isOnline && !needRefresh) {
    return null;
  }

  return (
    <div className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm">
      {!isOnline && (
        <div className="flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg border border-amber-500">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Đang ngoại tuyến — Dữ liệu bộ nhớ đệm &amp; Lưu tại máy vẫn hoạt động.</span>
        </div>
      )}

      {needRefresh && (
        <div className="flex items-center justify-between gap-2.5 rounded-lg bg-slate-900 px-3.5 py-2.5 text-xs text-white shadow-xl border border-slate-700">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Đã có bản cập nhật ứng dụng mới.</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void updateSwFn?.(true)}
              className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md transition-colors cursor-pointer"
            >
              Cập nhật
            </button>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="p-1 text-slate-400 hover:text-white rounded"
              aria-label="Ẩn thông báo cập nhật"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
