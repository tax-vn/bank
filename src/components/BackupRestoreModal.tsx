import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Cloud,
  Download,
  FolderOpen,
  HardDrive,
  Laptop,
  Upload,
  X,
} from 'lucide-react';
import type { BackupPayload, Company } from '../types';
import { getLastBackupTimestamp } from '../services/storage/local/db';
import { useStorage } from '../contexts/StorageContext';

interface BackupRestoreModalProps {
  isOpen: boolean;
  companies: Company[];
  activeCompany: Company | null;
  onClose: () => void;
  onRestored: () => Promise<void>;
  onOpenGoogleDrive?: () => void;
}

export function BackupRestoreModal({
  isOpen,
  companies,
  activeCompany,
  onClose,
  onRestored,
  onOpenGoogleDrive,
}: BackupRestoreModalProps) {
  const { storageMode, workspaceName, repos } = useStorage();
  const isCloud = storageMode === 'CLOUD';

  const [stats, setStats] = useState({
    companies: 0,
    bankAccounts: 0,
    partners: 0,
    mappingRules: 0,
    reconciliationLogs: 0,
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);
  const [showMultiPicker, setShowMultiPicker] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'MERGE' | 'OVERWRITE'>('MERGE');
  const [pendingPayload, setPendingPayload] = useState<BackupPayload | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSuccess('');
    setPendingPayload(null);
    setPendingFileName('');
    setShowMultiPicker(false);
    setSelectedExportIds(activeCompany ? [activeCompany.id] : []);
    setLoadingStats(true);
    void repos.backupService
      .getStats()
      .then(setStats)
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Không thể thống kê dữ liệu.');
      })
      .finally(() => setLoadingStats(false));
  }, [isOpen, repos, activeCompany]);

  if (!isOpen) return null;

  const lastBackup = isCloud ? null : getLastBackupTimestamp();

  const toggleCompanySelect = (id: string) => {
    setSelectedExportIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportAll = async () => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const payload = await repos.backupService.exportBackup();
      repos.backupService.downloadBackupJson(
        payload,
        isCloud ? 'SaoLuu_Online_ToanBo_Bank' : 'SaoLuu_ToanBo_SoNganHang'
      );
      setSuccess(
        `Đã xuất file sao lưu toàn bộ từ ${
          isCloud ? workspaceName : 'Lưu tại máy'
        } (${payload.companies.length} công ty, ${payload.partners.length} đối tượng).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xuất sao lưu.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCurrent = async () => {
    if (!activeCompany) return;
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const payload = await repos.backupService.exportBackup(activeCompany.id);
      repos.backupService.downloadBackupJson(
        payload,
        `SaoLuu_${activeCompany.tenVietTat}_${activeCompany.mst}`
      );
      setSuccess(`Đã xuất file sao lưu riêng công ty ${activeCompany.tenVietTat}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xuất sao lưu công ty.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSelected = async () => {
    if (selectedExportIds.length === 0) {
      setError('Vui lòng chọn ít nhất 1 công ty để xuất.');
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const payload = await repos.backupService.exportBackup(selectedExportIds);
      const prefix =
        payload.companies.length === 1
          ? `SaoLuu_${payload.companies[0].tenVietTat}_${payload.companies[0].mst}`
          : `SaoLuu_${payload.companies.length}CongTy_SoNganHang`;
      repos.backupService.downloadBackupJson(payload, prefix);
      setSuccess(
        `Đã xuất file sao lưu ${payload.companies.length} công ty đã chọn (${payload.partners.length} đối tượng, ${payload.mappingRules.length} quy tắc).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xuất các công ty đã chọn.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const valid = repos.backupService.validatePayload(parsed);
      setPendingPayload(valid);
      setPendingFileName(file.name);
    } catch (err) {
      setPendingPayload(null);
      setError(err instanceof Error ? err.message : 'File JSON không đúng định dạng sao lưu.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await repos.backupService.restoreBackup(pendingPayload, restoreMode);
      const nextStats = await repos.backupService.getStats();
      setStats(nextStats);
      setPendingPayload(null);
      setPendingFileName('');
      setSuccess(
        `Khôi phục thành công vào ${
          isCloud ? workspaceName : 'Lưu tại máy'
        } (${restoreMode === 'MERGE' ? 'Gộp & Cập nhật' : 'Ghi đè'}): ${res.companies} công ty, ${
          res.bankAccounts
        } TK ngân hàng, ${res.partners} đối tượng, ${res.mappingRules} quy tắc.`
      );
      await onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi khôi phục dữ liệu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            {isCloud ? (
              <Cloud className="w-5 h-5 text-blue-700" />
            ) : (
              <HardDrive className="w-5 h-5 text-blue-700" />
            )}
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Sao lưu &amp; Khôi phục (.json) —{' '}
                {isCloud ? `Online: ${workspaceName}` : 'Lưu tại máy (IndexedDB)'}
              </h2>
              <p className="text-xs text-slate-500">
                {isCloud
                  ? 'Dữ liệu đang thao tác trực tiếp trên Firebase Cloud Firestore (Project Bank).'
                  : 'Dữ liệu đang thao tác cục bộ trên trình duyệt máy này (IndexedDB).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Dual-Mode JSON Bridge explanation */}
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-blue-900">
            <ArrowLeftRight className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>Cầu nối 2 luồng (.json chuẩn chung):</strong> Bạn có thể xuất file{' '}
              <code className="font-mono">.json</code> từ{' '}
              <span className="inline-flex items-center gap-1 font-medium">
                <Laptop className="w-3 h-3" /> Lưu tại máy
              </span>{' '}
              rồi đăng nhập Online để khôi phục đưa lên{' '}
              <span className="inline-flex items-center gap-1 font-medium">
                <Cloud className="w-3 h-3" /> {workspaceName}
              </span>{' '}
              (hoặc ngược lại để tải về dùng Offline).
            </div>
          </div>

          {/* DB Snapshot */}
          <div className="grid grid-cols-5 gap-3 text-center border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {loadingStats ? '…' : stats.companies}
              </div>
              <div className="text-[11px] text-slate-500">Công ty</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {loadingStats ? '…' : stats.bankAccounts}
              </div>
              <div className="text-[11px] text-slate-500">TK Ngân hàng</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {loadingStats ? '…' : stats.partners}
              </div>
              <div className="text-[11px] text-slate-500">Đối tượng</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {loadingStats ? '…' : stats.mappingRules}
              </div>
              <div className="text-[11px] text-slate-500">Quy tắc</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {loadingStats ? '…' : stats.reconciliationLogs}
              </div>
              <div className="text-[11px] text-slate-500">Nhật ký</div>
            </div>
          </div>

          {onOpenGoogleDrive && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGoogleDrive();
              }}
              className="w-full flex items-center justify-center gap-2 h-9 px-4 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              Mở Google Drive để lưu / khôi phục bản sao lưu .json
            </button>
          )}

          {error && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          {/* Export Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                1. Xuất file sao lưu (.json)
              </h3>
              {!isCloud && (
                <span className="text-[11px] text-slate-500">
                  {lastBackup
                    ? `Sao lưu gần nhất: ${new Date(lastBackup).toLocaleString('vi-VN')}`
                    : 'Chưa từng sao lưu trên máy này'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busy || stats.companies === 0}
                onClick={() => void handleExportAll()}
                className="flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-lg transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                Xuất toàn bộ ({stats.companies})
              </button>
              <button
                type="button"
                disabled={busy || !activeCompany}
                onClick={() => void handleExportCurrent()}
                className="flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors truncate"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {activeCompany ? `1 CT: ${activeCompany.tenVietTat}` : 'Chưa chọn CT'}
                </span>
              </button>
              <button
                type="button"
                disabled={busy || companies.length === 0}
                onClick={() => setShowMultiPicker((v) => !v)}
                className={`flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold border rounded-lg transition-colors ${
                  showMultiPicker
                    ? 'border-blue-700 bg-blue-50 text-blue-800'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                Chọn nhiều công ty
              </button>
            </div>

            {showMultiPicker && companies.length > 0 && (
              <div className="p-3.5 border border-slate-200 rounded-lg bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Đánh dấu các công ty muốn xuất ({selectedExportIds.length}/{companies.length}):
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedExportIds(companies.map((c) => c.id))}
                      className="text-[11px] text-blue-700 hover:underline"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedExportIds([])}
                      className="text-[11px] text-slate-500 hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded bg-white">
                  {companies.map((c) => {
                    const checked = selectedExportIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompanySelect(c.id)}
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span className="font-semibold text-slate-900">{c.tenVietTat}</span>
                        <span className="font-mono text-slate-500">{c.mst}</span>
                        <span className="text-slate-500 truncate flex-1">{c.tenCongTy}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || selectedExportIds.length === 0}
                    onClick={() => void handleExportSelected()}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Xuất {selectedExportIds.length} công ty đã chọn (.json)
                  </button>
                </div>
              </div>
            )}
          </div>

          <hr className="border-slate-200" />

          {/* Restore Section */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Khôi phục dữ liệu từ file (.json) vào{' '}
              {isCloud ? workspaceName : 'Lưu tại máy'}
            </h3>

            <div className="flex flex-col sm:flex-row flex-wrap gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="restoreMode"
                  checked={restoreMode === 'MERGE'}
                  onChange={() => setRestoreMode('MERGE')}
                  className="text-blue-700"
                />
                <span>
                  <strong>Gộp &amp; Cập nhật (Merge):</strong> Giữ công ty hiện có, bổ sung/cập nhật từ file sao lưu.
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="restoreMode"
                  checked={restoreMode === 'OVERWRITE'}
                  onChange={() => setRestoreMode('OVERWRITE')}
                  className="text-red-600"
                />
                <span className="text-red-700">
                  <strong>Ghi đè (Overwrite):</strong> Xóa dữ liệu cũ theo phạm vi file sao lưu rồi nạp mới.
                </span>
              </label>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 h-11 px-4 text-xs font-medium text-slate-700 border border-dashed border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 rounded-lg transition-colors"
            >
              <Upload className="w-4 h-4 text-slate-500" />
              {pendingFileName ? `Đã chọn: ${pendingFileName}` : 'Chọn file sao lưu .json từ máy tính'}
            </button>

            {pendingPayload && (
              <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 space-y-3">
                <div className="text-xs text-slate-700 space-y-1">
                  <div className="font-semibold text-slate-900">Thông tin bản sao lưu:</div>
                  <div>
                    Phạm vi:{' '}
                    {pendingPayload.scope === 'SINGLE_COMPANY'
                      ? '1 công ty'
                      : pendingPayload.scope === 'SELECTED_COMPANIES'
                      ? `${pendingPayload.companies.length} công ty đã chọn`
                      : 'Toàn bộ dữ liệu'}
                    {' · '}
                    Xuất lúc: {new Date(pendingPayload.exportedAt).toLocaleString('vi-VN')}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    {pendingPayload.companies.length} công ty · {pendingPayload.bankAccounts.length} TK NH ·{' '}
                    {pendingPayload.partners.length} đối tượng · {pendingPayload.mappingRules.length} quy tắc ·{' '}
                    {pendingPayload.reconciliationLogs.length} nhật ký
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingPayload(null);
                      setPendingFileName('');
                    }}
                    className="h-8 px-3 text-xs font-medium text-slate-600 border border-slate-200 bg-white rounded-md hover:bg-slate-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmRestore()}
                    className={`h-8 px-4 text-xs font-semibold text-white rounded-md ${
                      restoreMode === 'OVERWRITE'
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-blue-700 hover:bg-blue-800'
                    }`}
                  >
                    {busy
                      ? 'Đang khôi phục...'
                      : `Xác nhận nạp vào ${isCloud ? workspaceName : 'Lưu tại máy'}`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
