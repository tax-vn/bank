import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getQuotaUpgradeUrl } from '../services/firebase/errorHandler';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
    isQuotaError: false,
  };

  static getDerivedStateFromError(error: Error): State {
    let displayMsg = error.message || 'Đã xảy ra lỗi không mong muốn.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object' && parsed.error) {
        displayMsg = `Lỗi Firebase (${parsed.operationType || 'operation'} tại ${parsed.path || 'unknown'}): ${parsed.error}`;
      }
    } catch {
      // plain error message
    }
    const isQuota =
      displayMsg.includes('Quota exceeded') || displayMsg.includes('resource-exhausted');
    return {
      hasError: true,
      errorMessage: displayMsg,
      isQuotaError: isQuota,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-red-200 rounded-xl shadow-sm p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h1 className="text-base font-bold text-slate-900">
                  Ứng dụng gặp sự cố kết nối hoặc dữ liệu
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed break-words">
                  {this.state.errorMessage}
                </p>
                {this.state.isQuotaError && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2">
                    Hạn mức miễn phí hàng ngày của Firestore đã đạt giới hạn (sẽ đặt lại vào ngày hôm sau theo giờ Thái Bình Dương). Bạn có thể xem chi tiết tại{' '}
                    <a
                      href={getQuotaUpgradeUrl()}
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-semibold"
                    >
                      Firebase Console
                    </a>
                    .
                  </p>
                )}
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tải lại ứng dụng
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
