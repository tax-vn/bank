import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Play, Sparkles } from 'lucide-react';
import type { BankAccount, ColumnMappingConfig } from '../types';
import {
  detectBankStatementStructure,
  type StandardStatementField,
} from '../utils/bankStatementDetector';
import {
  detectInvoiceColumns,
  type InvoiceField,
  type RawSheetData,
} from '../utils/excelParsers';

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

const INVOICE_FIELD_META: { key: InvoiceField; label: string; required?: boolean }[] = [
  { key: 'mst', label: 'Mã số thuế (MST) (*)', required: true },
  { key: 'tenDoiTuong', label: 'Tên đối tượng (*)', required: true },
  { key: 'soHoaDon', label: 'Số hóa đơn (*)', required: true },
  { key: 'ngayHoaDon', label: 'Ngày hóa đơn' },
  { key: 'tongTien', label: 'Tổng tiền thanh toán (*)', required: true },
  { key: 'loai', label: 'Loại (Mua vào / Bán ra)' },
];

interface ColumnMapperProps {
  bankAccount: BankAccount;
  statementFile: RawSheetData;
  invoiceFile: RawSheetData | null;
  onBack: () => void;
  onConfirmAndReconcile: (params: {
    statementConfig: ColumnMappingConfig;
    invoiceHeaderRowIndex: number;
    invoiceColumnMap: Partial<Record<InvoiceField, number>>;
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
  invoiceFile,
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
        headerRowIndex: autoDetected.confidence > 0 ? autoDetected.headerRowIndex : saved.headerRowIndex,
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

  // Invoice auto-detection
  const autoInv = useMemo(
    () => (invoiceFile ? detectInvoiceColumns(invoiceFile.rows) : null),
    [invoiceFile]
  );
  const [invHeaderRow, setInvHeaderRow] = useState<number>(autoInv?.headerRowIndex ?? 0);
  const [invMap, setInvMap] = useState<Partial<Record<InvoiceField, number>>>(
    autoInv?.columnMap ?? {}
  );
  const [running, setRunning] = useState(false);

  const stmtHeaders = useMemo(() => {
    const row = statementFile.rows[stmtHeaderRow] ?? [];
    return row.map((cell, idx) => ({
      idx,
      label: `Cột ${colLetter(idx)}: ${String(cell ?? '').trim() || '(Trống)'}`,
    }));
  }, [statementFile.rows, stmtHeaderRow]);

  const invHeaders = useMemo(() => {
    if (!invoiceFile) return [];
    const row = invoiceFile.rows[invHeaderRow] ?? [];
    return row.map((cell, idx) => ({
      idx,
      label: `Cột ${colLetter(idx)}: ${String(cell ?? '').trim() || '(Trống)'}`,
    }));
  }, [invoiceFile, invHeaderRow]);

  const liveWarnings = useMemo(() => {
    const w: string[] = [];
    if (stmtMap.transactionDate === undefined) w.push('Thiếu cột Ngày giao dịch.');
    if (stmtMap.description === undefined) w.push('Thiếu cột Diễn giải / Nội dung.');
    const hasDC = stmtMap.debit !== undefined && stmtMap.credit !== undefined;
    const hasAmt = stmtMap.amount !== undefined;
    if (!hasDC && !hasAmt) {
      w.push('Thiếu cặp cột Phát sinh Nợ / Phát sinh Có (hoặc cột Số tiền gộp).');
    }
    return w;
  }, [stmtMap]);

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
        invoiceHeaderRowIndex: invHeaderRow,
        invoiceColumnMap: invMap,
        saveMappingToAccount: saveToBankAccount,
      });
    } finally {
      setRunning(false);
    }
  };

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
              Tài khoản <span className="font-mono font-medium text-slate-800">{bankAccount.soTaiKhoan}</span> · {bankAccount.tenNganHang}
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

      {/* Invoice Mapping Panel (if uploaded) */}
      {invoiceFile && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Bảng kê Hóa đơn: {invoiceFile.fileName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động nhận diện cột hóa đơn để đối chiếu 1-1 và tổ hợp 1-nhiều.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label className="text-slate-600">Dòng tiêu đề:</label>
              <select
                value={invHeaderRow}
                onChange={(e) => setInvHeaderRow(Number(e.target.value))}
                className="h-8 px-2.5 border border-slate-200 rounded-md bg-white font-mono text-xs"
              >
                {invoiceFile.rows.slice(0, 15).map((r, idx) => (
                  <option key={idx} value={idx}>
                    Dòng {idx + 1}: {r.filter(Boolean).slice(0, 3).join(' | ').slice(0, 45)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {INVOICE_FIELD_META.map((field) => (
              <div key={field.key}>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {field.label}
                </label>
                <select
                  value={invMap[field.key] ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInvMap((prev) => {
                      const next = { ...prev };
                      if (val === '') delete next[field.key];
                      else next[field.key] = Number(val);
                      return next;
                    });
                  }}
                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="">-- Không dùng --</option>
                  {invHeaders.map((h) => (
                    <option key={h.idx} value={h.idx}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
