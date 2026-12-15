import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Filter,
  Play,
  Sparkles,
} from 'lucide-react';
import type { BankAccount, ColumnMappingConfig, InvoiceDirection } from '../types';
import {
  detectBankStatementStructure,
  type StandardStatementField,
} from '../utils/bankStatementDetector';
import {
  detectInvoiceColumns,
  detectInvoiceColumnsAtRow,
  extractInvoicesDetailed,
  type InvoiceAmountMode,
  type InvoiceField,
  type InvoiceMappingConfig,
  type RawSheetData,
} from '../utils/excelParsers';
import { formatCurrencyVN } from '../utils/normalizeVN';

const STATEMENT_FIELD_META: {
  key: StandardStatementField;
  label: string;
  required?: boolean;
}[] = [
  { key: 'transactionDate', label: 'Ngày giao dịch (*)', required: true },
  { key: 'description', label: 'Diễn giải / Nội dung (*)', required: true },
  { key: 'debit', label: 'Phát sinh Nợ (Chi)' },
  { key: 'credit', label: 'Phát sinh Có (Thu)' },
  { key: 'amount', label: 'Cột Số tiền gộp (nếu không tách Nợ/Có)' },
  { key: 'dcFlag', label: 'Cờ Nợ/Có (D/C)' },
  { key: 'refNo', label: 'Số chứng từ / Mã GD NH' },
  { key: 'balance', label: 'Số dư sau giao dịch' },
  { key: 'counterpartyAccount', label: 'STK đối ứng (nếu có)' },
  { key: 'counterpartyName', label: 'Tên đối ứng / Thụ hưởng' },
  { key: 'counterpartyBank', label: 'Ngân hàng đối ứng' },
];

function getInvoiceFieldMeta(
  direction: InvoiceDirection,
  amountMode: InvoiceAmountMode
): { key: InvoiceField; label: string; required?: boolean }[] {
  const isBuy = direction === 'MUA_VAO';
  const base: { key: InvoiceField; label: string; required?: boolean }[] = [
    {
      key: 'mst',
      label: isBuy ? 'MST người bán / NCC (*)' : 'MST người mua / KH (*)',
      required: true,
    },
    {
      key: 'tenDoiTuong',
      label: isBuy ? 'Tên người bán / NCC (*)' : 'Tên người mua / KH (*)',
      required: true,
    },
    { key: 'soHoaDon', label: 'Số hóa đơn (*)', required: true },
    { key: 'kyHieu', label: 'Ký hiệu hóa đơn (tùy chọn)' },
    { key: 'ngayHoaDon', label: 'Ngày hóa đơn' },
  ];

  if (amountMode === 'SUM_NET_AND_VAT') {
    base.push(
      { key: 'tienChuaThue', label: 'Tiền hàng chưa thuế (*)', required: true },
      { key: 'tienThueGtgt', label: 'Tiền thuế GTGT' }
    );
  } else {
    base.push({
      key: 'tongTien',
      label: 'Tổng tiền thanh toán (*)',
      required: true,
    });
  }

  base.push({
    key: 'trangThai',
    label: 'Trạng thái hóa đơn (lọc hủy/thay thế)',
  });

  return base;
}

interface ColumnMapperProps {
  bankAccount: BankAccount;
  statementFile: RawSheetData;
  buyInvoiceFile: RawSheetData | null;
  sellInvoiceFile: RawSheetData | null;
  onBack: () => void;
  onConfirmAndReconcile: (params: {
    statementConfig: ColumnMappingConfig;
    buyInvoiceConfig: InvoiceMappingConfig | null;
    sellInvoiceConfig: InvoiceMappingConfig | null;
    saveMappingToAccount: boolean;
  }) => Promise<void>;
}

function colLetter(idx: number): string {
  let n = idx;
  let str = '';
  while (n >= 0) {
    str = String.fromCharCode((n % 26) + 65) + str;
    n = Math.floor(n / 26) - 1;
  }
  return str;
}

export function ColumnMapper({
  bankAccount,
  statementFile,
  buyInvoiceFile,
  sellInvoiceFile,
  onBack,
  onConfirmAndReconcile,
}: ColumnMapperProps) {
  // Run bank statement auto-detector verbatim
  const autoDetected = useMemo(
    () => detectBankStatementStructure(statementFile.rows),
    [statementFile.rows]
  );

  // Merge with saved bankAccount.columnMappingConfig if column indices are valid for this file
  const initialStatementState = useMemo(() => {
    const saved = bankAccount.columnMappingConfig;
    const maxCols = Math.max(...statementFile.rows.slice(0, 30).map((r) => r.length), 0);

    if (
      saved &&
      saved.headerRowIndex < statementFile.rows.length &&
      autoDetected.confidence < 100
    ) {
      const mergedMap: Partial<Record<StandardStatementField, number>> = {
        ...autoDetected.columnMap,
      };
      for (const [k, v] of Object.entries(saved.columnMap)) {
        const key = k as StandardStatementField;
        if (mergedMap[key] === undefined && typeof v === 'number' && v < maxCols) {
          mergedMap[key] = v;
        }
      }
      return {
        headerRowIndex:
          autoDetected.confidence > 0 ? autoDetected.headerRowIndex : saved.headerRowIndex,
        columnMap: mergedMap,
        usedSavedConfig: true,
      };
    }

    return {
      headerRowIndex: autoDetected.headerRowIndex,
      columnMap: { ...autoDetected.columnMap },
      usedSavedConfig: false,
    };
  }, [autoDetected, bankAccount.columnMappingConfig, statementFile.rows]);

  const [stmtHeaderRow, setStmtHeaderRow] = useState<number>(initialStatementState.headerRowIndex);
  const [stmtMap, setStmtMap] = useState<Partial<Record<StandardStatementField, number>>>(
    initialStatementState.columnMap
  );
  const [saveToBankAccount, setSaveToBankAccount] = useState(true);

  // Independent Buy Invoice auto-detection
  const autoBuy = useMemo(
    () => (buyInvoiceFile ? detectInvoiceColumns(buyInvoiceFile.rows, 'MUA_VAO') : null),
    [buyInvoiceFile]
  );
  const [buyConfig, setBuyConfig] = useState<InvoiceMappingConfig>({
    headerRowIndex: autoBuy?.headerRowIndex ?? 0,
    columnMap: autoBuy?.columnMap ?? {},
    amountMode: autoBuy?.amountMode ?? 'TOTAL_COLUMN',
  });

  // Independent Sell Invoice auto-detection
  const autoSell = useMemo(
    () => (sellInvoiceFile ? detectInvoiceColumns(sellInvoiceFile.rows, 'BAN_RA') : null),
    [sellInvoiceFile]
  );
  const [sellConfig, setSellConfig] = useState<InvoiceMappingConfig>({
    headerRowIndex: autoSell?.headerRowIndex ?? 0,
    columnMap: autoSell?.columnMap ?? {},
    amountMode: autoSell?.amountMode ?? 'TOTAL_COLUMN',
  });

  const [activeInvoiceTab, setActiveInvoiceTab] = useState<InvoiceDirection>(() =>
    buyInvoiceFile ? 'MUA_VAO' : 'BAN_RA'
  );
  const [running, setRunning] = useState(false);

  const stmtHeaders = useMemo(() => {
    const row = statementFile.rows[stmtHeaderRow] ?? [];
    return row.map((cell, idx) => ({
      idx,
      label: `Cột ${colLetter(idx)}: ${String(cell ?? '').trim() || '(Trống)'}`,
    }));
  }, [statementFile.rows, stmtHeaderRow]);

  // Live preview extraction for Buy & Sell invoices
  const buyPreview = useMemo(() => {
    if (!buyInvoiceFile) return null;
    return extractInvoicesDetailed(buyInvoiceFile.rows, buyConfig, 'MUA_VAO');
  }, [buyInvoiceFile, buyConfig]);

  const sellPreview = useMemo(() => {
    if (!sellInvoiceFile) return null;
    return extractInvoicesDetailed(sellInvoiceFile.rows, sellConfig, 'BAN_RA');
  }, [sellInvoiceFile, sellConfig]);

  const liveWarnings = useMemo(() => {
    const w: string[] = [];
    if (stmtMap.transactionDate === undefined) w.push('Sao kê: Thiếu cột Ngày giao dịch.');
    if (stmtMap.description === undefined) w.push('Sao kê: Thiếu cột Diễn giải / Nội dung.');
    const hasDC = stmtMap.debit !== undefined && stmtMap.credit !== undefined;
    const hasAmt = stmtMap.amount !== undefined;
    if (!hasDC && !hasAmt) {
      w.push('Sao kê: Thiếu cặp cột Phát sinh Nợ / Phát sinh Có (hoặc cột Số tiền gộp).');
    }
    return w;
  }, [stmtMap]);

  const getInvoiceWarnings = (
    file: RawSheetData | null,
    cfg: InvoiceMappingConfig,
    label: string
  ): string[] => {
    if (!file) return [];
    const w: string[] = [];
    if (cfg.amountMode === 'TOTAL_COLUMN' && cfg.columnMap.tongTien === undefined) {
      w.push(`${label}: Chưa chọn cột Tổng tiền thanh toán (hoặc chuyển sang chế độ Tự cộng Tiền chưa thuế + Thuế GTGT).`);
    }
    if (cfg.amountMode === 'SUM_NET_AND_VAT' && cfg.columnMap.tienChuaThue === undefined) {
      w.push(`${label}: Chưa chọn cột Tiền hàng chưa thuế để cộng với Thuế GTGT.`);
    }
    if (cfg.columnMap.soHoaDon === undefined) {
      w.push(`${label}: Nên chọn cột Số hóa đơn để khớp chính xác theo số HĐ.`);
    }
    return w;
  };

  const buyWarnings = useMemo(
    () => getInvoiceWarnings(buyInvoiceFile, buyConfig, 'HĐ Mua vào'),
    [buyInvoiceFile, buyConfig]
  );
  const sellWarnings = useMemo(
    () => getInvoiceWarnings(sellInvoiceFile, sellConfig, 'HĐ Bán ra'),
    [sellInvoiceFile, sellConfig]
  );

  const canRun = liveWarnings.length === 0;

  const handleRun = async () => {
    if (!canRun) return;
    setRunning(true);
    try {
      await onConfirmAndReconcile({
        statementConfig: {
          headerRowIndex: stmtHeaderRow,
          columnMap: stmtMap,
          detectedBankCode: autoDetected.detectedBankCode,
          detectedBankName: autoDetected.detectedBankName,
        },
        buyInvoiceConfig: buyInvoiceFile ? buyConfig : null,
        sellInvoiceConfig: sellInvoiceFile ? sellConfig : null,
        saveMappingToAccount: saveToBankAccount,
      });
    } finally {
      setRunning(false);
    }
  };

  const renderInvoiceMappingPanel = (params: {
    direction: InvoiceDirection;
    file: RawSheetData;
    config: InvoiceMappingConfig;
    onChangeConfig: (next: InvoiceMappingConfig) => void;
    preview: ReturnType<typeof extractInvoicesDetailed> | null;
    warnings: string[];
  }) => {
    const isBuy = params.direction === 'MUA_VAO';
    const headerRow = params.file.rows[params.config.headerRowIndex] ?? [];
    const headers = headerRow.map((cell, idx) => ({
      idx,
      label: `Cột ${colLetter(idx)}: ${String(cell ?? '').trim() || '(Trống)'}`,
    }));
    const fieldsMeta = getInvoiceFieldMeta(params.direction, params.config.amountMode);
    const validInvoices = params.preview?.invoices ?? [];
    const excludedCancelled = params.preview?.excludedCancelledCount ?? 0;

    return (
      <div className="space-y-4">
        {/* Panel Top Meta */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-100">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {isBuy ? (
                <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
              ) : (
                <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <h3 className="text-sm font-semibold text-slate-900">
                {isBuy ? 'Cấu hình cột HĐ Mua vào' : 'Cấu hình cột HĐ Bán ra'}:{' '}
                <span className="font-normal text-slate-700">{params.file.fileName}</span>
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>
                Sheet: <strong className="text-slate-900">{params.file.selectedSheet}</strong>
              </span>
              <span className="text-slate-300">·</span>
              <span className={isBuy ? 'text-rose-700 font-medium' : 'text-emerald-700 font-medium'}>
                {isBuy
                  ? 'Gán mặc định: MUA_VAO (Đối chiếu Phát sinh Nợ — Chi tiền)'
                  : 'Gán mặc định: BAN_RA (Đối chiếu Phát sinh Có — Thu tiền)'}
              </span>
              <span className="text-slate-300">·</span>
              <span>
                Hợp lệ:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {validInvoices.length}
                </strong>{' '}
                hóa đơn
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-600 whitespace-nowrap">Dòng tiêu đề cột:</label>
            <select
              value={params.config.headerRowIndex}
              onChange={(e) => {
                const nextRow = Number(e.target.value);
                const reDetected = detectInvoiceColumnsAtRow(
                  params.file.rows,
                  nextRow,
                  params.direction
                );
                params.onChangeConfig({
                  headerRowIndex: nextRow,
                  columnMap: reDetected.columnMap,
                  amountMode: reDetected.amountMode,
                });
              }}
              className="h-8 px-2.5 border border-slate-200 rounded-md bg-white font-mono text-xs max-w-[300px]"
            >
              {params.file.rows.slice(0, 15).map((r, idx) => (
                <option key={idx} value={idx}>
                  Dòng {idx + 1}: {r.filter(Boolean).slice(0, 3).join(' | ').slice(0, 48) || '(Trống)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Excluded Cancelled/Replaced Notice & Warnings */}
        {excludedCancelled > 0 && (
          <div className="flex items-center gap-2 px-3.5 py-2 text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg">
            <Filter className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <span>
              Đã tự động loại bỏ{' '}
              <strong className="font-mono tabular-nums">{excludedCancelled}</strong> hóa đơn
              hủy/thay thế (và các dòng tổng cộng cuối bảng).
            </span>
          </div>
        )}

        {params.warnings.length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
            {params.warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Amount Calculation Mode Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <div className="text-xs font-medium text-slate-700">
            Cách lấy Tổng tiền thanh toán trên bảng kê:
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-800">
              <input
                type="radio"
                name={`amountMode_${params.direction}`}
                checked={params.config.amountMode === 'TOTAL_COLUMN'}
                onChange={() =>
                  params.onChangeConfig({
                    ...params.config,
                    amountMode: 'TOTAL_COLUMN',
                  })
                }
                className="text-blue-700"
              />
              <span>Dùng cột Tổng tiền thanh toán</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-800">
              <input
                type="radio"
                name={`amountMode_${params.direction}`}
                checked={params.config.amountMode === 'SUM_NET_AND_VAT'}
                onChange={() =>
                  params.onChangeConfig({
                    ...params.config,
                    amountMode: 'SUM_NET_AND_VAT',
                  })
                }
                className="text-blue-700"
              />
              <span>Tự cộng Tiền chưa thuế + Tiền thuế GTGT</span>
            </label>
          </div>
        </div>

        {/* Column Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {fieldsMeta.map((field) => (
            <div key={field.key}>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                {field.label}
              </label>
              <select
                value={params.config.columnMap[field.key] ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextMap = { ...params.config.columnMap };
                  if (val === '') delete nextMap[field.key];
                  else nextMap[field.key] = Number(val);
                  params.onChangeConfig({
                    ...params.config,
                    columnMap: nextMap,
                  });
                }}
                className={`w-full h-8 px-2.5 text-xs border rounded-md bg-white ${
                  field.required && params.config.columnMap[field.key] === undefined
                    ? 'border-amber-400 bg-amber-50/40'
                    : 'border-slate-200'
                }`}
              >
                <option value="">-- Không dùng / Chưa chọn --</option>
                {headers.map((h) => (
                  <option key={h.idx} value={h.idx}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        {/* Live Parsed Invoice Preview */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-600">
            Xem trước dữ liệu sau khi làm sạch (5 hóa đơn hợp lệ đầu tiên — số 0 đầu số HĐ đã tự chuẩn hóa):
          </div>
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-1.5 px-2.5 font-medium">Ký hiệu</th>
                  <th className="py-1.5 px-2.5 font-medium">Số HĐ</th>
                  <th className="py-1.5 px-2.5 font-medium">Ngày HĐ</th>
                  <th className="py-1.5 px-2.5 font-medium">
                    {isBuy ? 'MST người bán' : 'MST người mua'}
                  </th>
                  <th className="py-1.5 px-2.5 font-medium">
                    {isBuy ? 'Tên người bán' : 'Tên người mua'}
                  </th>
                  <th className="py-1.5 px-2.5 font-medium text-right">Tổng tiền thanh toán</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {validInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-400">
                      Chưa đọc được hóa đơn hợp lệ nào. Hãy kiểm tra lại Dòng tiêu đề cột và cột Tổng tiền.
                    </td>
                  </tr>
                ) : (
                  validInvoices.slice(0, 5).map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-1.5 px-2.5 font-mono text-slate-500 whitespace-nowrap">
                        {inv.kyHieu || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {inv.soHoaDon || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {inv.ngayHoaDon || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {inv.mst || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 max-w-xs truncate text-slate-800">
                        {inv.tenDoiTuong || '—'}
                      </td>
                      <td
                        className={`py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          isBuy ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrencyVN(inv.tongTien)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const hasBothInvoices = Boolean(buyInvoiceFile && sellInvoiceFile);
  const currentInvoiceTab: InvoiceDirection = hasBothInvoices
    ? activeInvoiceTab
    : buyInvoiceFile
    ? 'MUA_VAO'
    : 'BAN_RA';

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Quay lại
          </button>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Nhận diện Cột Sao kê &amp; Bảng kê Hóa đơn
            </h1>
            <p className="text-xs text-slate-500">
              Tài khoản{' '}
              <span className="font-mono font-medium text-slate-800">{bankAccount.soTaiKhoan}</span>{' '}
              · {bankAccount.tenNganHang}
              {(buyPreview || sellPreview) && (
                <>
                  {' · '}
                  <span className="text-slate-700 font-medium">
                    HĐ Mua vào: <span className="font-mono tabular-nums">{buyPreview?.invoices.length ?? 0}</span>
                    {' | '}
                    HĐ Bán ra: <span className="font-mono tabular-nums">{sellPreview?.invoices.length ?? 0}</span>
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!canRun || running}
          onClick={() => void handleRun()}
          className="flex items-center gap-2 h-10 px-5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4" />
          {running ? 'Đang chạy đối chiếu 3 tầng...' : 'Chạy Đối chiếu Tự động 3 Tầng'}
        </button>
      </div>

      {/* Bank Statement Detection Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Sao kê Ngân hàng: {statementFile.fileName}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mt-1">
              <span>
                Ngân hàng nhận diện:{' '}
                <strong className="text-slate-900">{autoDetected.detectedBankName}</strong>
              </span>
              <span className="text-slate-300">·</span>
              <span>
                Độ tin cậy:{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    autoDetected.confidence >= 75 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {autoDetected.confidence}%
                </strong>
              </span>
              <span className="text-slate-300">·</span>
              <span>
                Tự động cắt bỏ <strong className="font-mono">{stmtHeaderRow}</strong> dòng tiêu đề thừa phía trên
              </span>
              {initialStatementState.usedSavedConfig && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-blue-700">Kết hợp cấu hình đã lưu kỳ trước</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-600 whitespace-nowrap">Dòng tiêu đề cột:</label>
            <select
              value={stmtHeaderRow}
              onChange={(e) => setStmtHeaderRow(Number(e.target.value))}
              className="h-8 px-2.5 border border-slate-200 rounded-md bg-white font-mono text-xs"
            >
              {statementFile.rows.slice(0, 25).map((r, idx) => (
                <option key={idx} value={idx}>
                  Dòng {idx + 1}: {r.filter(Boolean).slice(0, 3).join(' | ').slice(0, 50)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {(autoDetected.warnings.length > 0 || liveWarnings.length > 0) && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
            {liveWarnings.length > 0 ? (
              liveWarnings.map((w, i) => (
                <div key={i} className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>{w}</span>
                </div>
              ))
            ) : (
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Đã ánh xạ đủ các cột cốt lõi.</span>
              </div>
            )}
          </div>
        )}

        {/* Column Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {STATEMENT_FIELD_META.map((field) => (
            <div key={field.key}>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                {field.label}
              </label>
              <select
                value={stmtMap[field.key] ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setStmtMap((prev) => {
                    const next = { ...prev };
                    if (val === '') delete next[field.key];
                    else next[field.key] = Number(val);
                    return next;
                  });
                }}
                className={`w-full h-8 px-2.5 text-xs border rounded-md bg-white ${
                  field.required && stmtMap[field.key] === undefined
                    ? 'border-red-400 bg-red-50/40'
                    : 'border-slate-200'
                }`}
              >
                <option value="">-- Không dùng / Chưa chọn --</option>
                {stmtHeaders.map((h) => (
                  <option key={h.idx} value={h.idx}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-600 pt-1">
          <input
            type="checkbox"
            checked={saveToBankAccount}
            onChange={(e) => setSaveToBankAccount(e.target.checked)}
            className="rounded border-slate-300 text-blue-700"
          />
          Lưu cấu hình ghép cột này cho tài khoản {bankAccount.soTaiKhoan} để tự động áp dụng các kỳ sau
        </label>

        {/* Preview first 5 data rows */}
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 px-2.5 font-medium">Ngày GD</th>
                <th className="py-1.5 px-2.5 font-medium">Số CT</th>
                <th className="py-1.5 px-2.5 font-medium">Diễn giải</th>
                <th className="py-1.5 px-2.5 font-medium text-right">Nợ (Chi)</th>
                <th className="py-1.5 px-2.5 font-medium text-right">Có (Thu)</th>
                <th className="py-1.5 px-2.5 font-medium">Đối ứng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {statementFile.rows.slice(stmtHeaderRow + 1, stmtHeaderRow + 7).map((r, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                    {stmtMap.transactionDate !== undefined ? String(r[stmtMap.transactionDate] ?? '') : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 font-mono whitespace-nowrap text-slate-500">
                    {stmtMap.refNo !== undefined ? String(r[stmtMap.refNo] ?? '') : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 max-w-md truncate">
                    {stmtMap.description !== undefined ? String(r[stmtMap.description] ?? '') : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-red-700">
                    {stmtMap.debit !== undefined ? String(r[stmtMap.debit] ?? '') : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-emerald-700">
                    {stmtMap.credit !== undefined ? String(r[stmtMap.credit] ?? '') : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 max-w-xs truncate text-slate-500">
                    {stmtMap.counterpartyName !== undefined ? String(r[stmtMap.counterpartyName] ?? '') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Independent Invoice Mapping Panels (Buy / Sell) */}
      {(buyInvoiceFile || sellInvoiceFile) && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {hasBothInvoices && (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
              <button
                type="button"
                onClick={() => setActiveInvoiceTab('MUA_VAO')}
                className={`inline-flex items-center gap-2 h-9 px-3.5 text-xs font-semibold rounded-lg border transition-colors ${
                  currentInvoiceTab === 'MUA_VAO'
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-rose-600" />
                <span>Cấu hình cột HĐ Mua vào</span>
                <span className="font-mono tabular-nums text-[11px] opacity-80">
                  ({buyPreview?.invoices.length ?? 0})
                </span>
                {buyWarnings.length > 0 && (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveInvoiceTab('BAN_RA')}
                className={`inline-flex items-center gap-2 h-9 px-3.5 text-xs font-semibold rounded-lg border transition-colors ${
                  currentInvoiceTab === 'BAN_RA'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
                <span>Cấu hình cột HĐ Bán ra</span>
                <span className="font-mono tabular-nums text-[11px] opacity-80">
                  ({sellPreview?.invoices.length ?? 0})
                </span>
                {sellWarnings.length > 0 && (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                )}
              </button>
            </div>
          )}

          {currentInvoiceTab === 'MUA_VAO' && buyInvoiceFile &&
            renderInvoiceMappingPanel({
              direction: 'MUA_VAO',
              file: buyInvoiceFile,
              config: buyConfig,
              onChangeConfig: setBuyConfig,
              preview: buyPreview,
              warnings: buyWarnings,
            })}

          {currentInvoiceTab === 'BAN_RA' && sellInvoiceFile &&
            renderInvoiceMappingPanel({
              direction: 'BAN_RA',
              file: sellInvoiceFile,
              config: sellConfig,
              onChangeConfig: setSellConfig,
              preview: sellPreview,
              warnings: sellWarnings,
            })}
        </section>
      )}
    </div>
  );
}
