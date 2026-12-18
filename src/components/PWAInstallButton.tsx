import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Laptop,
  Share,
  Smartphone,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { usePWAInstall, type PWAPlatform } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isInIframe, platform, isInstalling, install } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [selectedTab, setSelectedTab] = useState<PWAPlatform>(platform);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Automatically suppress button when already running in standalone installed PWA mode
  if (isInstalled) {
    return null;
  }

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setSelectedTab(platform);
        setShowGuideModal(true);
      }
      return;
    }
    setSelectedTab(platform);
    setShowGuideModal(true);
  };

  const handleCopyAppUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Clipboard may be blocked in strict sandboxed frames; ignore gracefully
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={isInstalling}
        onClick={() => void handlePrimaryClick()}
        className={`flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
          isInstallable
            ? 'text-blue-800 bg-blue-50 hover:bg-blue-100 border-blue-200'
            : 'text-slate-700 bg-white hover:bg-slate-50 border-slate-200'
        }`}
        title={
          isInstallable
            ? 'Cài đặt Sổ Ngân Hàng Pro thành ứng dụng độc lập trên thiết bị'
            : isIOS
              ? 'Xem hướng dẫn thêm ứng dụng vào Màn hình chính iPhone / iPad'
              : 'Cài đặt ứng dụng web (PWA) lên máy tính hoặc điện thoại'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0 text-blue-700" />
        <span className="hidden md:inline">
          {isInstalling ? 'Đang cài...' : isInstallable ? 'Cài App' : 'Tải App'}
        </span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="Sổ Ngân Hàng Pro"
                  className="w-10 h-10 rounded-xl border border-slate-200 shrink-0 shadow-xs"
                />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Cài đặt Ứng dụng Sổ Ngân Hàng Pro
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Chạy như phần mềm cài sẵn (PWA) · Nhẹ, an toàn, không cần tải bộ cài .exe
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Key PWA benefits */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <Zap className="w-4 h-4 text-blue-700 mb-1" />
                  <div className="text-[11px] font-semibold text-slate-800">Mở 1 chạm</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Ghim ngay trên Desktop &amp; Màn hình chính
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <Laptop className="w-4 h-4 text-emerald-700 mb-1" />
                  <div className="text-[11px] font-semibold text-slate-800">Cửa sổ độc lập</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Rộng rãi, không bị vướng thanh địa chỉ
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <WifiOff className="w-4 h-4 text-amber-700 mb-1" />
                  <div className="text-[11px] font-semibold text-slate-800">Dùng ngoại tuyến</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Mở ứng dụng và đối chiếu cả khi mất mạng
                  </div>
                </div>
              </div>

              {/* Direct install CTA if browser prompt became available */}
              {isInstallable && (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => void install().then((res) => res === 'accepted' && setShowGuideModal(false))}
                  className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Cài đặt ngay lên thiết bị này
                </button>
              )}

              {/* Embedded iframe notice */}
              {isInIframe && !isInstallable && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 space-y-2">
                  <div className="font-semibold">
                    Đang mở trong khung xem trước (Preview)
                  </div>
                  <p className="text-[11px] text-blue-800 leading-relaxed">
                    Trình duyệt chỉ cho phép hiện hộp thoại cài đặt trực tiếp khi mở ứng dụng ở tab riêng. Hãy sao chép đường dẫn ứng dụng và mở trực tiếp trên Chrome, Edge hoặc Safari để cài đặt 1 chạm.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyAppUrl()}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-semibold text-blue-800 bg-white hover:bg-blue-100 border border-blue-300 rounded-md transition-colors cursor-pointer"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Đã sao chép đường dẫn
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Sao chép đường dẫn ứng dụng
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Platform Guide Tabs */}
              <div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSelectedTab('desktop')}
                    className={`flex-1 flex items-center justify-center gap-1.5 h-7 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      selectedTab === 'desktop'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Laptop className="w-3.5 h-3.5" />
                    Máy tính (Chrome / Edge)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTab('ios')}
                    className={`flex-1 flex items-center justify-center gap-1.5 h-7 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      selectedTab === 'ios'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    iPhone / iPad (Safari)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTab('android')}
                    className={`flex-1 flex items-center justify-center gap-1.5 h-7 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      selectedTab === 'android'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Android (Chrome)
                  </button>
                </div>

                <div className="mt-3 p-3.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 space-y-2.5">
                  {selectedTab === 'desktop' && (
                    <>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          1
                        </span>
                        <p className="leading-relaxed">
                          Mở ứng dụng bằng trình duyệt <strong>Google Chrome</strong> hoặc{' '}
                          <strong>Microsoft Edge</strong> ở cửa sổ trình duyệt riêng.
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          2
                        </span>
                        <p className="leading-relaxed">
                          Nhấn nút <strong>Cài App</strong> trên thanh tiêu đề hoặc nhấn biểu tượng{' '}
                          <strong>Cài đặt ứng dụng</strong> ở góc phải thanh địa chỉ (hoặc Menu{' '}
                          <code className="px-1 py-0.5 bg-slate-100 rounded text-[11px]">⋮</code> →{' '}
                          <strong>Truyền, lưu và chia sẻ</strong> → <strong>Cài đặt trang thành ứng dụng</strong>).
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                        <p className="leading-relaxed">
                          Biểu tượng <strong>Sổ NH Pro</strong> sẽ xuất hiện ngay trên Desktop / Start Menu / Dock.
                        </p>
                      </div>
                    </>
                  )}

                  {selectedTab === 'ios' && (
                    <>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          1
                        </span>
                        <p className="leading-relaxed">
                          Mở trang web này bằng trình duyệt <strong>Safari</strong> trên iPhone hoặc iPad.
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          2
                        </span>
                        <p className="leading-relaxed">
                          Nhấn nút{' '}
                          <span className="inline-flex items-center gap-0.5 font-semibold text-slate-900">
                            <Share className="w-3.5 h-3.5 text-blue-700" /> Chia sẻ (Share)
                          </span>{' '}
                          ở thanh công cụ phía dưới (hoặc trên cùng với iPad).
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          3
                        </span>
                        <p className="leading-relaxed">
                          Cuộn xuống chọn <strong>Thêm vào Màn hình chính (Add to Home Screen)</strong> rồi nhấn <strong>Thêm</strong>.
                        </p>
                      </div>
                    </>
                  )}

                  {selectedTab === 'android' && (
                    <>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          1
                        </span>
                        <p className="leading-relaxed">
                          Mở ứng dụng bằng trình duyệt <strong>Google Chrome</strong> trên điện thoại Android.
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          2
                        </span>
                        <p className="leading-relaxed">
                          Nhấn biểu tượng ba chấm{' '}
                          <code className="px-1 py-0.5 bg-slate-100 rounded text-[11px]">⋮</code> ở góc trên bên phải.
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          3
                        </span>
                        <p className="leading-relaxed">
                          Chọn <strong>Cài đặt ứng dụng</strong> (hoặc <strong>Thêm vào màn hình chính</strong>) và xác nhận <strong>Cài đặt</strong>.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="h-8 px-4 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
