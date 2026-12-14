import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, HardDrive, Upload, X } from 'lucide-react';
import type { BackupPayload, Company } from '../types';
import { backupService } from '../services/storage/backupService';
import { getLastBackupTimestamp } from '../services/storage/db';

interface BackupRestoreModalProps {
  isOpen: boolean;
  activeCompany: Company | null;
  onClose: () => void;
  onRestored: () => Promise<void>;
}

export function BackupRestoreModal({
  isOpen,
  activeCompany,
  onClose,
  onRestored,
}: BackupRestoreModalProps) {
  const [stats, setStats] = useState({
    companies: 0,
    bankAccounts: 0,
    partners: 0,
    mappingRules: 0,
    reconciliationLogs: 0,
  });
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
    void backupService.getStats().then(setStats);
  }, [isOpen]);

  if (!isOpen) return null;

  const lastBackup = getLastBackupTimestamp();

  const handleExportAll = async () => {
    setError('');
    setSuccess('');
    try {
      const payload = await backupService.exportBackup();
      backupService.downloadBackupJson(payload, 'SaoLuu_ToanBo_SoNganHang');
      setSuccess(
        `Đã xuất file sao lưu toàn bộ (${payload.companies.length} công ty, ${payload.partners.length} đối tượng).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xuất sao lưu.');
    }
  };

  const handleExportCurrent = async () => {
    if (!activeCompany) return;
    setError('');
    setSuccess('');
    try {
      const payload = await backupService.exportBackup(activeCompany.id);
      backupService.downloadBackupJson(
        payload,
        `SaoLuu_${activeCompany.tenVietTat}_${activeCompany.mst}`
      );
      setSuccess(`Đã xuất file sao lưu riêng công ty ${activeCompany.tenVietTat}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xuất sao lưu công ty.');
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
      const valid = backupService.validatePayload(parsed);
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
      const res = await backupService.restoreBackup(pendingPayload, restoreMode);
      const nextStats = await backupService.getStats();
      setStats(nextStats);
      setPendingPayload(null);
      setPendingFileName('');
      setSuccess(
        `Khôi phục thành công (${restoreMode === 'MERGE' ? 'Gộp' : 'Ghi đè'}): ${res.companies} công ty, ${res.bankAccounts} TK ngân hàng, ${res.partners} đối tượng, ${res.mappingRules} quy tắc.`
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
            <HardDrive className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Sao lưu &amp; Khôi phục Dữ liệu (IndexedDB Cục bộ)
              </h2>
              <p className="text-xs text-slate-500">
                Toàn bộ dữ liệu lưu trực tiếp trên trình duyệt máy này — không gửi ra máy chủ ngoài.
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

        <div className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
          {/* DB Snapshot */}
          <div className="grid grid-cols-5 gap-3 text-center border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {stats.companies}
              </div>
              <div className="text-[11px] text-slate-500">Công ty</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {stats.bankAccounts}
              </div>
              <div className="text-[11px] text-slate-500">TK Ngân hàng</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {stats.partners}
              </div>
              <div className="text-[11px] text-slate-500">Đối tượng</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {stats.mappingRules}
              </div>
              <div className="text-[11px] text-slate-500">Quy tắc</div>
            </div>
            <div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {stats.reconciliationLogs}
              </div>
              <div className="text-[11px] text-slate-500">Nhật ký</div>
            </div>
          </div>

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
              <h3 className="text-sm font-semibold text-slate-900">1. Xuất file sao lưu (.json)</h3>
              <span className="text-[11px] text-slate-500">
                {lastBackup
                  ? `Sao lưu gần nhất: ${new Date(lastBackup).toLocaleString('vi-VN')}`
                  : 'Chưa từng sao lưu trên máy này'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleExportAll}
                className="flex items-center justify-center gap-2 h-10 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
              >
                <Download className="w-4 h-4" />
                Xuất toàn bộ ({stats.companies} công ty)
              </button>
              <button
                type="button"
                disabled={!activeCompany}
                onClick={handleExportCurrent}
                className="flex items-center justify-center gap-2 h-10 px-4 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors"
              >
                <Download className="w-4 h-4" />
                {activeCompany
                  ? `Chỉ xuất công ty ${activeCompany.tenVietTat}`
                  : 'Chưa chọn công ty'}
              </button>
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* Restore Section */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Khôi phục dữ liệu từ file (.json)
            </h3>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="restoreMode"
                  checked={restoreMode === 'MERGE'}
                  onChange={() => setRestoreMode('MERGE')}
                  className="text-blue-700"
                />
                <span>
                  <strong>Gộp dữ liệu (Merge):</strong> Giữ công ty hiện có, bổ sung/cập nhật từ file sao lưu.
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
                    Phạm vi: {pendingPayload.scope === 'SINGLE_COMPANY' ? '1 công ty' : 'Toàn bộ dữ liệu'}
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
                    onClick={handleConfirmRestore}
                    className={`h-8 px-4 text-xs font-semibold text-white rounded-md ${
                      restoreMode === 'OVERWRITE'
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-blue-700 hover:bg-blue-800'
                    }`}
                  >
                    {busy ? 'Đang khôi phục...' : 'Xác nhận khôi phục'}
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
