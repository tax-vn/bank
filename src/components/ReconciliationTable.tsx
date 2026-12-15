import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  Check,
  Download,
  GraduationCap,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  Company,
  FilterTab,
  InvoiceSessionStats,
  Partner,
  PartnerType,
  ReconciledRow,
  RuleMatchType,
  ValidationSummary,
} from '../types';
import {
  formatCurrencyVN,
  normalizeCompanyName,
  removeDiacritics,
} from '../utils/normalizeVN';
import {
  findSimilarRowsForPropagation,
  requiresPartnerCode,
} from '../utils/reconciliationEngine';
import { deriveSafeKeywordPattern } from '../utils/invoiceExtractor';
import { ValidationBar } from './ValidationBar';
import { PartnerSearchCombobox } from './PartnerSearchCombobox';

interface ReconciliationTableProps {
  company: Company;
  bankAccount: BankAccount;
  rows: ReconciledRow[];
  partners: Partner[];
  ruleCount: number;
  invoiceStats: InvoiceSessionStats;
  newSessionPartners: Partner[];
  validation: ValidationSummary;
  openingBalanceInput: string;
  closingBalanceInput: string;
  onOpeningBalanceChange: (v: string) => void;
  onClosingBalanceChange: (v: string) => void;
  onUpdateRow: (rowId: string, patch: Partial<ReconciledRow>) => void;
  onConfirmBatchMatch: (rowId: string) => void;
  onAssignPartnerToRow: (params: {
    rowId: string;
    partner: Partner;
    saveAsRule: boolean;
    ruleMatchType: RuleMatchType;
    rulePattern: string;
  }) => Promise<void>;
  onCreateNewPartnerForRow: (params: {
    rowId: string;
    maDoiTuong: string;
    mst: string;
    tenDoiTuong: string;
    loai: PartnerType;
    diaChi: string;
    dienThoai: string;
    saveAsRule: boolean;
  }) => Promise<Partner | null>;
  onApplyPartnerToSimilarRows: (params: {
    rowIds: string[];
    partner: Partner;
    hint: string;
    tkNoGoiY?: string;
    tkCoGoiY?: string;
  }) => Promise<void>;
  onBulkLearnRules: () => Promise<number>;
  onOpenRulesModal: () => void;
  onOpenExportModal: () => void;
  onBackToUpload: () => void;
}

export function ReconciliationTable({
  company,
  bankAccount,
  rows,
  partners,
  ruleCount,
  invoiceStats,
  newSessionPartners,
  validation,
  openingBalanceInput,
  closingBalanceInput,
  onOpeningBalanceChange,
  onClosingBalanceChange,
  onUpdateRow,
  onConfirmBatchMatch,
  onAssignPartnerToRow,
  onCreateNewPartnerForRow,
  onApplyPartnerToSimilarRows,
  onBulkLearnRules,
  onOpenRulesModal,
  onOpenExportModal,
  onBackToUpload,
}: ReconciliationTableProps) {
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [propagationOffer, setPropagationOffer] = useState<{
    hint: string;
    similarRowIds: string[];
    partner: Partner;
    tkNoGoiY?: string;
    tkCoGoiY?: string;
  } | null>(null);

  // Inline Partner Picker / Quick Create Modal state
  const [openComboboxRowId, setOpenComboboxRowId] = useState<string | null>(null);
  const [editingPartnerRow, setEditingPartnerRow] = useState<ReconciledRow | null>(null);
  const [pickerTab, setPickerTab] = useState<'SELECT' | 'CREATE'>('SELECT');
  const [pickerSearch, setPickerSearch] = useState('');
  const [saveRuleChecked, setSaveRuleChecked] = useState(true);
  const [ruleMatchType, setRuleMatchType] = useState<RuleMatchType>('KEYWORD');
  const [rulePattern, setRulePattern] = useState('');

  // Quick Create New Partner fields
  const [newCode, setNewCode] = useState('');
  const [newMst, setNewMst] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<PartnerType>('KH');
  const [newAddr, setNewAddr] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [modalErr, setModalErr] = useState('');

  const missingSet = useMemo(
    () => new Set(validation.missingPartnerRows),
    [validation.missingPartnerRows]
  );

  // KPI calculations
  const kpi = useMemo(() => {
    const total = rows.length;
    const autoMatched = rows.filter(
      (r) =>
        r.matchTier === 'TIER1_NON_INVOICE' ||
        r.matchTier === 'TIER2_EXACT_1_1' ||
        r.matchTier === 'TIER3_BATCH_CONFIRMED'
    ).length;
    const reviewOrMissing = rows.filter(
      (r) =>
        r.needsPartnerReview ||
        r.matchTier === 'TIER3_BATCH_SUGGESTED' ||
        missingSet.has(r.id) ||
        Boolean(r.taxRiskWarning)
    ).length;
    const rate = total > 0 ? Math.round((autoMatched / total) * 100) : 0;
    return { total, autoMatched, rate, reviewOrMissing };
  }, [rows, missingSet]);

  // Tab counts
  const counts = useMemo(() => {
    let matched = 0;
    let needsReview = 0;
    let errors = 0;
    let nonInvoice = 0;
    let unmatched = 0;

    for (const r of rows) {
      if (
        (r.matchTier === 'TIER2_EXACT_1_1' || r.matchTier === 'TIER3_BATCH_CONFIRMED') &&
        !r.needsPartnerReview &&
        !missingSet.has(r.id)
      ) {
        matched++;
      }
      if (r.needsPartnerReview || r.matchTier === 'TIER3_BATCH_SUGGESTED') {
        needsReview++;
      }
      if (missingSet.has(r.id) || Boolean(r.taxRiskWarning)) {
        errors++;
      }
      if (r.matchTier === 'TIER1_NON_INVOICE') {
        nonInvoice++;
      }
      if (r.matchTier === 'UNMATCHED') {
        unmatched++;
      }
    }
    return { matched, needsReview, errors, nonInvoice, unmatched };
  }, [rows, missingSet]);

  const filteredRows = useMemo(() => {
    const q = removeDiacritics(search).toLowerCase().trim();
    return rows.filter((r) => {
      if (activeTab === 'MATCHED') {
        if (
          !(
            (r.matchTier === 'TIER2_EXACT_1_1' || r.matchTier === 'TIER3_BATCH_CONFIRMED') &&
            !r.needsPartnerReview &&
            !missingSet.has(r.id)
          )
        ) {
          return false;
        }
      } else if (activeTab === 'NEEDS_REVIEW') {
        if (!r.needsPartnerReview && r.matchTier !== 'TIER3_BATCH_SUGGESTED') return false;
      } else if (activeTab === 'ERRORS') {
        if (!missingSet.has(r.id) && !r.taxRiskWarning) return false;
      } else if (activeTab === 'NON_INVOICE') {
        if (r.matchTier !== 'TIER1_NON_INVOICE') return false;
      } else if (activeTab === 'UNMATCHED') {
        if (r.matchTier !== 'UNMATCHED') return false;
      }

      if (!q) return true;
      const hay = removeDiacritics(
        `${r.transactionDate} ${r.refNo} ${r.description} ${r.maDoiTuong} ${r.tenDoiTuong} ${r.mstDoiTuong} ${r.counterpartyName} ${r.counterpartyAccount} ${r.tkNo} ${r.tkCo} ${r.matchedInvoices
          .map((i) => i.soHoaDon)
          .join(' ')}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [rows, activeTab, search, missingSet]);

  const filteredPickerPartners = useMemo(() => {
    const q = removeDiacritics(pickerSearch).toLowerCase().trim();
    if (!q) return partners.slice(0, 60);
    return partners
      .filter((p) =>
        removeDiacritics(`${p.maDoiTuong} ${p.mst} ${p.tenDoiTuong}`).toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [partners, pickerSearch]);

  const partnerByCode = useMemo(() => {
    const m = new Map<string, Partner>();
    for (const p of partners) m.set(p.maDoiTuong.trim().toUpperCase(), p);
    return m;
  }, [partners]);

  const checkAndOfferPropagation = (sourceRow: ReconciledRow, chosenPartner: Partner) => {
    const { hint, similarRowIds } = findSimilarRowsForPropagation(
      rows,
      sourceRow,
      company.tenVietTat,
      company.tenCongTy
    );
    if (hint && similarRowIds.length > 0) {
      setPropagationOffer({
        hint,
        similarRowIds,
        partner: chosenPartner,
        tkNoGoiY: sourceRow.tkNo,
        tkCoGoiY: sourceRow.tkCo,
      });
    } else {
      setPropagationOffer(null);
    }
  };

  const handleApplyPropagation = async () => {
    if (!propagationOffer) return;
    const { similarRowIds, partner, hint, tkNoGoiY, tkCoGoiY } = propagationOffer;
    await onApplyPartnerToSimilarRows({
      rowIds: similarRowIds,
      partner,
      hint,
      tkNoGoiY,
      tkCoGoiY,
    });
    setPropagationOffer(null);
    setToast(
      `Đã áp dụng mã ${partner.maDoiTuong} cho ${similarRowIds.length} dòng tương tự ("${hint}") và lưu quy tắc.`
    );
    setTimeout(() => setToast(''), 5000);
  };

  const handleComboboxSelectPartner = async (
    row: ReconciledRow,
    chosen: Partner,
    saveAsRule: boolean
  ) => {
    const hasStk = row.counterpartyAccount.trim().length >= 6;
    const derivedRuleType: RuleMatchType = hasStk ? 'COUNTERPARTY_STK' : 'KEYWORD';
    const derivedPattern = hasStk
      ? row.counterpartyAccount.trim()
      : deriveSafeKeywordPattern({
          counterpartyHint: row.counterpartyHint,
          partnerName: chosen.tenDoiTuong,
          counterpartyName: row.counterpartyName,
          companyShortName: company.tenVietTat,
          companyFullName: company.tenCongTy,
        });

    await onAssignPartnerToRow({
      rowId: row.id,
      partner: chosen,
      saveAsRule: saveAsRule && derivedPattern.trim().length > 0,
      ruleMatchType: derivedRuleType,
      rulePattern: derivedPattern,
    });
    checkAndOfferPropagation(row, chosen);
  };

  const openPartnerModal = (row: ReconciledRow, initialMode: 'SELECT' | 'CREATE' = 'SELECT') => {
    setOpenComboboxRowId(null);
    setEditingPartnerRow(row);
    setPickerTab(initialMode);
    setPickerSearch(row.counterpartyHint || '');
    setModalErr('');

    const hasStk = row.counterpartyAccount.trim().length >= 6;
    const safeKeyword = deriveSafeKeywordPattern({
      counterpartyHint: row.counterpartyHint,
      partnerName: row.tenDoiTuong,
      counterpartyName: row.counterpartyName,
      companyShortName: company.tenVietTat,
      companyFullName: company.tenCongTy,
    });
    setRuleMatchType(hasStk ? 'COUNTERPARTY_STK' : 'KEYWORD');
    setRulePattern(hasStk ? row.counterpartyAccount.trim() : safeKeyword);
    setSaveRuleChecked(hasStk || safeKeyword.length > 0);

    // Pre-fill quick create form from invoice or bank counterparty
    const isCredit = row.credit > 0;
    const prefix = isCredit ? 'KH' : 'NCC';
    const nextNum = String(partners.length + newSessionPartners.length + 1).padStart(3, '0');
    setNewCode(`${prefix}${nextNum}`);
    setNewMst(row.mstDoiTuong || row.matchedInvoices[0]?.mst || '');
    setNewName(
      row.tenDoiTuong ||
        row.matchedInvoices[0]?.tenDoiTuong ||
        row.counterpartyName ||
        row.counterpartyHint ||
        ''
    );
    setNewType(isCredit ? 'KH' : 'NCC');
    setNewAddr('');
    setNewPhone('');
  };

  const handleBulkLearn = async () => {
    const count = await onBulkLearnRules();
    setToast(
      count > 0
        ? `Đã học và lưu ${count} quy tắc ánh xạ mới vào IndexedDB cho ${company.tenVietTat}.`
        : 'Không có thêm quy tắc mới nào từ các dòng khớp chuẩn Ưu tiên 1.'
    );
    setTimeout(() => setToast(''), 4500);
  };

  const handleCreatePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartnerRow) return;
    setModalErr('');
    if (!newCode.trim() || !newName.trim()) {
      setModalErr('Vui lòng nhập Mã đối tượng và Tên đối tượng.');
      return;
    }
    try {
      const targetRow = editingPartnerRow;
      const created = await onCreateNewPartnerForRow({
        rowId: targetRow.id,
        maDoiTuong: newCode.trim().toUpperCase(),
        mst: newMst.trim(),
        tenDoiTuong: newName.trim(),
        loai: newType,
        diaChi: newAddr.trim(),
        dienThoai: newPhone.trim(),
        saveAsRule: saveRuleChecked,
      });
      setEditingPartnerRow(null);
      if (created) {
        checkAndOfferPropagation(targetRow, created);
      }
      setToast(`Đã tạo nhanh đối tượng ${newCode.trim().toUpperCase()} và lưu vào IndexedDB.`);
      setTimeout(() => setToast(''), 4000);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'Lỗi khi tạo đối tượng mới.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToUpload}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Đổi file / Cột
          </button>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Bảng Đối Chiếu Sao Kê — {company.tenVietTat} ({company.cheDoKeToan})
            </h1>
            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>
                TK <span className="font-mono font-medium text-slate-800">{bankAccount.soTaiKhoan}</span>
                {' · '}
                {bankAccount.tenNganHang}
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-medium text-slate-700">
                HĐ Mua vào:{' '}
                <span className="font-mono font-semibold tabular-nums text-rose-700">
                  {invoiceStats.buyCount}
                </span>
                {' | '}
                HĐ Bán ra:{' '}
                <span className="font-mono font-semibold tabular-nums text-emerald-700">
                  {invoiceStats.sellCount}
                </span>
              </span>
              {invoiceStats.excludedCancelledCount > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-amber-700">
                    Đã lọc {invoiceStats.excludedCancelledCount} HĐ hủy/thay thế
                  </span>
                </>
              )}
              {newSessionPartners.length > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-blue-700 font-medium">
                    +{newSessionPartners.length} đối tượng tạo mới trong phiên
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBulkLearn()}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            title="Trích xuất tên lõi hoặc STK đối ứng từ các dòng đã khớp chuẩn Ưu tiên 1 để ghi nhớ cho các kỳ sau"
          >
            <GraduationCap className="w-4 h-4 text-blue-700" />
            Học quy tắc hàng loạt
          </button>
          <button
            type="button"
            onClick={onOpenRulesModal}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <BookMarked className="w-4 h-4 text-slate-600" />
            Quy tắc ánh xạ ({ruleCount})
          </button>
          <button
            type="button"
            onClick={onOpenExportModal}
            className="flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Xuất MISA / Smart Pro
          </button>
        </div>
      </div>

      {toast && (
        <div className="px-4 py-2.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} className="text-emerald-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Feature 6: Session-Wide Propagation Toast/Banner (Apply to Similar Rows) */}
      {propagationOffer && (
        <div className="px-4 py-3 text-xs text-blue-950 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-blue-700 shrink-0" />
            <span>
              Tìm thấy <strong>{propagationOffer.similarRowIds.length} dòng tương tự</strong> cùng đối tác{' '}
              <span className="font-mono font-semibold text-blue-800">
                {propagationOffer.hint}
              </span>{' '}
              đang thiếu mã hoặc cần duyệt → gán mã{' '}
              <span className="font-mono font-semibold">{propagationOffer.partner.maDoiTuong}</span> (
              {propagationOffer.partner.tenDoiTuong})?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleApplyPropagation()}
              className="h-8 px-3 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
            >
              Áp dụng cho {propagationOffer.similarRowIds.length} dòng tương tự &amp; Lưu quy tắc
            </button>
            <button
              type="button"
              onClick={() => setPropagationOffer(null)}
              className="h-8 px-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-xs text-slate-500">Tổng dòng sao kê</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            {kpi.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-xs text-slate-500">Tỷ lệ khớp tự động</div>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {kpi.rate}%
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              ({kpi.autoMatched}/{kpi.total} dòng)
            </span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-xs text-slate-500">Cần duyệt / Thiếu mã / Cảnh báo</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${
              kpi.reviewOrMissing > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {kpi.reviewOrMissing}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-xs text-slate-500">Chênh lệch số dư sao kê</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${
              validation.hasBalanceError ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {validation.expectedClosingBalance === null
              ? 'Chưa nhập'
              : `${validation.balanceVariance > 0 ? '+' : ''}${formatCurrencyVN(
                  validation.balanceVariance
                )} đ`}
          </div>
        </div>
      </div>

      {/* 3-Checkpoint Validation Bar */}
      <ValidationBar
        openingBalanceInput={openingBalanceInput}
        closingBalanceInput={closingBalanceInput}
        validation={validation}
        onOpeningBalanceChange={onOpeningBalanceChange}
        onClosingBalanceChange={onClosingBalanceChange}
        onFilterErrors={() => setActiveTab('ERRORS')}
      />

      {/* Segmented Status Filter Bar + Live Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'ALL' as const, label: `Tất cả (${rows.length})` },
            { id: 'MATCHED' as const, label: `Đã khớp chuẩn (${counts.matched})` },
            { id: 'NEEDS_REVIEW' as const, label: `Gợi ý cần duyệt (${counts.needsReview})` },
            { id: 'ERRORS' as const, label: `Thiếu mã / Lỗi (${counts.errors})` },
            { id: 'NON_INVOICE' as const, label: `Phí & Nội bộ (${counts.nonInvoice})` },
            { id: 'UNMATCHED' as const, label: `Chưa khớp hóa đơn (${counts.unmatched})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm diễn giải, số HĐ, mã ĐT, TK..."
            className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* High-Density Accounting Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-slate-600">
              <tr>
                <th className="py-2.5 px-2.5 font-semibold w-10 text-center">#</th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Ngày GD</th>
                <th className="py-2.5 px-2.5 font-semibold min-w-[260px]">
                  Diễn giải (Sửa trực tiếp)
                </th>
                <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                  PS Nợ (Chi)
                </th>
                <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                  PS Có (Thu)
                </th>
                <th className="py-2.5 px-2.5 font-semibold min-w-[190px]">
                  Đối chiếu Hóa đơn
                </th>
                <th className="py-2.5 px-2.5 font-semibold min-w-[280px] max-w-[360px]">
                  Mã &amp; Tên Đối tượng
                </th>
                <th className="py-2.5 px-2.5 font-semibold w-20 text-center">TK Nợ</th>
                <th className="py-2.5 px-2.5 font-semibold w-20 text-center">TK Có</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Không có dòng giao dịch nào khớp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isMissingPartner = missingSet.has(row.id);
                  const needsCode = requiresPartnerCode(row.tkNo, row.tkCo);

                  return (
                    <tr
                      key={row.id}
                      className={`align-top transition-colors ${
                        isMissingPartner
                          ? 'bg-red-50/40 hover:bg-red-50/70'
                          : row.taxRiskWarning
                          ? 'bg-amber-50/40 hover:bg-amber-50/70'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-slate-400 tabular-nums">
                        {row.rowIndex}
                      </td>
                      <td className="py-2 px-2.5 font-mono whitespace-nowrap text-slate-700 tabular-nums">
                        <div>{row.transactionDate}</div>
                        {row.refNo && (
                          <div className="text-[10px] text-slate-400 mt-0.5">{row.refNo}</div>
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) => onUpdateRow(row.id, { description: e.target.value })}
                          className="w-full px-1.5 py-1 text-xs text-slate-800 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-blue-600 rounded focus:outline-none"
                        />
                        {(row.counterpartyName || row.counterpartyAccount || row.counterpartyHint) && (
                          <div className="text-[11px] text-slate-500 px-1.5 mt-0.5 truncate max-w-md">
                            {row.counterpartyName || row.counterpartyAccount ? (
                              <>
                                Đối ứng: {row.counterpartyName || '—'}
                                {row.counterpartyAccount ? ` · STK ${row.counterpartyAccount}` : ''}
                              </>
                            ) : (
                              <>
                                Gợi ý đối tác:{' '}
                                <span className="font-mono font-medium text-slate-700">
                                  {row.counterpartyHint}
                                </span>
                              </>
                            )}
                            {row.extractedInvoiceNumbers && row.extractedInvoiceNumbers.length > 0 && (
                              <span className="ml-1.5 font-mono text-slate-600">
                                · HĐ tách: {row.extractedInvoiceNumbers.join(', ')}
                              </span>
                            )}
                          </div>
                        )}
                        {row.taxRiskWarning && (
                          <div className="mt-1 px-1.5 flex items-start gap-1 text-[11px] font-medium text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <span>{row.taxRiskWarning}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-red-700 font-medium">
                        {row.debit > 0 ? formatCurrencyVN(row.debit) : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-emerald-700 font-medium">
                        {row.credit > 0 ? formatCurrencyVN(row.credit) : '—'}
                      </td>

                      {/* Reconciliation Tier Status */}
                      <td className="py-2 px-2.5">
                        {row.matchTier === 'TIER2_EXACT_1_1' && (
                          <div>
                            <div className="text-emerald-700 font-semibold">
                              Khớp 1-1 · HĐ {row.matchedInvoices[0]?.soHoaDon}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Ngày {row.matchedInvoices[0]?.ngayHoaDon} · MST{' '}
                              <span className="font-mono">{row.matchedInvoices[0]?.mst}</span>
                            </div>
                          </div>
                        )}

                        {row.matchTier === 'TIER3_BATCH_CONFIRMED' && (
                          <div>
                            {row.matchedInvoices.length === 1 ? (
                              <>
                                <div className="text-emerald-700 font-semibold">
                                  Thanh toán nhiều đợt · HĐ {row.matchedInvoices[0]?.soHoaDon}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Đặt cọc / Còn lại · MST{' '}
                                  <span className="font-mono">{row.matchedInvoices[0]?.mst}</span>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-emerald-700 font-semibold">
                                  Khớp gộp ({row.matchedInvoices.length} HĐ)
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {row.matchedInvoices.map((i) => i.soHoaDon).join(', ')}
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        {row.matchTier === 'TIER3_BATCH_SUGGESTED' && row.suggestedBatchInvoices && (
                          <div className="space-y-1">
                            <div className="text-blue-800 font-semibold">
                              Gợi ý gộp {row.suggestedBatchInvoices.length} HĐ:
                            </div>
                            <div className="text-[11px] text-slate-600 font-mono">
                              {row.suggestedBatchInvoices
                                .map((i) => `${i.soHoaDon} (${formatCurrencyVN(i.tongTien)})`)
                                .join(' + ')}
                            </div>
                            <button
                              type="button"
                              onClick={() => onConfirmBatchMatch(row.id)}
                              className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                            >
                              <Check className="w-3 h-3" />
                              Xác nhận khớp
                            </button>
                          </div>
                        )}

                        {row.matchTier === 'TIER1_NON_INVOICE' && (
                          <div className="text-slate-600">{row.matchNote}</div>
                        )}

                        {row.matchTier === 'UNMATCHED' && (
                          <div className="space-y-0.5">
                            <div className="text-slate-400">Chưa khớp hóa đơn</div>
                            {row.installmentLabel && (
                              <div className="text-[11px] font-medium text-sky-700">
                                {row.installmentLabel}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Partner Mapping Cell — Full wrapping name + Searchable Combobox */}
                      <td className="py-2 px-2.5 min-w-[280px] max-w-[360px]">
                        {(() => {
                          const statementKeyword = (
                            row.counterpartyHint ||
                            row.counterpartyName ||
                            ''
                          ).trim();
                          const showStatementHint =
                            Boolean(statementKeyword) &&
                            (row.needsPartnerReview ||
                              row.partnerSource === 'FUZZY_NAME' ||
                              row.partnerSource === 'HINT_NAME_AUTO');

                          if (row.maDoiTuong) {
                            const matchedCatalogPartner = partnerByCode.get(
                              row.maDoiTuong.trim().toUpperCase()
                            );
                            const displayMst =
                              row.mstDoiTuong || matchedCatalogPartner?.mst || '';
                            const displayName =
                              row.tenDoiTuong || matchedCatalogPartner?.tenDoiTuong || '';

                            return (
                              <div className="space-y-1.5">
                                {/* Confidence / Status Header */}
                                <div className="flex items-center justify-between gap-1.5 flex-wrap px-0.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {row.partnerSource === 'MST_INVOICE' && (
                                      <span className="text-[11px] font-semibold text-emerald-700">
                                        Cao (MST HĐ)
                                      </span>
                                    )}
                                    {row.partnerSource === 'RULE_COMPANY' && (
                                      <span className="text-[11px] font-semibold text-blue-700">
                                        Cao (Quy tắc)
                                      </span>
                                    )}
                                    {row.partnerSource === 'HINT_NAME_AUTO' && (
                                      <span className="text-[11px] font-semibold text-sky-700">
                                        Khớp tên
                                      </span>
                                    )}
                                    {row.partnerSource === 'FUZZY_NAME' && (
                                      <span className="text-[11px] font-semibold text-amber-700">
                                        Cần duyệt ({row.partnerConfidence}%)
                                      </span>
                                    )}
                                    {row.partnerSource === 'MANUAL' && (
                                      <span className="text-[11px] font-medium text-slate-500">
                                        Chọn tay
                                      </span>
                                    )}
                                  </div>
                                  {isMissingPartner && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                      <AlertOctagon className="w-3 h-3 shrink-0" />
                                      Chưa có trong DM
                                    </span>
                                  )}
                                </div>

                                {/* Searchable Combobox displaying full Code + MST + 100% unwrapped Name */}
                                <PartnerSearchCombobox
                                  partners={partners}
                                  candidates={row.partnerCandidates}
                                  selectedCode={row.maDoiTuong}
                                  selectedName={displayName}
                                  selectedMst={displayMst}
                                  variant={
                                    isMissingPartner
                                      ? 'error'
                                      : row.needsPartnerReview
                                      ? 'review'
                                      : 'default'
                                  }
                                  open={openComboboxRowId === row.id}
                                  onOpenChange={(nextOpen) =>
                                    setOpenComboboxRowId(nextOpen ? row.id : null)
                                  }
                                  initialSearchHint={statementKeyword}
                                  onSelectPartner={(chosen, saveAsRule) =>
                                    void handleComboboxSelectPartner(row, chosen, saveAsRule)
                                  }
                                  onCreateNewPartner={() => openPartnerModal(row, 'CREATE')}
                                />

                                {/* Quick verification line: extracted statement keyword on Review / Name-match rows */}
                                {showStatementHint && (
                                  <div className="text-[11px] text-slate-500 whitespace-normal break-words leading-snug px-0.5">
                                    Từ khóa sao kê:{' '}
                                    <span className="font-mono text-slate-700">
                                      &ldquo;{statementKeyword}&rdquo;
                                    </span>
                                  </div>
                                )}

                                {row.needsPartnerReview && (
                                  <div className="flex items-center gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateRow(row.id, {
                                          needsPartnerReview: false,
                                          partnerSource: 'MANUAL',
                                        });
                                        const approvedPartner = partnerByCode.get(
                                          row.maDoiTuong.trim().toUpperCase()
                                        );
                                        if (approvedPartner) {
                                          checkAndOfferPropagation(row, approvedPartner);
                                        }
                                      }}
                                      className="h-6 px-2.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded"
                                    >
                                      Duyệt mã
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenComboboxRowId(
                                          openComboboxRowId === row.id ? null : row.id
                                        )
                                      }
                                      className="h-6 px-2.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded"
                                    >
                                      Đổi mã
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (needsCode) {
                            return (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-1.5 px-0.5">
                                  <span className="flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                    <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                                    CHƯA CÓ MÃ
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openPartnerModal(row, 'CREATE')}
                                    className="inline-flex items-center gap-1 h-5 px-1.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded"
                                  >
                                    <UserPlus className="w-3 h-3" />
                                    Tạo mới
                                  </button>
                                </div>
                                <PartnerSearchCombobox
                                  partners={partners}
                                  candidates={row.partnerCandidates}
                                  selectedCode=""
                                  selectedName=""
                                  variant="error"
                                  placeholder="Tìm & chọn mã đối tượng..."
                                  open={openComboboxRowId === row.id}
                                  onOpenChange={(nextOpen) =>
                                    setOpenComboboxRowId(nextOpen ? row.id : null)
                                  }
                                  initialSearchHint={statementKeyword}
                                  onSelectPartner={(chosen, saveAsRule) =>
                                    void handleComboboxSelectPartner(row, chosen, saveAsRule)
                                  }
                                  onCreateNewPartner={() => openPartnerModal(row, 'CREATE')}
                                />
                                {statementKeyword && (
                                  <div className="text-[11px] text-slate-500 whitespace-normal break-words leading-snug px-0.5">
                                    Từ khóa sao kê:{' '}
                                    <span className="font-mono text-slate-700">
                                      &ldquo;{statementKeyword}&rdquo;
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return (
                            <PartnerSearchCombobox
                              partners={partners}
                              candidates={row.partnerCandidates}
                              selectedCode=""
                              selectedName=""
                              variant="empty"
                              placeholder="+ Gán đối tượng (tùy chọn)"
                              open={openComboboxRowId === row.id}
                              onOpenChange={(nextOpen) =>
                                setOpenComboboxRowId(nextOpen ? row.id : null)
                              }
                              initialSearchHint={statementKeyword}
                              onSelectPartner={(chosen, saveAsRule) =>
                                void handleComboboxSelectPartner(row, chosen, saveAsRule)
                              }
                              onCreateNewPartner={() => openPartnerModal(row, 'CREATE')}
                            />
                          );
                        })()}
                      </td>

                      {/* Inline TK Nợ */}
                      <td className="py-2 px-2 text-center">
                        <input
                          type="text"
                          value={row.tkNo}
                          onChange={(e) => onUpdateRow(row.id, { tkNo: e.target.value.trim() })}
                          className="w-16 h-7 px-1.5 text-center font-mono text-xs font-medium text-slate-900 border border-slate-200 focus:border-blue-600 rounded bg-white focus:outline-none tabular-nums"
                        />
                      </td>

                      {/* Inline TK Có */}
                      <td className="py-2 px-2 text-center">
                        <input
                          type="text"
                          value={row.tkCo}
                          onChange={(e) => onUpdateRow(row.id, { tkCo: e.target.value.trim() })}
                          className="w-16 h-7 px-1.5 text-center font-mono text-xs font-medium text-slate-900 border border-slate-200 focus:border-blue-600 rounded bg-white focus:outline-none tabular-nums"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Partner Picker / Quick Create Modal */}
      {editingPartnerRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Ánh xạ Mã Đối tượng — Dòng #{editingPartnerRow.rowIndex}
                </h3>
                <p className="text-[11px] text-slate-500 truncate max-w-md mt-0.5">
                  {editingPartnerRow.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPartnerRow(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 border-b border-slate-200 flex gap-2 bg-slate-50">
              <button
                type="button"
                onClick={() => setPickerTab('SELECT')}
                className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
                  pickerTab === 'SELECT'
                    ? 'border-blue-700 text-blue-800 bg-white rounded-t'
                    : 'border-transparent text-slate-600'
                }`}
              >
                Chọn từ danh mục ({partners.length})
              </button>
              <button
                type="button"
                onClick={() => setPickerTab('CREATE')}
                className={`flex items-center gap-1 px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
                  pickerTab === 'CREATE'
                    ? 'border-blue-700 text-blue-800 bg-white rounded-t'
                    : 'border-transparent text-slate-600'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Tạo nhanh đối tượng mới
              </button>
            </div>

            <div className="p-5 space-y-4">
              {modalErr && (
                <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {modalErr}
                </div>
              )}

              {pickerTab === 'SELECT' ? (
                <>
                  {/* Rule save option */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                    <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveRuleChecked}
                        onChange={(e) => setSaveRuleChecked(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      Lưu làm quy tắc trên máy cho công ty {company.tenVietTat}
                    </label>
                    {saveRuleChecked && (
                      <div className="grid grid-cols-12 gap-2 pt-1">
                        <select
                          value={ruleMatchType}
                          onChange={(e) => setRuleMatchType(e.target.value as RuleMatchType)}
                          className="col-span-4 h-7 px-2 text-[11px] border border-slate-200 rounded bg-white"
                        >
                          <option value="KEYWORD">Từ khóa diễn giải</option>
                          <option value="COUNTERPARTY_STK">STK đối ứng</option>
                        </select>
                        <input
                          type="text"
                          value={rulePattern}
                          onChange={(e) => setRulePattern(e.target.value)}
                          placeholder="Chuỗi nhận diện..."
                          className="col-span-8 h-7 px-2 text-[11px] font-mono border border-slate-200 rounded bg-white"
                        />
                      </div>
                    )}
                  </div>

                  {/* Search existing partners */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Tìm theo Mã, Tên đối tượng hoặc MST..."
                      autoFocus
                      className="w-full h-9 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {filteredPickerPartners.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Không tìm thấy đối tượng phù hợp. Bạn có thể chuyển sang tab &ldquo;Tạo nhanh đối tượng mới&rdquo;.
                      </div>
                    ) : (
                      filteredPickerPartners.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            const targetRow = editingPartnerRow;
                            void onAssignPartnerToRow({
                              rowId: targetRow.id,
                              partner: p,
                              saveAsRule: saveRuleChecked,
                              ruleMatchType,
                              rulePattern,
                            }).then(() => {
                              setEditingPartnerRow(null);
                              checkAndOfferPropagation(targetRow, p);
                            });
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/60 transition-colors"
                        >
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-blue-800">
                              {p.maDoiTuong}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono text-slate-600">{p.mst || 'Không MST'}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500">{p.loai}</span>
                          </div>
                          <div
                            className="text-xs text-slate-800 mt-0.5 whitespace-normal break-words leading-snug"
                            title={p.tenDoiTuong}
                          >
                            {p.tenDoiTuong}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <form onSubmit={handleCreatePartnerSubmit} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Mã đối tượng *</label>
                      <input
                        type="text"
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        className="w-full h-8 px-2.5 font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Loại đối tượng</label>
                      <select
                        value={newType}
                        onChange={(e) => setNewType(e.target.value as PartnerType)}
                        className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                      >
                        <option value="KH">Khách hàng (KH)</option>
                        <option value="NCC">Nhà cung cấp (NCC)</option>
                        <option value="KH_NCC">Cả KH &amp; NCC</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Mã số thuế</label>
                      <input
                        type="text"
                        value={newMst}
                        onChange={(e) => setNewMst(e.target.value)}
                        placeholder="10 hoặc 13 chữ số"
                        className="w-full h-8 px-2.5 font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Điện thoại</label>
                      <input
                        type="text"
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        className="w-full h-8 px-2.5 font-mono border border-slate-200 rounded"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Tên đối tượng *</label>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full h-8 px-2.5 border border-slate-200 rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Địa chỉ</label>
                    <input
                      type="text"
                      value={newAddr}
                      onChange={(e) => setNewAddr(e.target.value)}
                      className="w-full h-8 px-2.5 border border-slate-200 rounded"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveRuleChecked}
                      onChange={(e) => setSaveRuleChecked(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    Đồng thời lưu quy tắc ánh xạ cho đối tượng mới này
                  </label>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingPartnerRow(null)}
                      className="h-8 px-3.5 text-slate-700 border border-slate-200 rounded"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                    >
                      Tạo &amp; Gán vào dòng
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
