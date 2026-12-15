import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BackupPayload, Company } from '../types';
import { useStorage } from '../contexts/StorageContext';
import {
  deleteDriveFile,
  downloadDriveJsonBackup,
  downloadDriveSpreadsheetAsFile,
  DriveAuthError,
  ensureAppDriveFolder,
  findDriveFileByName,
  formatDriveFileSize,
  listDriveFiles,
  uploadBlobToDrive,
  type DriveFileFilter,
  type DriveFileItem,
} from '../services/googleDrive/driveService';
import { GoogleSignInButton } from './GoogleSignInButton';

export type DriveModalMode =
  | 'BROWSE'
  | 'PICK_STATEMENT'
  | 'PICK_INVOICE_BUY'
  | 'PICK_INVOICE_SELL'
  | 'PICK_PARTNER';

export type DriveSpreadsheetTarget =
  | 'STATEMENT'
  | 'INVOICE_BUY'
  | 'INVOICE_SELL'
  | 'PARTNER';

interface GoogleDriveModalProps {
  isOpen: boolean;
  mode: DriveModalMode;
  activeCompany: Company | null;
  hasDriveToken: boolean;
  onRequireReAuth: () => Promise<boolean>;
  onClose: () => void;
  onSpreadsheetPicked?: (file: File, target: DriveSpreadsheetTarget) => Promise<void>;
  onRestoredFromDrive?: () => Promise<void>;
}

interface PendingConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

export function GoogleDriveModal({
  isOpen,
  mode,
  activeCompany,
  hasDriveToken,
  onRequireReAuth,
  onClose,
  onSpreadsheetPicked,
  onRestoredFromDrive,
}: GoogleDriveModalProps) {
  const {
    repos: { backupService },
  } = useStorage();
  const isPickerMode = mode !== 'BROWSE';
  const [filter, setFilter] = useState<DriveFileFilter>(
    isPickerMode ? 'EXCEL_SHEETS' : 'ALL'
  );
  const [searchText, setSearchText] = useState('');
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [restoreMode, setRestoreMode] = useState<'MERGE' | 'OVERWRITE'>('MERGE');
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    payload: BackupPayload;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFilter(mode === 'BROWSE' ? 'ALL' : 'EXCEL_SHEETS');
    setSearchText('');
    setErrorMsg('');
    setStatusMsg('');
    setPendingRestore(null);
    setConfirmAction(null);
  }, [isOpen, mode]);

  const fetchFiles = useCallback(
    async (overrideFilter?: DriveFileFilter, overrideQuery?: string) => {
      if (!hasDriveToken) {
        setAuthRequired(true);
        setFiles([]);
        return;
      }
      setLoading(true);
      setErrorMsg('');
      setAuthRequired(false);
      try {
        const result = await listDriveFiles({
          filter: overrideFilter ?? filter,
          queryText: overrideQuery ?? searchText,
          pageSize: 40,
        });
        setFiles(result);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setAuthRequired(true);
          setFiles([]);
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Không thể tải danh sách tệp Google Drive.');
        }
      } finally {
        setLoading(false);
      }
    },
    [filter, hasDriveToken, searchText]
  );

  useEffect(() => {
    if (!isOpen) return;
    void fetchFiles(mode === 'BROWSE' ? filter : 'EXCEL_SHEETS', searchText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, filter, hasDriveToken]);

  if (!isOpen) return null;

  const pickerTarget: DriveSpreadsheetTarget | null =
    mode === 'PICK_STATEMENT'
      ? 'STATEMENT'
      : mode === 'PICK_INVOICE_BUY'
      ? 'INVOICE_BUY'
      : mode === 'PICK_INVOICE_SELL'
      ? 'INVOICE_SELL'
      : mode === 'PICK_PARTNER'
      ? 'PARTNER'
      : null;

  const pickerTitle =
    mode === 'PICK_STATEMENT'
      ? 'Chọn File Sao kê Ngân hàng từ Google Drive'
      : mode === 'PICK_INVOICE_BUY'
      ? 'Chọn Bảng kê HĐ Mua vào từ Google Drive'
      : mode === 'PICK_INVOICE_SELL'
      ? 'Chọn Bảng kê HĐ Bán ra từ Google Drive'
      : mode === 'PICK_PARTNER'
      ? 'Chọn Danh mục Đối tượng từ Google Drive'
      : 'Google Drive — Quản lý Tệp & Sao lưu Kế toán';

  const handleReconnect = async () => {
    setBusyAction(true);
    setErrorMsg('');
    try {
      const ok = await onRequireReAuth();
      if (ok) {
        setAuthRequired(false);
        await fetchFiles();
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handlePickSpreadsheet = async (item: DriveFileItem) => {
    if (!pickerTarget || !onSpreadsheetPicked) return;
    setBusyAction(true);
    setErrorMsg('');
    try {
      const file = await downloadDriveSpreadsheetAsFile(item);
      await onSpreadsheetPicked(file, pickerTarget);
      onClose();
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setAuthRequired(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Không thể tải bảng tính từ Google Drive.');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleUploadBackupToDrive = async (scope: 'ALL' | 'SINGLE') => {
    setBusyAction(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const payload =
        scope === 'SINGLE' && activeCompany
          ? await backupService.exportBackup(activeCompany.id)
          : await backupService.exportBackup();
      const folder = await ensureAppDriveFolder('SoNganHangPro_Backups');
      const fileName =
        scope === 'SINGLE' && activeCompany
          ? `SaoLuu_${activeCompany.tenVietTat}_${activeCompany.mst}.json`
          : 'SaoLuu_ToanBo_SoNganHang.json';
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });

      const existing = await findDriveFileByName(fileName, folder.id);
      if (existing) {
        setBusyAction(false);
        setConfirmAction({
          title: 'Xác nhận ghi đè tệp sao lưu trên Google Drive',
          description: `Tệp "${fileName}" đã tồn tại trong thư mục "${folder.name}" trên Google Drive của bạn. Bạn có chắc chắn muốn ghi đè nội dung bản sao lưu mới lên tệp này không?`,
          confirmLabel: 'Xác nhận ghi đè',
          danger: false,
          onConfirm: async () => {
            setBusyAction(true);
            try {
              const uploaded = await uploadBlobToDrive({
                fileName,
                blob,
                mimeType: 'application/json',
                folderId: folder.id,
                overwriteFileId: existing.id,
              });
              setStatusMsg(
                `Đã cập nhật bản sao lưu "${uploaded.name}" trong thư mục "${folder.name}" trên Google Drive.`
              );
              await fetchFiles();
            } finally {
              setBusyAction(false);
            }
          },
        });
        return;
      }

      const uploaded = await uploadBlobToDrive({
        fileName,
        blob,
        mimeType: 'application/json',
        folderId: folder.id,
      });
      setStatusMsg(
        `Đã tải bản sao lưu "${uploaded.name}" lên thư mục "${folder.name}" trên Google Drive.`
      );
      await fetchFiles();
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setAuthRequired(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Không thể sao lưu lên Google Drive.');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handlePrepareRestoreJson = async (item: DriveFileItem) => {
    setBusyAction(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const payload = await downloadDriveJsonBackup(item.id);
      setPendingRestore({ fileName: item.name, payload });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setAuthRequired(true);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Tệp JSON trên Google Drive không đúng định dạng sao lưu.'
        );
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleExecuteRestoreJson = async () => {
    if (!pendingRestore) return;
    setBusyAction(true);
    setErrorMsg('');
    try {
      const res = await backupService.restoreBackup(pendingRestore.payload, restoreMode);
      setStatusMsg(
        `Đã khôi phục từ "${pendingRestore.fileName}" (${restoreMode === 'MERGE' ? 'Gộp' : 'Ghi đè'}): ${res.companies} công ty, ${res.bankAccounts} TK NH, ${res.partners} đối tượng, ${res.mappingRules} quy tắc.`
      );
      setPendingRestore(null);
      await onRestoredFromDrive?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi khôi phục dữ liệu từ Google Drive.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRequestDeleteFile = (item: DriveFileItem) => {
    setConfirmAction({
      title: 'Xác nhận xóa tệp trên Google Drive',
      description: `Bạn có chắc chắn muốn xóa vĩnh viễn tệp "${item.name}" khỏi Google Drive? Hành động này không thể hoàn tác.`,
      confirmLabel: 'Xóa vĩnh viễn tệp',
      danger: true,
      onConfirm: async () => {
        setBusyAction(true);
        setErrorMsg('');
        setStatusMsg('');
        try {
          await deleteDriveFile(item.id);
          setStatusMsg(`Đã xóa tệp "${item.name}" khỏi Google Drive.`);
          await fetchFiles();
        } catch (err) {
          if (err instanceof DriveAuthError) {
            setAuthRequired(true);
          } else {
            setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa tệp trên Google Drive.');
          }
        } finally {
          setBusyAction(false);
        }
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-5 h-5 text-emerald-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">{pickerTitle}</h2>
              <p className="text-xs text-slate-500">
                {isPickerMode
                  ? 'Hỗ trợ file Excel (.xlsx, .xls), CSV và Google Sheets trực tiếp từ Google Drive của bạn.'
                  : 'Duyệt tệp, sao lưu dữ liệu kế toán .json lên thư mục SoNganHangPro_Backups và khôi phục nhanh.'}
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

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {authRequired ? (
            <div className="py-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-sm font-semibold text-slate-900">
                  Cần kết nối Google Drive để tiếp tục
                </h3>
                <p className="text-xs text-slate-600">
                  Phiên truy cập Google Drive chưa được kích hoạt hoặc đã hết hạn. Đăng nhập lại bằng Google để duyệt và đồng bộ tệp Drive.
                </p>
              </div>
              <GoogleSignInButton
                onClick={() => void handleReconnect()}
                loading={busyAction}
                label="Sign in with Google"
              />
            </div>
          ) : (
            <>
              {/* Quick Backup Actions (BROWSE mode only) */}
              {!isPickerMode && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-700">
                    <div className="font-semibold text-slate-900">Sao lưu dữ liệu lên Google Drive</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Lưu file <code className="font-mono">.json</code> vào thư mục <code className="font-mono">SoNganHangPro_Backups</code> trên Drive của bạn.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleUploadBackupToDrive('ALL')}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Sao lưu toàn bộ lên Drive
                    </button>
                    {activeCompany && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleUploadBackupToDrive('SINGLE')}
                        className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Chỉ sao lưu {activeCompany.tenVietTat}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {statusMsg && (
                <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {/* Pending Restore Confirmation Panel */}
              {pendingRestore && (
                <div className="p-4 border border-blue-200 bg-blue-50/50 rounded-xl space-y-3 text-xs">
                  <div className="font-semibold text-slate-900">
                    Khôi phục từ tệp Google Drive: <span className="font-mono">{pendingRestore.fileName}</span>
                  </div>
                  <div className="text-slate-600 font-mono text-[11px]">
                    {pendingRestore.payload.companies.length} công ty ·{' '}
                    {pendingRestore.payload.bankAccounts.length} TK NH ·{' '}
                    {pendingRestore.payload.partners.length} đối tượng ·{' '}
                    {pendingRestore.payload.mappingRules.length} quy tắc ·{' '}
                    {pendingRestore.payload.reconciliationLogs.length} nhật ký
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="driveRestoreMode"
                        checked={restoreMode === 'MERGE'}
                        onChange={() => setRestoreMode('MERGE')}
                      />
                      <span>Gộp với dữ liệu hiện có (Merge)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-red-700">
                      <input
                        type="radio"
                        name="driveRestoreMode"
                        checked={restoreMode === 'OVERWRITE'}
                        onChange={() => setRestoreMode('OVERWRITE')}
                      />
                      <span>Ghi đè dữ liệu cục bộ (Overwrite)</span>
                    </label>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingRestore(null)}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleExecuteRestoreJson()}
                      className={`h-8 px-4 text-xs font-semibold text-white rounded-md ${
                        restoreMode === 'OVERWRITE'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-blue-700 hover:bg-blue-800'
                      }`}
                    >
                      {busyAction ? 'Đang khôi phục...' : 'Xác nhận khôi phục về máy'}
                    </button>
                  </div>
                </div>
              )}

              {/* Search & Filter Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5">
                  {!isPickerMode && (
                    <>
                      {(
                        [
                          { id: 'ALL', label: 'Tất cả tệp' },
                          { id: 'EXCEL_SHEETS', label: 'Excel / Sheets' },
                          { id: 'JSON_BACKUPS', label: 'Sao lưu .json' },
                        ] as { id: DriveFileFilter; label: string }[]
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFilter(tab.id)}
                          className={`h-8 px-3 text-xs font-medium rounded-lg border transition-colors ${
                            filter === tab.id
                              ? 'bg-blue-50 border-blue-300 text-blue-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchFiles(filter, searchText);
                  }}
                  className="flex items-center gap-2 flex-1 sm:flex-initial justify-end"
                >
                  <div className="relative flex-1 sm:w-60">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Tìm theo tên tệp trên Drive..."
                      className="w-full h-8 pl-8 pr-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center gap-1 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Tìm / Tải lại
                  </button>
                </form>
              </div>

              {/* File List */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                {loading ? (
                  <div className="p-4 space-y-2.5">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-11 bg-slate-100 animate-pulse rounded-lg" />
                    ))}
                  </div>
                ) : files.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 space-y-1">
                    <div className="font-medium text-slate-700">
                      Không tìm thấy tệp phù hợp trên Google Drive
                    </div>
                    <div>
                      Hãy thử đổi từ khóa tìm kiếm, chuyển bộ lọc hoặc tải bản sao lưu đầu tiên lên Drive.
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {files.map((file) => {
                      const isJson =
                        file.mimeType === 'application/json' ||
                        file.name.toLowerCase().endsWith('.json');
                      const isSheet =
                        file.mimeType === 'application/vnd.google-apps.spreadsheet' ||
                        file.name.toLowerCase().endsWith('.xlsx') ||
                        file.name.toLowerCase().endsWith('.xls') ||
                        file.name.toLowerCase().endsWith('.csv');

                      return (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50/80"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isJson ? (
                              <FileJson className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : (
                              <FileSpreadsheet
                                className={`w-4 h-4 shrink-0 ${
                                  isSheet ? 'text-emerald-600' : 'text-slate-400'
                                }`}
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-900 truncate">
                                {file.name}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2">
                                <span>
                                  {file.modifiedTime
                                    ? new Date(file.modifiedTime).toLocaleString('vi-VN')
                                    : '—'}
                                </span>
                                <span>·</span>
                                <span className="font-mono">{formatDriveFileSize(file.size)}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isPickerMode ? (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handlePickSpreadsheet(file)}
                                className="h-7 px-3 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
                              >
                                Chọn tệp này
                              </button>
                            ) : (
                              <>
                                {isJson && (
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => void handlePrepareRestoreJson(file)}
                                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md"
                                  >
                                    <Download className="w-3 h-3" />
                                    Khôi phục
                                  </button>
                                )}
                                {file.webViewLink && (
                                  <a
                                    href={file.webViewLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
                                    title="Mở trên Google Drive"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => handleRequestDeleteFile(file)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50"
                                  title="Xóa tệp khỏi Google Drive"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Mandatory Confirmation Modal Overlay for Destructive / Overwrite Drive Actions */}
        {confirmAction && (
          <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full p-5 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    confirmAction.danger ? 'text-red-600' : 'text-amber-600'
                  }`}
                />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">{confirmAction.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {confirmAction.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => setConfirmAction(null)}
                  className="h-8 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    const run = confirmAction.onConfirm;
                    setConfirmAction(null);
                    void run();
                  }}
                  className={`h-8 px-4 text-xs font-semibold text-white rounded-lg ${
                    confirmAction.danger
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {confirmAction.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
