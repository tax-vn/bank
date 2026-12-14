import { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Download, FileSpreadsheet, Save, X } from 'lucide-react';
import type {
  BankAccount,
  Company,
  MisaExportConfig,
  Partner,
  ReconciledRow,
  ValidationSummary,
} from '../types';
import { exportMisaAmisWorkbooks, type MisaExportResult } from '../utils/misaExportService';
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
  });

  const [overrideErrors, setOverrideErrors] = useState(false);
  const [exportResult, setExportResult] = useState<MisaExportResult | null>(null);
  const [savedLog, setSavedLog] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setConfig({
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
    });
    setOverrideErrors(false);
    setExportResult(null);
    setSavedLog(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bankAccount]);

  if (!isOpen) return null;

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
    const res = exportMisaAmisWorkbooks({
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
                Xuất File Excel Chuẩn Import MISA AMIS Kế toán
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
          {/* Summary counts of 5 sheets */}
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
                    Có <strong>{validation.missingPartnerRows.length}</strong> dòng tài khoản 131/331/141 thiếu hoặc sai Mã đối tượng (MISA AMIS sẽ báo lỗi khi Import).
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

          {/* Export Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Số tài khoản NH công ty (khớp MISA)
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
              <label className="block font-medium text-slate-700 mb-1">Kỳ đối chiếu (tên file &amp; nhật ký)</label>
              <input
                type="text"
                value={config.kyDoiChieu}
                onChange={(e) => setConfig({ ...config, kyDoiChieu: e.target.value })}
                placeholder="VD: T11_2026"
                className="w-full h-9 px-3 font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Phương thức thanh toán mặc định</label>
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
                  Gồm đủ 5 sheet chuẩn MISA AMIS trong 1 file duy nhất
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
                  Tách riêng từng file để Import trực tiếp từng phân hệ MISA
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
                  Đã xuất thành công {exportResult.downloadedFiles.length} file Excel chuẩn MISA AMIS!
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
            Xuất file Excel MISA AMIS
          </button>
        </div>
      </div>
    </div>
  );
}
