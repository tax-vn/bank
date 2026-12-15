import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { Company, MappingRule, Partner } from '../types';
import type { MappingRuleInput } from '../services/storage/interfaces';
import {
  exportMappingRulesToExcel,
  parseMappingRulesExcelFile,
  type ParsedRulesExcelResult,
} from '../utils/mappingRulesExcel';

export type RulesImportMode = 'MERGE' | 'REPLACE';

interface RulesExcelActionsProps {
  company: Company | null;
  rules: MappingRule[];
  partners: Partner[];
  disabled?: boolean;
  /** Called when user confirms Excel import with validated items and chosen mode */
  onConfirmImport: (
    items: Omit<MappingRuleInput, 'companyId'>[],
    mode: RulesImportMode,
    parsed: ParsedRulesExcelResult
  ) => Promise<void>;
  onExportSuccess?: (message: string) => void;
  onError?: (err: unknown, fallbackMessage: string) => void;
}

export function RulesExcelActions({
  company,
  rules,
  partners,
  disabled = false,
  onConfirmImport,
  onExportSuccess,
  onError,
}: RulesExcelActionsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<ParsedRulesExcelResult | null>(null);
  const [importMode, setImportMode] = useState<RulesImportMode>('MERGE');
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);

  const handleExportClick = () => {
    try {
      const { fileName, exportedCount } = exportMappingRulesToExcel({
        company,
        rules,
        partners,
      });
      onExportSuccess?.(
        exportedCount > 0
          ? `Đã xuất ${exportedCount} quy tắc tự học ra file ${fileName}.`
          : `Đã tải file mẫu Excel quy tắc tự học (${fileName}).`
      );
    } catch (err) {
      onError?.(err, 'Không thể xuất file Excel quy tắc tự học.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsing(true);
    setShowSkippedDetails(false);
    setImportMode('MERGE');
    try {
      const parsed = await parseMappingRulesExcelFile(file, {
        company,
        partners,
        existingRules: rules,
      });
      setPreview(parsed);
    } catch (err) {
      onError?.(err, 'Không thể đọc file Excel quy tắc tự học.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirm = async () => {
    if (!preview || preview.validItems.length === 0) return;
    setImporting(true);
    try {
      await onConfirmImport(preview.validItems, importMode, preview);
      setPreview(null);
    } catch (err) {
      onError?.(err, 'Không thể nhập khẩu quy tắc từ file Excel.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      <div className="inline-flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={disabled || parsing || importing}
          onClick={handleExportClick}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          title={
            rules.length > 0
              ? `Xuất toàn bộ ${rules.length} quy tắc tự học ra file Excel (.xlsx)`
              : 'Tải file Excel mẫu để nhập quy tắc tự học'
          }
        >
          <Download className="w-3.5 h-3.5" />
          <span>{rules.length > 0 ? 'Xuất Excel' : 'Tải mẫu Excel'}</span>
        </button>

        <button
          type="button"
          disabled={disabled || parsing || importing || !company}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          title="Nhập quy tắc tự học hàng loạt từ file Excel (.xlsx, .xls, .csv)"
        >
          {parsing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Upload className="w-3.5 h-3.5" />
          )}
          <span>Nhập Excel</span>
        </button>
      </div>

      {/* Import Preview & Confirmation Modal */}
      {preview && (
        <div className="fixed inset-0 z-[70] bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Xác nhận nhập khẩu Quy tắc tự học từ Excel
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    File: <strong className="text-slate-700">{preview.fileName}</strong> · Sheet:{' '}
                    <span className="font-mono">{preview.sheetName}</span>
                    {company ? ` · Công ty ${company.tenVietTat}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={() => setPreview(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/60">
                  <div className="text-[11px] text-emerald-700 font-medium">Hợp lệ sẵn sàng</div>
                  <div className="text-lg font-bold text-emerald-900 tabular-nums mt-0.5">
                    {preview.validItems.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/60">
                  <div className="text-[11px] text-blue-700 font-medium">Thêm mới</div>
                  <div className="text-lg font-bold text-blue-900 tabular-nums mt-0.5">
                    {preview.newCount}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50/60">
                  <div className="text-[11px] text-indigo-700 font-medium">Cập nhật đè</div>
                  <div className="text-lg font-bold text-indigo-900 tabular-nums mt-0.5">
                    {preview.updateCount}
                  </div>
                </div>
                <div
                  className={`p-3 rounded-lg border ${
                    preview.skippedRows.length > 0
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] text-slate-600 font-medium">Bỏ qua / Lỗi</div>
                  <div
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      preview.skippedRows.length > 0 ? 'text-amber-800' : 'text-slate-700'
                    }`}
                  >
                    {preview.skippedRows.length}
                  </div>
                </div>
              </div>

              {/* Helpful notes */}
              {preview.restoredLeadingZeroCount > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Hệ thống tự động khôi phục số <strong>0</strong> ở đầu cho{' '}
                    <strong>{preview.restoredLeadingZeroCount}</strong> mã số thuế đối tượng khớp với
                    danh mục hiện có.
                  </span>
                </div>
              )}

              {preview.duplicateInFileCount > 0 && (
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                  Có <strong>{preview.duplicateInFileCount}</strong> dòng trùng Từ khóa / STK ngay
                  trong file Excel — hệ thống tự động gộp và lấy dòng cuối cùng.
                </div>
              )}

              {preview.unmatchedPartnerCodes.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    Có <strong>{preview.unmatchedPartnerCodes.length}</strong> Mã đối tượng chưa có
                    trong danh mục hiện tại của công ty (VD:{' '}
                    <span className="font-mono">
                      {preview.unmatchedPartnerCodes.slice(0, 5).join(', ')}
                      {preview.unmatchedPartnerCodes.length > 5 ? '...' : ''}
                    </span>
                    ). Quy tắc vẫn có thể nhập, nhưng bạn nên nạp Danh mục Đối tượng tương ứng để hệ
                    thống hiển thị đầy đủ tên.
                  </div>
                </div>
              )}

              {/* Skipped rows details */}
              {preview.skippedRows.length > 0 && (
                <div className="border border-amber-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSkippedDetails((v) => !v)}
                    className="w-full px-3.5 py-2 bg-amber-50 hover:bg-amber-100/70 flex items-center justify-between text-left font-semibold text-amber-900"
                  >
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      Chi tiết {preview.skippedRows.length} dòng bị bỏ qua (từ khóa không hợp lệ hoặc
                      thiếu cột)
                    </span>
                    <span className="text-[11px] underline">
                      {showSkippedDetails ? 'Ẩn bớt' : 'Xem chi tiết'}
                    </span>
                  </button>
                  {showSkippedDetails && (
                    <div className="max-h-40 overflow-y-auto divide-y divide-amber-100 bg-white">
                      {preview.skippedRows.slice(0, 50).map((s, idx) => (
                        <div key={idx} className="px-3.5 py-1.5 flex items-start gap-2 text-[11px]">
                          <span className="font-mono text-slate-500 shrink-0">
                            Dòng {s.rowNumber}:
                          </span>
                          <span className="font-mono font-semibold text-slate-800 shrink-0 max-w-[160px] truncate">
                            {s.pattern || '(Trống)'}
                          </span>
                          <span className="text-red-700">{s.reason}</span>
                        </div>
                      ))}
                      {preview.skippedRows.length > 50 && (
                        <div className="px-3.5 py-1.5 text-[11px] text-slate-500 italic">
                          ...và {preview.skippedRows.length - 50} dòng lỗi khác.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Import Mode Selector */}
              {preview.validItems.length > 0 ? (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-800">Chế độ nhập khẩu:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        importMode === 'MERGE'
                          ? 'border-blue-600 bg-blue-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="rulesImportMode"
                          checked={importMode === 'MERGE'}
                          onChange={() => setImportMode('MERGE')}
                          className="text-blue-700 focus:ring-blue-600"
                        />
                        <span className="font-semibold text-slate-900">
                          Gộp &amp; Cập nhật (Khuyên dùng)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1 pl-5 leading-snug">
                        Giữ nguyên các quy tắc đang có, thêm mới và cập nhật những dòng trùng Từ khóa
                        / STK.
                      </p>
                    </label>

                    <label
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        importMode === 'REPLACE'
                          ? 'border-red-500 bg-red-50/40'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="rulesImportMode"
                          checked={importMode === 'REPLACE'}
                          onChange={() => setImportMode('REPLACE')}
                          className="text-red-600 focus:ring-red-500"
                        />
                        <span className="font-semibold text-slate-900">
                          Thay thế toàn bộ ({rules.length} quy tắc cũ)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1 pl-5 leading-snug">
                        Xóa các quy tắc cũ không có trong file Excel này, đồng bộ đúng theo danh sách
                        mới.
                      </p>
                    </label>
                  </div>

                  {/* Preview Sample Rows */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      Xem trước ({Math.min(6, preview.validItems.length)} /{' '}
                      {preview.validItems.length} quy tắc hợp lệ)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-1.5 px-2.5 font-medium">Từ khóa / STK</th>
                            <th className="py-1.5 px-2.5 font-medium">Loại khớp</th>
                            <th className="py-1.5 px-2.5 font-medium">Mã ĐT</th>
                            <th className="py-1.5 px-2.5 font-medium">TK Nợ / Có</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {preview.validItems.slice(0, 6).map((item) => (
                            <tr key={item.pattern}>
                              <td className="py-1.5 px-2.5 font-mono font-medium text-slate-900">
                                {item.pattern}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap">
                                {item.matchType === 'COUNTERPARTY_STK'
                                  ? 'STK đối ứng'
                                  : 'Từ khóa diễn giải'}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono font-semibold text-blue-700 whitespace-nowrap">
                                {item.maDoiTuong}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                                {item.tkNoGoiY || item.tkCoGoiY
                                  ? `${item.tkNoGoiY || '—'} / ${item.tkCoGoiY || '—'}`
                                  : 'Mặc định'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-center">
                  Không có quy tắc hợp lệ nào trong file Excel này để nhập khẩu. Vui lòng kiểm tra
                  lại các dòng lỗi ở trên.
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={() => setPreview(null)}
                className="h-8 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={importing || preview.validItems.length === 0}
                onClick={() => void handleConfirm()}
                className={`inline-flex items-center gap-1.5 h-8 px-4 text-xs font-semibold text-white rounded-lg disabled:opacity-50 ${
                  importMode === 'REPLACE'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {importing
                  ? 'Đang lưu quy tắc...'
                  : importMode === 'REPLACE'
                  ? `Thay thế bằng ${preview.validItems.length} quy tắc`
                  : `Xác nhận nhập ${preview.validItems.length} quy tắc`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
