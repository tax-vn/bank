import { AlertOctagon, AlertTriangle, CheckCircle2, Scale } from 'lucide-react';
import type { ValidationSummary } from '../types';
import { formatCurrencyVN } from '../utils/normalizeVN';

interface ValidationBarProps {
  openingBalanceInput: string;
  closingBalanceInput: string;
  validation: ValidationSummary;
  onOpeningBalanceChange: (val: string) => void;
  onClosingBalanceChange: (val: string) => void;
  onFilterErrors: () => void;
}

export function ValidationBar({
  openingBalanceInput,
  closingBalanceInput,
  validation,
  onOpeningBalanceChange,
  onClosingBalanceChange,
  onFilterErrors,
}: ValidationBarProps) {
  const hasAnyError =
    validation.hasBalanceError ||
    validation.missingPartnerRows.length > 0 ||
    validation.taxRiskRows.length > 0;

  return (
    <div
      className={`border rounded-xl p-4 space-y-3 ${
        validation.hasBalanceError || validation.missingPartnerRows.length > 0
          ? 'bg-red-50/40 border-red-200'
          : validation.taxRiskRows.length > 0
          ? 'bg-amber-50/50 border-amber-200'
          : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Scale className="w-4 h-4 text-slate-700" />
          <h3 className="text-xs font-semibold text-slate-900">
            Thanh Kiểm Soát Lỗi Bắt Buộc (3 Chốt Trước Khi Xuất MISA)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          {/* Checkpoint 1 status */}
          <div className="flex items-center gap-1.5">
            {validation.hasBalanceError ? (
              <>
                <AlertOctagon className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span className="font-semibold text-red-700">
                  Lệch số dư:{' '}
                  <span className="font-mono tabular-nums">
                    {formatCurrencyVN(validation.balanceVariance)} đ
                  </span>
                </span>
              </>
            ) : validation.expectedClosingBalance !== null ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="text-emerald-800 font-medium">Khớp số dư sao kê</span>
              </>
            ) : (
              <span className="text-slate-500">Chưa nhập số dư cuối PDF</span>
            )}
          </div>

          <span className="text-slate-300">·</span>

          {/* Checkpoint 2 status */}
          <button
            type="button"
            onClick={onFilterErrors}
            className={`flex items-center gap-1.5 hover:underline ${
              validation.missingPartnerRows.length > 0
                ? 'text-red-700 font-semibold'
                : 'text-emerald-800 font-medium'
            }`}
          >
            {validation.missingPartnerRows.length > 0 ? (
              <>
                <AlertOctagon className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>
                  Thiếu mã công nợ (131/331/141):{' '}
                  <span className="font-mono tabular-nums">
                    {validation.missingPartnerRows.length}
                  </span>{' '}
                  dòng
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Đủ mã công nợ 131/331/141</span>
              </>
            )}
          </button>

          <span className="text-slate-300">·</span>

          {/* Checkpoint 3 status */}
          <button
            type="button"
            onClick={onFilterErrors}
            className={`flex items-center gap-1.5 hover:underline ${
              validation.taxRiskRows.length > 0
                ? 'text-amber-800 font-semibold'
                : 'text-emerald-800 font-medium'
            }`}
          >
            {validation.taxRiskRows.length > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  Rủi ro khấu trừ thuế:{' '}
                  <span className="font-mono tabular-nums">{validation.taxRiskRows.length}</span>{' '}
                  dòng
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Không phát hiện lệch tên thụ hưởng</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Balance Reconciliation Inputs */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 pt-2 border-t border-slate-200/70 items-end">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Số dư đầu kỳ (VND)
          </label>
          <input
            type="text"
            value={openingBalanceInput}
            onChange={(e) => onOpeningBalanceChange(e.target.value)}
            placeholder="0"
            className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-right border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
          />
        </div>

        <div>
          <div className="text-[11px] text-slate-500 mb-1">Tổng Phát sinh Có (Thu)</div>
          <div className="h-8 px-2.5 flex items-center justify-end text-xs font-mono font-semibold tabular-nums text-emerald-700 bg-slate-50 border border-slate-200 rounded">
            +{formatCurrencyVN(validation.totalCredit)}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 mb-1">Tổng Phát sinh Nợ (Chi)</div>
          <div className="h-8 px-2.5 flex items-center justify-end text-xs font-mono font-semibold tabular-nums text-red-700 bg-slate-50 border border-slate-200 rounded">
            -{formatCurrencyVN(validation.totalDebit)}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 mb-1">Số dư cuối kỳ (Hệ thống tính)</div>
          <div className="h-8 px-2.5 flex items-center justify-end text-xs font-mono font-semibold tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded">
            {formatCurrencyVN(validation.computedClosingBalance)}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            Số dư cuối kỳ (Theo PDF NH)
          </label>
          <input
            type="text"
            value={closingBalanceInput}
            onChange={(e) => onClosingBalanceChange(e.target.value)}
            placeholder="Nhập số dư PDF..."
            className={`w-full h-8 px-2.5 text-xs font-mono tabular-nums text-right border rounded bg-white focus:outline-none ${
              validation.hasBalanceError
                ? 'border-red-500 text-red-700 focus:border-red-600'
                : 'border-slate-200 focus:border-blue-600'
            }`}
          />
        </div>

        <div>
          <div className="text-[11px] text-slate-500 mb-1">Chênh lệch đối chiếu</div>
          <div
            className={`h-8 px-2.5 flex items-center justify-end text-xs font-mono font-semibold tabular-nums border rounded ${
              validation.hasBalanceError
                ? 'bg-red-100 border-red-300 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {validation.expectedClosingBalance === null
              ? '—'
              : `${validation.balanceVariance > 0 ? '+' : ''}${formatCurrencyVN(
                  validation.balanceVariance
                )}`}
          </div>
        </div>
      </div>

      {!hasAnyError && validation.expectedClosingBalance !== null && (
        <div className="text-[11px] text-emerald-700">
          Tất cả 3 chốt kiểm soát đều hợp lệ. Dữ liệu sẵn sàng xuất file Excel Import MISA AMIS.
        </div>
      )}
    </div>
  );
}
