import { useState } from 'react';
import { AlertTriangle, Check, Copy, Laptop, ShieldAlert, Wrench, X } from 'lucide-react';
import { useStorage } from '../contexts/StorageContext';

const ENV_TEMPLATE = `VITE_FIREBASE_API_KEY="AIzaSy..."
VITE_FIREBASE_AUTH_DOMAIN="bank-xxxxx.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="bank-xxxxx"
VITE_FIREBASE_STORAGE_BUCKET="bank-xxxxx.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="1234567890"
VITE_FIREBASE_APP_ID="1:1234567890:web:abcdef..."
VITE_ADMIN_EMAILS="ketoantruong@gmail.com"
VITE_WORKSPACE_NAME="Kho Online Bank"`;

export function OnlineStatusDialogs() {
  const {
    unauthorizedEmail,
    dismissUnauthorizedModal,
    showEnvGuide,
    dismissEnvGuide,
    authError,
    dismissAuthError,
  } = useStorage();
  const [copied, setCopied] = useState(false);

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      {/* 1. Unauthorized Gmail Modal (exact user-specified wording) */}
      {unauthorizedEmail && (
        <div className="fixed inset-0 z-[70] bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5 text-amber-700" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Tài khoản chưa được cấp quyền Online
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Tài khoản <strong className="font-mono text-slate-900">{unauthorizedEmail}</strong> chưa
                    được thêm vào hệ thống dữ liệu Online (Project Bank). Vui lòng liên hệ quản trị viên để
                    cấp quyền cho Gmail này, hoặc tiếp tục sử dụng chế độ Lưu tại máy.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={dismissUnauthorizedModal}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                >
                  <Laptop className="w-3.5 h-3.5" />
                  Tiếp tục dùng Lưu tại máy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Missing .env Firebase Config Guide Modal */}
      {showEnvGuide && (
        <div className="fixed inset-0 z-[70] bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <Wrench className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Hướng dẫn cấu hình kết nối Firebase Project Bank (.env)
                </h3>
              </div>
              <button
                type="button"
                onClick={dismissEnvGuide}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-600">
              <p className="leading-relaxed">
                Hiện tại môi trường chạy chưa khai báo biến môi trường Firebase cho dự án{' '}
                <strong className="text-slate-900">Bank</strong>. Chế độ{' '}
                <strong className="text-slate-900">Lưu tại máy (IndexedDB)</strong> vẫn hoạt động đầy đủ
                bình thường. Để bật chế độ <strong className="text-slate-900">Online dùng chung</strong>, hãy
                tạo file <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">.env</code> (hoặc thêm
                Environment Variables trên Cloudflare Pages / Vercel / GitHub) với các thông số sau:
              </p>

              <div className="relative">
                <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-lg font-mono text-[11px] overflow-x-auto leading-relaxed">
                  {ENV_TEMPLATE}
                </pre>
                <button
                  type="button"
                  onClick={() => void handleCopyEnv()}
                  className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Đã chép' : 'Sao chép'}
                </button>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={dismissEnvGuide}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  <Laptop className="w-3.5 h-3.5" />
                  Tiếp tục dùng Lưu tại máy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. General Sign-in Error Notice */}
      {authError && (
        <div className="fixed bottom-4 right-4 z-[65] max-w-md bg-white border border-red-200 shadow-lg rounded-xl p-4 flex items-start gap-3 text-xs text-red-800">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1 leading-relaxed">{authError}</div>
          <button
            type="button"
            onClick={dismissAuthError}
            className="p-0.5 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
