import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Save,
  X,
} from 'lucide-react';
import type {
  AccountingSoftwareTarget,
  BankAccount,
  Company,
  MisaExportConfig,
  Partner,
  ReconciledRow,
  ValidationSummary,
} from '../types';
import {
  classifyRowForExport,
  exportAccountingWorkbooks,
  type MisaExportResult,
} from '../utils/misaExportService';
import { useStorage } from '../contexts/StorageContext';
import {
  DriveAuthError,
  ensureAppDriveFolder,
  findDriveFileByName,
  uploadBlobToDrive,
} from '../services/googleDrive/driveService';

interface MisaExportModalProps {
  isOpen: boolean;
  company: Company;
  bankAccount: BankAccount;
  companyBankAccounts?: BankAccount[];
  rows: ReconciledRow[];
  newSessionPartners: Partner[];
  validation: ValidationSummary;
  autoMatchRate: number;
  hasDriveToken?: boolean;
  onRequireDriveReAuth?: () => Promise<boolean>;
  onClose: () => void;
  onAfterCounterUpdated: () => Promise<void>;
}

const SOFTWARE_OPTIONS: {
  id: AccountingSoftwareTarget;
  name: string;
  shortName: string;
  desc: string;
}[] = [
  {
    id: 'MISA_AMIS',
    name: 'MISA AMIS Kế toán',
    shortName: 'MISA AMIS',
    desc: '8 sheet chuẩn MISA AMIS Online (KH, NCC, Thu/Chi TG, PT/PC, Chuyển tiền NB)',
  },
  {
    id: 'MISA_SME',
    name: 'MISA SME.NET',
    shortName: 'MISA SME',
    desc: '8 sheet chuẩn MISA SME Desktop (kèm Hiển thị trên sổ, PT/PC & Chuyển tiền NB)',
  },
  {
    id: 'SMART_PRO',
    name: 'Smart Pro (Năng Động)',
    shortName: 'Smart Pro',
    desc: '8 sheet chuẩn CHUNG_TU_GOC + DMDT + BC/BN + PT/PC + Chuyển NB (F8)',
  },
];

export function MisaExportModal({
  isOpen,
  company,
  bankAccount,
  companyBankAccounts = [],
  rows,
  newSessionPartners,
  validation,
  autoMatchRate,
  hasDriveToken = false,
  onRequireDriveReAuth,
  onClose,
  onAfterCounterUpdated,
}: MisaExportModalProps) {
  const {
    storageMode,
    workspaceName,
    repos: { bankAccountRepo, logRepo },
  } = useStorage();
  const defaultPeriod = () => {
    const firstDate = rows.find((r) => r.transactionDate)?.transactionDate;
    if (firstDate && firstDate.includes('/')) {
      const parts = firstDate.split('/');
      if (parts.length === 3) return `T${parts[1]}_${parts[2]}`;
    }
    const now = new Date();
    return `T${String(now.getMonth() + 1).padStart(2, '0')}_${now.getFullYear()}`;
  };

  const [config, setConfig] = useState<MisaExportConfig>({
    softwareTarget: 'MISA_AMIS',
    soTaiKhoan: bankAccount.soTaiKhoan,
    tenNganHang: bankAccount.tenNganHang,
    loaiTien: bankAccount.loaiTien,
    tyGia: bankAccount.tyGiaMacDinh,
    tienToBaoCo: bankAccount.tienToBaoCo,
    soBatDauBaoCo: bankAccount.soTiepTheoBaoCo,
    tienToBaoNo: bankAccount.tienToBaoNo,
    soBatDauBaoNo: bankAccount.soTiepTheoBaoNo,
    splitCashVouchers: true,
    tienToPhieuThu: 'PT',
    soBatDauPhieuThu: bankAccount.soTiepTheoPhieuThu ?? 1,
    tienToPhieuChi: 'PC',
    soBatDauPhieuChi: bankAccount.soTiepTheoPhieuChi ?? 1,
    splitInternalTransfers: true,
    tienToChuyenNoiBo: 'CTNB',
    soBatDauChuyenNoiBo: bankAccount.soTiepTheoChuyenNoiBo ?? 1,
    phuongThucThanhToan: bankAccount.phuongThucThanhToanMacDinh,
    kyDoiChieu: defaultPeriod(),
    exportMode: 'COMBINED',
    misaSmeSoSach: 'Sổ tài chính',
    smartProLoaiCtBaoCo: 'BC',
    smartProLoaiCtBaoNo: 'BN',
    smartProLoaiCtPhieuThu: 'PT',
    smartProLoaiCtPhieuChi: 'PC',
    smartProLoaiCtChuyenNoiBo: 'CTNB',
  });

  const [overrideErrors, setOverrideErrors] = useState(false);
  const [exportResult, setExportResult] = useState<MisaExportResult | null>(null);
  const [savedLog, setSavedLog] = useState(false);
  const [driveUploading, setDriveUploading] = useState(false);
  const [driveMessage, setDriveMessage] = useState('');
  const [driveError, setDriveError] = useState('');
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    folderId: string;
    folderName: string;
    files: { fileName: string; blob: Blob; existingId?: string }[];
    overwriteNames: string[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfig((prev) => ({
      softwareTarget: prev.softwareTarget || 'MISA_AMIS',
      soTaiKhoan: bankAccount.soTaiKhoan,
      tenNganHang: bankAccount.tenNganHang,
      loaiTien: bankAccount.loaiTien,
      tyGia: bankAccount.tyGiaMacDinh,
      tienToBaoCo: bankAccount.tienToBaoCo,
      soBatDauBaoCo: bankAccount.soTiepTheoBaoCo,
      tienToBaoNo: bankAccount.tienToBaoNo,
      soBatDauBaoNo: bankAccount.soTiepTheoBaoNo,
      splitCashVouchers: prev.splitCashVouchers ?? true,
      tienToPhieuThu: prev.tienToPhieuThu || 'PT',
      soBatDauPhieuThu: bankAccount.soTiepTheoPhieuThu ?? 1,
      tienToPhieuChi: prev.tienToPhieuChi || 'PC',
      soBatDauPhieuChi: bankAccount.soTiepTheoPhieuChi ?? 1,
      splitInternalTransfers: prev.splitInternalTransfers ?? true,
      tienToChuyenNoiBo: prev.tienToChuyenNoiBo || 'CTNB',
      soBatDauChuyenNoiBo: bankAccount.soTiepTheoChuyenNoiBo ?? 1,
      phuongThucThanhToan: bankAccount.phuongThucThanhToanMacDinh,
      kyDoiChieu: defaultPeriod(),
      exportMode: prev.exportMode || 'COMBINED',
      misaSmeSoSach: prev.misaSmeSoSach || 'Sổ tài chính',
      smartProLoaiCtBaoCo: prev.smartProLoaiCtBaoCo || 'BC',
      smartProLoaiCtBaoNo: prev.smartProLoaiCtBaoNo || 'BN',
      smartProLoaiCtPhieuThu: prev.smartProLoaiCtPhieuThu || 'PT',
      smartProLoaiCtPhieuChi: prev.smartProLoaiCtPhieuChi || 'PC',
      smartProLoaiCtChuyenNoiBo: prev.smartProLoaiCtChuyenNoiBo || 'CTNB',
    }));
    setOverrideErrors(false);
    setExportResult(null);
    setSavedLog(false);
    setDriveMessage('');
    setDriveError('');
    setPendingOverwrite(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bankAccount]);

  if (!isOpen) return null;

  const activeSoftware =
    SOFTWARE_OPTIONS.find((s) => s.id === config.softwareTarget) || SOFTWARE_OPTIONS[0];

  const hasErrors =
    validation.totalBlockingErrors > 0 || validation.taxRiskRows.length > 0;
  const canExport = !hasErrors || overrideErrors;

  const splitCash = config.splitCashVouchers !== false;
  const splitInternal = config.splitInternalTransfers !== false;
  let baoCoCount = 0;
  let baoNoCount = 0;
  let phieuThuCount = 0;
  let phieuChiCount = 0;
  let chuyenNoiBoCount = 0;
  for (const r of rows) {
    const kind = classifyRowForExport(r, splitCash, splitInternal);
    if (kind === 'BAO_CO') baoCoCount++;
    else if (kind === 'BAO_NO') baoNoCount++;
    else if (kind === 'PHIEU_THU') phieuThuCount++;
    else if (kind === 'PHIEU_CHI') phieuChiCount++;
    else if (kind === 'CHUYEN_NOI_BO') chuyenNoiBoCount++;
  }
  const newKhCount = newSessionPartners.filter(
    (p) => p.loai === 'KH' || p.loai === 'KH_NCC'
  ).length;
  const newNccCount = newSessionPartners.filter((p) => p.loai === 'NCC').length;

  const handleExport = () => {
    if (!canExport) return;
    setDriveMessage('');
    setDriveError('');
    const res = exportAccountingWorkbooks({
      company,
      rows,
      newSessionPartners,
      config,
      validation,
      companyBankAccounts,
    });
    setExportResult(res);
  };

  const executeDriveUploads = async (
    folderId: string,
    folderName: string,
    files: { fileName: string; blob: Blob; existingId?: string }[]
  ) => {
    setDriveUploading(true);
    setDriveError('');
    setDriveMessage('');
    try {
      const uploadedNames: string[] = [];
      for (const f of files) {
        const saved = await uploadBlobToDrive({
          fileName: f.fileName,
          blob: f.blob,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          folderId,
          overwriteFileId: f.existingId,
        });
        uploadedNames.push(saved.name);
      }
      setDriveMessage(
        `Đã lưu ${uploadedNames.length} tệp Excel lên thư mục "${folderName}" trên Google Drive: ${uploadedNames.join(', ')}`
      );
    } catch (err) {
      setDriveError(
        err instanceof Error ? err.message : 'Không thể lưu file Excel lên Google Drive.'
      );
    } finally {
      setDriveUploading(false);
    }
  };

  const handleExportToGoogleDrive = async () => {
    if (!canExport) return;
    setDriveError('');
    setDriveMessage('');
    if (!hasDriveToken && onRequireDriveReAuth) {
      const ok = await onRequireDriveReAuth();
      if (!ok) return;
    }

    setDriveUploading(true);
    try {
      const res = exportAccountingWorkbooks({
        company,
        rows,
        newSessionPartners,
        config,
        validation,
        companyBankAccounts,
        skipBrowserDownload: true,
      });
      setExportResult(res);

      const folder = await ensureAppDriveFolder('SoNganHangPro_Exports');
      const inspected: { fileName: string; blob: Blob; existingId?: string }[] = [];
      const overwriteNames: string[] = [];

      for (const f of res.generatedFiles) {
        const existing = await findDriveFileByName(f.fileName, folder.id);
        if (existing) {
          overwriteNames.push(f.fileName);
        }
        inspected.push({
          fileName: f.fileName,
          blob: f.blob,
          existingId: existing?.id,
        });
      }

      if (overwriteNames.length > 0) {
        setDriveUploading(false);
        setPendingOverwrite({
          folderId: folder.id,
          folderName: folder.name,
          files: inspected,
          overwriteNames,
        });
        return;
      }

      await executeDriveUploads(folder.id, folder.name, inspected);
    } catch (err) {
      if (err instanceof DriveAuthError && onRequireDriveReAuth) {
        setDriveError('Phiên Google Drive đã hết hạn. Vui lòng đăng nhập lại bằng Google.');
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Không thể tải file Excel lên Google Drive.'
        );
      }
      setDriveUploading(false);
    }
  };

  const handleSaveNextCountersAndLog = async () => {
    if (!exportResult) return;
    await bankAccountRepo.updateVoucherCounters(
      bankAccount.id,
      exportResult.nextBaoCoNumber,
      exportResult.nextBaoNoNumber,
      company.id,
      {
        soTiepTheoPhieuThu: exportResult.nextPhieuThuNumber,
        soTiepTheoPhieuChi: exportResult.nextPhieuChiNumber,
        soTiepTheoChuyenNoiBo: exportResult.nextChuyenNoiBoNumber,
      }
    );
    await logRepo.addLog({
      companyId: company.id,
      bankAccountId: bankAccount.id,
      kyDoiChieu: config.kyDoiChieu || 'KyDoiChieu',
      soDuDauKy: validation.openingBalance,
      soDuCuoiKy: validation.expectedClosingBalance ?? validation.computedClosingBalance,
      tongDong: rows.length,
      tyLeKhop: autoMatchRate,
    });
    setSavedLog(true);
    await onAfterCounterUpdated();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Xuất File Excel Chuẩn Import — {activeSoftware.name}
              </h2>
              <p className="text-xs text-slate-500">
                {company.tenVietTat} ({company.mst}) · {company.cheDoKeToan} · 8 sheet sạch tiêu đề dòng 1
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

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Accounting Software Target Selector */}
          <div className="space-y-1.5 text-xs">
            <div className="font-medium text-slate-700">Phần mềm kế toán đích</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {SOFTWARE_OPTIONS.map((sw) => {
                const selected = config.softwareTarget === sw.id;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => {
                      setConfig({ ...config, softwareTarget: sw.id });
                      setExportResult(null);
                    }}
                    className={`p-3 text-left rounded-lg border transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50/70 text-blue-950 ring-1 ring-blue-700'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="font-semibold text-xs">{sw.name}</div>
                    <div className="text-[11px] text-slate-500 mt-1 leading-snug">{sw.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Summary counts of 8 sheets */}
          {config.softwareTarget === 'SMART_PRO' ? (
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50 text-xs">
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {newSessionPartners.length}
                </div>
                <div className="text-[11px] text-slate-500">DMDT mới</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-blue-700 tabular-nums">{rows.length}</div>
                <div className="text-[11px] text-slate-500">Chứng từ gốc</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-emerald-700 tabular-nums">{baoCoCount}</div>
                <div className="text-[11px] text-slate-500">
                  Báo Có ({config.smartProLoaiCtBaoCo || 'BC'})
                </div>
              </div>
              <div>
                <div className="font-mono font-semibold text-red-700 tabular-nums">{baoNoCount}</div>
                <div className="text-[11px] text-slate-500">
                  Báo Nợ ({config.smartProLoaiCtBaoNo || 'BN'})
                </div>
              </div>
              <div>
                <div className="font-mono font-semibold text-teal-700 tabular-nums">{phieuThuCount}</div>
                <div className="text-[11px] text-slate-500">
                  Phiếu Thu ({config.smartProLoaiCtPhieuThu || 'PT'})
                </div>
              </div>
              <div>
                <div className="font-mono font-semibold text-amber-700 tabular-nums">{phieuChiCount}</div>
                <div className="text-[11px] text-slate-500">
                  Phiếu Chi ({config.smartProLoaiCtPhieuChi || 'PC'})
                </div>
              </div>
              <div>
                <div className="font-mono font-semibold text-indigo-700 tabular-nums">{chuyenNoiBoCount}</div>
                <div className="text-[11px] text-slate-500">
                  Chuyển NB ({config.smartProLoaiCtChuyenNoiBo || 'CTNB'})
                </div>
              </div>
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{rows.length}</div>
                <div className="text-[11px] text-slate-500">Báo cáo ĐC</div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50 text-xs">
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{newKhCount}</div>
                <div className="text-[11px] text-slate-500">KH mới</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{newNccCount}</div>
                <div className="text-[11px] text-slate-500">NCC mới</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-emerald-700 tabular-nums">{baoCoCount}</div>
                <div className="text-[11px] text-slate-500">Báo Có (Thu)</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-red-700 tabular-nums">{baoNoCount}</div>
                <div className="text-[11px] text-slate-500">Báo Nợ (Chi)</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-teal-700 tabular-nums">{phieuThuCount}</div>
                <div className="text-[11px] text-slate-500">Phiếu Thu (PT)</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-amber-700 tabular-nums">{phieuChiCount}</div>
                <div className="text-[11px] text-slate-500">Phiếu Chi (PC)</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-indigo-700 tabular-nums">{chuyenNoiBoCount}</div>
                <div className="text-[11px] text-slate-500">Chuyển NB (CTNB)</div>
              </div>
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{rows.length}</div>
                <div className="text-[11px] text-slate-500">Báo cáo ĐC</div>
              </div>
            </div>
          )}

          {/* Blocking Error Gate */}
          {hasErrors && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-2.5 text-xs">
              <div className="flex items-start gap-2 text-red-800 font-semibold">
                <AlertOctagon className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>
                  Cảnh báo từ Thanh kiểm soát: Vẫn còn lỗi/cảnh báo chưa xử lý!
                </span>
              </div>
              <ul className="list-disc pl-6 space-y-1 text-red-700">
                {validation.hasBalanceError && (
                  <li>
                    Chênh lệch số dư cuối kỳ:{' '}
                    <span className="font-mono font-semibold">
                      {validation.balanceVariance.toLocaleString('vi-VN')} đ
                    </span>
                  </li>
                )}
                {validation.missingPartnerRows.length > 0 && (
                  <li>
                    Có <strong>{validation.missingPartnerRows.length}</strong> dòng tài khoản 131/331/141 thiếu hoặc sai Mã đối tượng ({activeSoftware.shortName} sẽ báo lỗi khi Import).
                  </li>
                )}
                {validation.taxRiskRows.length > 0 && (
                  <li>
                    Có <strong>{validation.taxRiskRows.length}</strong> dòng cảnh báo rủi ro khấu trừ thuế GTGT (tên thụ hưởng lệch người bán).
                  </li>
                )}
              </ul>
              <label className="flex items-center gap-2 pt-1 text-red-900 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideErrors}
                  onChange={(e) => setOverrideErrors(e.target.checked)}
                  className="rounded border-red-400 text-red-600"
                />
                Tôi đã nắm rõ các cảnh báo trên và vẫn xác nhận muốn xuất file Excel
              </label>
            </div>
          )}

          {/* Cash Voucher Split Toggle */}
          <div className="p-3.5 bg-teal-50/60 border border-teal-200 rounded-lg text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={splitCash}
                onChange={(e) => {
                  setConfig({ ...config, splitCashVouchers: e.target.checked });
                  setExportResult(null);
                }}
                className="mt-0.5 rounded border-teal-400 text-teal-700"
              />
              <div>
                <div className="font-semibold text-teal-950">
                  Tự động tách giao dịch Tiền mặt (111x ↔ 112x) sang 2 sheet Phiếu Thu / Phiếu Chi
                </div>
                <div className="text-[11px] text-teal-800 mt-0.5 leading-snug">
                  Rút tiền gửi về nhập quỹ (<span className="font-mono">Nợ 111x / Có 112x</span>) → sheet <strong>Phiếu Thu (PT)</strong>; Nộp tiền mặt vào ngân hàng (<span className="font-mono">Nợ 112x / Có 111x</span>) → sheet <strong>Phiếu Chi (PC)</strong> để tránh trùng sổ quỹ khi Import.
                </div>
              </div>
            </label>
          </div>

          {/* Internal Transfer Split Toggle */}
          <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-lg text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={splitInternal}
                onChange={(e) => {
                  setConfig({ ...config, splitInternalTransfers: e.target.checked });
                  setExportResult(null);
                }}
                className="mt-0.5 rounded border-indigo-400 text-indigo-700"
              />
              <div>
                <div className="font-semibold text-indigo-950">
                  Tự động tách giao dịch Chuyển tiền nội bộ (Nợ 112x / Có 112x) sang sheet Chuyển tiền nội bộ
                </div>
                <div className="text-[11px] text-indigo-800 mt-0.5 leading-snug">
                  Tự động điền <strong>Tài khoản đi / Tài khoản đến</strong> theo chiều phát sinh (PS Nợ: TK hiện tại → TK đối ứng; PS Có: TK đối ứng → TK hiện tại) và tự khớp danh sách TK ngân hàng của công ty.
                </div>
              </div>
            </label>
          </div>

          {/* Software-specific Options */}
          {config.softwareTarget === 'MISA_SME' && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-slate-800">
                  Tùy chọn sổ sách MISA SME (Cột &ldquo;Hiển thị trên sổ&rdquo;)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Áp dụng cho chứng từ Thu/Chi tiền gửi, Phiếu Thu/Phiếu Chi tiền mặt và Chuyển tiền nội bộ khi nạp vào MISA SME.NET
                </div>
              </div>
              <select
                value={config.misaSmeSoSach || 'Sổ tài chính'}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    misaSmeSoSach: e.target.value as 'Sổ tài chính' | 'Sổ quản trị',
                  })
                }
                className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white font-medium text-slate-800"
              >
                <option value="Sổ tài chính">Sổ tài chính</option>
                <option value="Sổ quản trị">Sổ quản trị</option>
              </select>
            </div>
          )}

          {config.softwareTarget === 'SMART_PRO' && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 text-xs">
              <div>
                <div className="font-semibold text-slate-800">
                  Cấu hình Loại chứng từ Smart Pro (Cột LOAI_CT)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Xuất sẵn sheet gộp <span className="font-mono">SMARTPRO_CHUNG_TU_GOC</span> (nhập bằng phím F8 → Nhập phát sinh từ Excel) cùng 5 sheet tách riêng Báo Có, Báo Nợ, Phiếu Thu, Phiếu Chi, Chuyển tiền nội bộ và <span className="font-mono">SMARTPRO_DMDT_MOI</span>.
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    LOAI_CT Báo Có
                  </label>
                  <input
                    type="text"
                    value={config.smartProLoaiCtBaoCo || 'BC'}
                    onChange={(e) =>
                      setConfig({ ...config, smartProLoaiCtBaoCo: e.target.value.toUpperCase() })
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    LOAI_CT Báo Nợ
                  </label>
                  <input
                    type="text"
                    value={config.smartProLoaiCtBaoNo || 'BN'}
                    onChange={(e) =>
                      setConfig({ ...config, smartProLoaiCtBaoNo: e.target.value.toUpperCase() })
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    LOAI_CT Phiếu Thu
                  </label>
                  <input
                    type="text"
                    value={config.smartProLoaiCtPhieuThu || 'PT'}
                    onChange={(e) =>
                      setConfig({ ...config, smartProLoaiCtPhieuThu: e.target.value.toUpperCase() })
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    LOAI_CT Phiếu Chi
                  </label>
                  <input
                    type="text"
                    value={config.smartProLoaiCtPhieuChi || 'PC'}
                    onChange={(e) =>
                      setConfig({ ...config, smartProLoaiCtPhieuChi: e.target.value.toUpperCase() })
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    LOAI_CT Chuyển NB
                  </label>
                  <input
                    type="text"
                    value={config.smartProLoaiCtChuyenNoiBo || 'CTNB'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        smartProLoaiCtChuyenNoiBo: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Export Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Số tài khoản NH công ty (khớp {activeSoftware.shortName})
              </label>
              <input
                type="text"
                value={config.soTaiKhoan}
                onChange={(e) => setConfig({ ...config, soTaiKhoan: e.target.value })}
                className="w-full h-9 px-3 font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tên ngân hàng</label>
              <input
                type="text"
                value={config.tenNganHang}
                onChange={(e) => setConfig({ ...config, tenNganHang: e.target.value })}
                className="w-full h-9 px-3 border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Kỳ đối chiếu (tên file &amp; nhật ký)
              </label>
              <input
                type="text"
                value={config.kyDoiChieu}
                onChange={(e) => setConfig({ ...config, kyDoiChieu: e.target.value })}
                placeholder="VD: T11_2026"
                className="w-full h-9 px-3 font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Phương thức thanh toán mặc định
              </label>
              <input
                type="text"
                value={config.phuongThucThanhToan}
                onChange={(e) => setConfig({ ...config, phuongThucThanhToan: e.target.value })}
                className="w-full h-9 px-3 border border-slate-200 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Loại tiền</label>
                <input
                  type="text"
                  value={config.loaiTien}
                  onChange={(e) => setConfig({ ...config, loaiTien: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tỷ giá</label>
                <input
                  type="number"
                  value={config.tyGia}
                  onChange={(e) => setConfig({ ...config, tyGia: Number(e.target.value) || 1 })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tiền tố Báo Có</label>
                <input
                  type="text"
                  value={config.tienToBaoCo}
                  onChange={(e) => setConfig({ ...config, tienToBaoCo: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Số bắt đầu Báo Có</label>
                <input
                  type="number"
                  min={1}
                  value={config.soBatDauBaoCo}
                  onChange={(e) =>
                    setConfig({ ...config, soBatDauBaoCo: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tiền tố Báo Nợ</label>
                <input
                  type="text"
                  value={config.tienToBaoNo}
                  onChange={(e) => setConfig({ ...config, tienToBaoNo: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Số bắt đầu Báo Nợ</label>
                <input
                  type="number"
                  min={1}
                  value={config.soBatDauBaoNo}
                  onChange={(e) =>
                    setConfig({ ...config, soBatDauBaoNo: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tiền tố Phiếu Thu</label>
                <input
                  type="text"
                  value={config.tienToPhieuThu || 'PT'}
                  onChange={(e) => setConfig({ ...config, tienToPhieuThu: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Số bắt đầu Phiếu Thu</label>
                <input
                  type="number"
                  min={1}
                  value={config.soBatDauPhieuThu ?? 1}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      soBatDauPhieuThu: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tiền tố Phiếu Chi</label>
                <input
                  type="text"
                  value={config.tienToPhieuChi || 'PC'}
                  onChange={(e) => setConfig({ ...config, tienToPhieuChi: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Số bắt đầu Phiếu Chi</label>
                <input
                  type="number"
                  min={1}
                  value={config.soBatDauPhieuChi ?? 1}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      soBatDauPhieuChi: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tiền tố Chuyển NB</label>
                <input
                  type="text"
                  value={config.tienToChuyenNoiBo || 'CTNB'}
                  onChange={(e) => setConfig({ ...config, tienToChuyenNoiBo: e.target.value })}
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Số bắt đầu Chuyển NB</label>
                <input
                  type="number"
                  min={1}
                  value={config.soBatDauChuyenNoiBo ?? 1}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      soBatDauChuyenNoiBo: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full h-9 px-2.5 font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* Export Mode */}
          <div className="space-y-1.5 text-xs">
            <div className="font-medium text-slate-700">Chế độ xuất file Excel (.xlsx)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfig({ ...config, exportMode: 'COMBINED' })}
                className={`p-3 text-left rounded-lg border transition-colors ${
                  config.exportMode === 'COMBINED'
                    ? 'border-blue-700 bg-blue-50/60 text-blue-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">1 file tổng hợp 8 sheet</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Gồm đủ 8 sheet (KH, NCC, Báo Có, Báo Nợ, Phiếu Thu, Phiếu Chi, Chuyển tiền NB, Báo cáo ĐC) chuẩn {activeSoftware.shortName}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setConfig({ ...config, exportMode: 'SEPARATE' })}
                className={`p-3 text-left rounded-lg border transition-colors ${
                  config.exportMode === 'SEPARATE'
                    ? 'border-blue-700 bg-blue-50/60 text-blue-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">Xuất từng file .xlsx riêng lẻ</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Tách riêng từng file (gồm cả Phiếu Thu, Phiếu Chi &amp; Chuyển tiền nội bộ) để Import trực tiếp từng phân hệ {activeSoftware.shortName}
                </div>
              </button>
            </div>
          </div>

          {/* Post-Export Counter Update & Log Prompt */}
          {exportResult && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3 text-xs">
              <div className="flex items-start gap-2 text-emerald-900 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  Đã xuất thành công {exportResult.downloadedFiles.length} file Excel chuẩn {activeSoftware.name}!
                </span>
              </div>
              <div className="text-emerald-800 font-mono text-[11px]">
                File: {exportResult.downloadedFiles.join(', ')}
              </div>
              <div className="text-emerald-800 flex flex-wrap gap-x-2 gap-y-1">
                <span>Số chứng từ tiếp theo cho kỳ sau:</span>
                <span>
                  Báo Có{' '}
                  <strong className="font-mono">
                    {config.tienToBaoCo}
                    {String(exportResult.nextBaoCoNumber).padStart(4, '0')}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Báo Nợ{' '}
                  <strong className="font-mono">
                    {config.tienToBaoNo}
                    {String(exportResult.nextBaoNoNumber).padStart(4, '0')}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Phiếu Thu{' '}
                  <strong className="font-mono">
                    {config.tienToPhieuThu || 'PT'}
                    {String(exportResult.nextPhieuThuNumber).padStart(4, '0')}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Phiếu Chi{' '}
                  <strong className="font-mono">
                    {config.tienToPhieuChi || 'PC'}
                    {String(exportResult.nextPhieuChiNumber).padStart(4, '0')}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Chuyển NB{' '}
                  <strong className="font-mono">
                    {config.tienToChuyenNoiBo || 'CTNB'}
                    {String(exportResult.nextChuyenNoiBoNumber).padStart(4, '0')}
                  </strong>
                </span>
              </div>
              {savedLog ? (
                <div className="text-emerald-800 font-medium">
                  Đã cập nhật số chứng từ tiếp theo và lưu nhật ký kỳ {config.kyDoiChieu} vào{' '}
                  {storageMode === 'CLOUD' ? workspaceName : 'IndexedDB cục bộ'}.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSaveNextCountersAndLog()}
                  className="flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                >
                  <Save className="w-3.5 h-3.5" />
                  Cập nhật số chứng từ tiếp theo &amp; Lưu nhật ký kỳ đối chiếu
                </button>
              )}
            </div>
          )}
          {driveError && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{driveError}</span>
            </div>
          )}
          {driveMessage && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{driveMessage}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={!canExport || driveUploading}
            onClick={() => void handleExportToGoogleDrive()}
            className="flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            <FolderOpen className="w-4 h-4" />
            {driveUploading ? 'Đang tải lên Drive...' : 'Lưu lên Google Drive'}
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={handleExport}
            className="flex items-center gap-2 h-9 px-5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            <Download className="w-4 h-4" />
            Tải Excel {activeSoftware.shortName}
          </button>
        </div>
      </div>

      {/* Mandatory Confirmation Overlay when Overwriting Existing File(s) on Google Drive */}
      {pendingOverwrite && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Xác nhận ghi đè tệp trên Google Drive
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Các tệp sau đã tồn tại trong thư mục &ldquo;{pendingOverwrite.folderName}&rdquo; trên Google Drive:{' '}
                  <strong className="font-mono">{pendingOverwrite.overwriteNames.join(', ')}</strong>.
                  Bạn có chắc chắn muốn ghi đè bằng bản xuất mới này không?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingOverwrite(null)}
                className="h-8 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingOverwrite;
                  setPendingOverwrite(null);
                  void executeDriveUploads(target.folderId, target.folderName, target.files);
                }}
                className="h-8 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Xác nhận ghi đè
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

