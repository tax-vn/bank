import { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Download, FileSpreadsheet, Save, X } from 'lucide-react';
import type {
  AccountingSoftwareTarget,
  BankAccount,
  Company,
  MisaExportConfig,
  Partner,
  ReconciledRow,
  ValidationSummary,
} from '../types';
import { exportAccountingWorkbooks, type MisaExportResult } from '../utils/misaExportService';
import { bankAccountRepo } from '../services/storage/bankAccountRepo';
import { logRepo } from '../services/storage/logRepo';

interface MisaExportModalProps {
  isOpen: boolean;
  company: Company;
  bankAccount: BankAccount;
  rows: ReconciledRow[];
  newSessionPartners: Partner[];
  validation: ValidationSummary;
  autoMatchRate: number;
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
    desc: '5 sheet chuẩn MISA AMIS Online (KH, NCC, Thu/Chi tiền gửi)',
  },
  {
    id: 'MISA_SME',
    name: 'MISA SME.NET',
    shortName: 'MISA SME',
    desc: '5 sheet chuẩn MISA SME Desktop (kèm cột Hiển thị trên sổ)',
  },
  {
    id: 'SMART_PRO',
    name: 'Smart Pro (Năng Động)',
    shortName: 'Smart Pro',
    desc: 'Chuẩn CHUNG_TU_GOC + DMDT nhập Excel bằng phím F8',
  },
];

export function MisaExportModal({
  isOpen,
  company,
  bankAccount,
  rows,
  newSessionPartners,
  validation,
  autoMatchRate,
  onClose,
  onAfterCounterUpdated,
}: MisaExportModalProps) {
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
    phuongThucThanhToan: bankAccount.phuongThucThanhToanMacDinh,
    kyDoiChieu: defaultPeriod(),
    exportMode: 'COMBINED',
    misaSmeSoSach: 'Sổ tài chính',
    smartProLoaiCtBaoCo: 'BC',
    smartProLoaiCtBaoNo: 'BN',
  });

  const [overrideErrors, setOverrideErrors] = useState(false);
  const [exportResult, setExportResult] = useState<MisaExportResult | null>(null);
  const [savedLog, setSavedLog] = useState(false);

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
      phuongThucThanhToan: bankAccount.phuongThucThanhToanMacDinh,
      kyDoiChieu: defaultPeriod(),
      exportMode: prev.exportMode || 'COMBINED',
      misaSmeSoSach: prev.misaSmeSoSach || 'Sổ tài chính',
      smartProLoaiCtBaoCo: prev.smartProLoaiCtBaoCo || 'BC',
      smartProLoaiCtBaoNo: prev.smartProLoaiCtBaoNo || 'BN',
    }));
    setOverrideErrors(false);
    setExportResult(null);
    setSavedLog(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bankAccount]);

  if (!isOpen) return null;

  const activeSoftware =
    SOFTWARE_OPTIONS.find((s) => s.id === config.softwareTarget) || SOFTWARE_OPTIONS[0];

  const hasErrors =
    validation.totalBlockingErrors > 0 || validation.taxRiskRows.length > 0;
  const canExport = !hasErrors || overrideErrors;

  const baoCoCount = rows.filter((r) => r.credit > 0).length;
  const baoNoCount = rows.filter((r) => r.debit > 0).length;
  const newKhCount = newSessionPartners.filter(
    (p) => p.loai === 'KH' || p.loai === 'KH_NCC'
  ).length;
  const newNccCount = newSessionPartners.filter((p) => p.loai === 'NCC').length;

  const handleExport = () => {
    if (!canExport) return;
    const res = exportAccountingWorkbooks({
      company,
      rows,
      newSessionPartners,
      config,
      validation,
    });
    setExportResult(res);
  };

  const handleSaveNextCountersAndLog = async () => {
    if (!exportResult) return;
    await bankAccountRepo.updateVoucherCounters(
      bankAccount.id,
      exportResult.nextBaoCoNumber,
      exportResult.nextBaoNoNumber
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
                {company.tenVietTat} ({company.mst}) · {company.cheDoKeToan} · 5 sheet sạch tiêu đề dòng 1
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

          {/* Summary counts of 5 sheets */}
          {config.softwareTarget === 'SMART_PRO' ? (
            <div className="grid grid-cols-5 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50 text-xs">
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
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{rows.length}</div>
                <div className="text-[11px] text-slate-500">Báo cáo ĐC</div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-5 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50 text-xs">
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

          {/* Software-specific Options */}
          {config.softwareTarget === 'MISA_SME' && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-slate-800">
                  Tùy chọn sổ sách MISA SME (Cột &ldquo;Hiển thị trên sổ&rdquo;)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Áp dụng cho chứng từ Thu tiền gửi và Chi tiền gửi khi nạp vào MISA SME.NET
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
                  Xuất sẵn sheet gộp <span className="font-mono">SMARTPRO_CHUNG_TU_GOC</span> (nhập trực tiếp bằng phím F8 → Nhập phát sinh từ Excel) cùng sheet tách riêng Báo Có / Báo Nợ và <span className="font-mono">SMARTPRO_DMDT_MOI</span>.
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Mã LOAI_CT Báo Có (Thu NH)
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
                    Mã LOAI_CT Báo Nợ (Chi NH)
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
                <div className="font-semibold">1 file tổng hợp 5 sheet</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Gồm đủ 5 sheet chuẩn {activeSoftware.shortName} trong 1 file duy nhất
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
                  Tách riêng từng file để Import trực tiếp từng phân hệ {activeSoftware.shortName}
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
              <div className="text-emerald-800">
                Số chứng từ tiếp theo cho kỳ sau: Báo Có{' '}
                <strong className="font-mono">
                  {config.tienToBaoCo}
                  {String(exportResult.nextBaoCoNumber).padStart(4, '0')}
                </strong>
                {' · '}Báo Nợ{' '}
                <strong className="font-mono">
                  {config.tienToBaoNo}
                  {String(exportResult.nextBaoNoNumber).padStart(4, '0')}
                </strong>
              </div>
              {savedLog ? (
                <div className="text-emerald-800 font-medium">
                  Đã cập nhật số chứng từ tiếp theo và lưu nhật ký kỳ {config.kyDoiChieu} vào IndexedDB.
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
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={handleExport}
            className="flex items-center gap-2 h-9 px-5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            <Download className="w-4 h-4" />
            Xuất file Excel {activeSoftware.shortName}
          </button>
        </div>
      </div>
    </div>
  );
}

