import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  Check,
  Download,
  Filter,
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
  InvoiceRecord,
  InvoiceSessionStats,
  Partner,
  PartnerType,
  ReconciledRow,
  RuleMatchType,
  ValidationSummary,
} from '../types';
import {
  formatCurrencyVN,
  removeDiacritics,
} from '../utils/normalizeVN';
import {
  findSimilarRowsForPropagation,
  requiresPartnerCode,
  type PartnerResyncResult,
} from '../utils/reconciliationEngine';
import {
  deriveSafeKeywordPattern,
  extractQuickFilterKeyword,
  validateKeywordRulePattern,
} from '../utils/invoiceExtractor';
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
  onSelectAmbiguousInvoice: (rowId: string, invoice: InvoiceRecord) => void;
  onDismissAmbiguousInvoice: (rowId: string) => void;
  onConfirmVarianceMatch: (rowId: string) => void;
  onDismissVarianceMatch: (rowId: string) => void;
  onAssignPartnerToRow: (params: {
    rowId: string;
    partner: Partner;
    saveAsRule: boolean;
    ruleMatchType: RuleMatchType;
    rulePattern: string;
  }) => Promise<PartnerResyncResult | void>;
  onCreateNewPartnerForRow: (params: {
    rowId?: string;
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
  onBulkAssignPartnerToRows: (params: {
    rowIds: string[];
    partner: Partner;
    saveAsRule: boolean;
    rulePattern: string;
  }) => Promise<{ updatedCount: number; savedRule: boolean; ruleRejectedReason?: string }>;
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
  onSelectAmbiguousInvoice,
  onDismissAmbiguousInvoice,
  onConfirmVarianceMatch,
  onDismissVarianceMatch,
  onAssignPartnerToRow,
  onCreateNewPartnerForRow,
  onApplyPartnerToSimilarRows,
  onBulkAssignPartnerToRows,
  onBulkLearnRules,
  onOpenRulesModal,
  onOpenExportModal,
  onBackToUpload,
}: ReconciliationTableProps) {
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [descFilter, setDescFilter] = useState('');
  const [bulkPartner, setBulkPartner] = useState<Partner | null>(null);
  const [bulkSaveRule, setBulkSaveRule] = useState(true);
  const [bulkComboboxOpen, setBulkComboboxOpen] = useState(false);
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [creatingForBulk, setCreatingForBulk] = useState(false);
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
  const [ambiguousPickerRowId, setAmbiguousPickerRowId] = useState<string | null>(null);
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
        r.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' ||
        r.matchTier === 'TIER2_VARIANCE_SUGGESTED' ||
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
      if (
        r.needsPartnerReview ||
        r.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' ||
        r.matchTier === 'TIER2_VARIANCE_SUGGESTED' ||
        r.matchTier === 'TIER3_BATCH_SUGGESTED'
      ) {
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

  // Pre-normalize descriptions once per rows update for instantaneous keystroke filtering
  const normalizedDescByRowId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      map.set(r.id, removeDiacritics(r.description).toLowerCase());
    }
    return map;
  }, [rows]);

  const descFilterTokens = useMemo(() => {
    const norm = removeDiacritics(descFilter).toLowerCase().trim();
    if (!norm) return [];
    return norm.split(/\s+/).filter(Boolean);
  }, [descFilter]);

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
        if (
          !r.needsPartnerReview &&
          r.matchTier !== 'TIER2_AMBIGUOUS_AMOUNT' &&
          r.matchTier !== 'TIER2_VARIANCE_SUGGESTED' &&
          r.matchTier !== 'TIER3_BATCH_SUGGESTED'
        ) {
          return false;
        }
      } else if (activeTab === 'ERRORS') {
        if (!missingSet.has(r.id) && !r.taxRiskWarning) return false;
      } else if (activeTab === 'NON_INVOICE') {
        if (r.matchTier !== 'TIER1_NON_INVOICE') return false;
      } else if (activeTab === 'UNMATCHED') {
        if (r.matchTier !== 'UNMATCHED') return false;
      }

      if (descFilterTokens.length > 0) {
        const descNorm = normalizedDescByRowId.get(r.id) ?? '';
        for (const tok of descFilterTokens) {
          if (!descNorm.includes(tok)) return false;
        }
      }

      if (!q) return true;
      const hay = removeDiacritics(
        `${r.transactionDate} ${r.refNo} ${r.description} ${r.maDoiTuong} ${r.tenDoiTuong} ${r.mstDoiTuong} ${r.counterpartyName} ${r.counterpartyAccount} ${r.tkNo} ${r.tkCo} ${r.matchedInvoices
          .map((i) => i.soHoaDon)
          .join(' ')}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [rows, activeTab, search, descFilterTokens, normalizedDescByRowId, missingSet]);

  const unassignedFilteredRows = useMemo(
    () => filteredRows.filter((r) => !r.maDoiTuong.trim()),
    [filteredRows]
  );

  const bulkRuleValidation = useMemo(() => {
    const kw = descFilter.trim();
    if (!kw) return { valid: true };
    return validateKeywordRulePattern(kw, company.tenVietTat, company.tenCongTy);
  }, [descFilter, company.tenVietTat, company.tenCongTy]);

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

  const partnerByMst = useMemo(() => {
    const m = new Map<string, Partner>();
    for (const p of partners) {
      if (p.mst?.trim()) m.set(p.mst.trim().toUpperCase(), p);
    }
    return m;
  }, [partners]);

  const ambiguousPickerRow = useMemo(
    () => (ambiguousPickerRowId ? rows.find((r) => r.id === ambiguousPickerRowId) ?? null : null),
    [ambiguousPickerRowId, rows]
  );

  const showResyncToast = (resync?: PartnerResyncResult | void) => {
    if (!resync || resync.syncAction === 'UNCHANGED') return;
    const unlinkedPart =
      resync.unlinkedInvoiceNos.length > 0
        ? `Đã gỡ liên kết HĐ lệch MST (${resync.unlinkedInvoiceNos.join(', ')})`
        : '';
    if (resync.syncAction === 'RELINKED_1_1') {
      setToast(
        `${unlinkedPart ? `${unlinkedPart} và ` : ''}Tự động nối lại HĐ ${resync.relinkedInvoiceNos.join(
          ', '
        )} theo đúng đối tượng vừa chọn.`
      );
      setTimeout(() => setToast(''), 5500);
    } else if (resync.syncAction === 'RELINKED_BATCH_CONFIRMED') {
      setToast(
        `${unlinkedPart ? `${unlinkedPart} và ` : ''}Tự động nối lại danh sách HĐ (${resync.relinkedInvoiceNos.join(
          ', '
        )}) theo đối tượng vừa chọn.`
      );
      setTimeout(() => setToast(''), 5500);
    } else if (resync.syncAction === 'RELINKED_BATCH_SUGGESTED') {
      setToast(
        `${unlinkedPart ? `${unlinkedPart} và ` : ''}Tìm thấy gợi ý gộp ${
          resync.relinkedInvoiceNos.length
        } HĐ (${resync.relinkedInvoiceNos.join(', ')}) của đối tượng mới.`
      );
      setTimeout(() => setToast(''), 5500);
    } else if (resync.syncAction === 'UNLINKED_ONLY' && unlinkedPart) {
      setToast(`${unlinkedPart} (chưa có hóa đơn khớp số tiền của đối tượng mới).`);
      setTimeout(() => setToast(''), 5000);
    }
  };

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

    const resync = await onAssignPartnerToRow({
      rowId: row.id,
      partner: chosen,
      saveAsRule: saveAsRule && derivedPattern.trim().length > 0,
      ruleMatchType: derivedRuleType,
      rulePattern: derivedPattern,
    });
    showResyncToast(resync);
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

  const openBulkCreatePartnerModal = () => {
    setOpenComboboxRowId(null);
    setBulkComboboxOpen(false);
    setEditingPartnerRow(null);
    setCreatingForBulk(true);
    setPickerTab('CREATE');
    setModalErr('');
    setSaveRuleChecked(false);

    const firstRow = unassignedFilteredRows[0] || filteredRows[0];
    const isCredit = firstRow ? firstRow.credit > 0 : true;
    const prefix = isCredit ? 'KH' : 'NCC';
    const nextNum = String(partners.length + newSessionPartners.length + 1).padStart(3, '0');
    setNewCode(`${prefix}${nextNum}`);
    setNewMst(firstRow?.mstDoiTuong || firstRow?.matchedInvoices[0]?.mst || '');
    setNewName(firstRow?.tenDoiTuong || firstRow?.counterpartyName || descFilter.trim() || '');
    setNewType(isCredit ? 'KH' : 'NCC');
    setNewAddr('');
    setNewPhone('');
  };

  const handleQuickFilterByRow = (row: ReconciledRow) => {
    const kw = extractQuickFilterKeyword({
      description: row.description,
      counterpartyHint: row.counterpartyHint,
      counterpartyName: row.counterpartyName,
      companyShortName: company.tenVietTat,
      companyFullName: company.tenCongTy,
    });
    if (kw) {
      setDescFilter(kw);
    }
  };

  const handleExecuteBulkAssign = async (mode: 'UNASSIGNED_ONLY' | 'OVERWRITE_ALL') => {
    if (!bulkPartner) return;
    const targetRows = mode === 'UNASSIGNED_ONLY' ? unassignedFilteredRows : filteredRows;
    if (targetRows.length === 0) return;

    setBulkAssigning(true);
    try {
      const kw = descFilter.trim();
      const res = await onBulkAssignPartnerToRows({
        rowIds: targetRows.map((r) => r.id),
        partner: bulkPartner,
        saveAsRule: bulkSaveRule,
        rulePattern: kw,
      });

      const ruleSuffix = res.savedRule
        ? ` và đã lưu quy tắc "${kw}" cho kỳ sau.`
        : bulkSaveRule && res.ruleRejectedReason
        ? ` (Chưa lưu quy tắc "${kw}": ${res.ruleRejectedReason})`
        : '.';
      setToast(
        `Đã gán mã ${bulkPartner.maDoiTuong} (${bulkPartner.tenDoiTuong}) cho ${res.updatedCount} dòng${ruleSuffix}`
      );
      setTimeout(() => setToast(''), 5500);
    } finally {
      setBulkAssigning(false);
    }
  };

  const handleBulkLearn = async () => {
    const count = await onBulkLearnRules();
    setToast(
      count > 0
        ? `Đã học và lưu ${count} quy tắc ánh xạ mới cho ${company.tenVietTat}.`
        : 'Không có thêm quy tắc mới nào từ các dòng khớp chuẩn Ưu tiên 1.'
    );
    setTimeout(() => setToast(''), 4500);
  };

  const handleCreatePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartnerRow && !creatingForBulk) return;
    setModalErr('');
    if (!newCode.trim() || !newName.trim()) {
      setModalErr('Vui lòng nhập Mã đối tượng và Tên đối tượng.');
      return;
    }
    try {
      const targetRow = editingPartnerRow;
      const isBulkMode = creatingForBulk && !targetRow;
      const created = await onCreateNewPartnerForRow({
        rowId: targetRow?.id,
        maDoiTuong: newCode.trim().toUpperCase(),
        mst: newMst.trim(),
        tenDoiTuong: newName.trim(),
        loai: newType,
        diaChi: newAddr.trim(),
        dienThoai: newPhone.trim(),
        saveAsRule: isBulkMode ? false : saveRuleChecked,
      });
      setEditingPartnerRow(null);
      setCreatingForBulk(false);
      if (created) {
        if (isBulkMode) {
          setBulkPartner(created);
        } else if (targetRow) {
          checkAndOfferPropagation(targetRow, created);
        }
      }
      setToast(
        isBulkMode
          ? `Đã tạo đối tượng ${newCode.trim().toUpperCase()} và chọn sẵn trên thanh gán hàng loạt.`
          : `Đã tạo nhanh đối tượng ${newCode.trim().toUpperCase()} và lưu vào danh mục.`
      );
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

      {/* Bulk Assign Bar — Shown when description column filter is active with >= 1 matching row */}
      {descFilter.trim().length > 0 && filteredRows.length > 0 && (
        <div className="bg-blue-50/90 border border-blue-200 rounded-xl px-4 py-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-950">
              <Filter className="w-4 h-4 text-blue-700 shrink-0" />
              <span>
                Đang lọc{' '}
                <strong className="font-mono tabular-nums">{filteredRows.length}</strong> dòng với
                từ khóa{' '}
                <span className="font-mono font-semibold text-blue-800 bg-white/80 px-1.5 py-0.5 rounded border border-blue-200">
                  &ldquo;{descFilter.trim()}&rdquo;
                </span>{' '}
                (có{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    unassignedFilteredRows.length > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {unassignedFilteredRows.length}
                </strong>{' '}
                dòng chưa có mã)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDescFilter('')}
              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <X className="w-3 h-3" />
              Xóa bộ lọc
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[260px] flex-1 max-w-md">
              <PartnerSearchCombobox
                partners={partners}
                selectedCode={bulkPartner?.maDoiTuong || ''}
                selectedName={bulkPartner?.tenDoiTuong || ''}
                selectedMst={bulkPartner?.mst || ''}
                variant={bulkPartner ? 'default' : 'empty'}
                placeholder="Tìm & chọn mã đối tượng..."
                open={bulkComboboxOpen}
                onOpenChange={setBulkComboboxOpen}
                initialSearchHint={descFilter.trim()}
                showSaveRuleToggle={false}
                onSelectPartner={(chosen) => setBulkPartner(chosen)}
                onCreateNewPartner={openBulkCreatePartnerModal}
              />
            </div>

            <button
              type="button"
              onClick={openBulkCreatePartnerModal}
              className="inline-flex items-center gap-1 h-9 px-3 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-blue-100/60 rounded-lg whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tạo mới
            </button>

            <button
              type="button"
              disabled={!bulkPartner || unassignedFilteredRows.length === 0 || bulkAssigning}
              onClick={() => void handleExecuteBulkAssign('UNASSIGNED_ONLY')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              Gán cho các dòng chưa có mã ({unassignedFilteredRows.length} dòng)
            </button>

            <button
              type="button"
              disabled={!bulkPartner || filteredRows.length === 0 || bulkAssigning}
              onClick={() => void handleExecuteBulkAssign('OVERWRITE_ALL')}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-blue-900 bg-white hover:bg-blue-100/70 border border-blue-300 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Gán đè tất cả ({filteredRows.length} dòng)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
            <label className="inline-flex items-center gap-2 text-blue-950 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={bulkSaveRule}
                onChange={(e) => setBulkSaveRule(e.target.checked)}
                className="rounded border-blue-300 text-blue-700 focus:ring-blue-600"
              />
              <span>
                Lưu từ khóa{' '}
                <span className="font-mono font-semibold text-blue-800">
                  &ldquo;{descFilter.trim()}&rdquo;
                </span>{' '}
                làm quy tắc tự học cho kỳ sau
              </span>
            </label>
            {bulkSaveRule && !bulkRuleValidation.valid && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                {bulkRuleValidation.reason} (sẽ chỉ gán dòng, không lưu quy tắc)
              </span>
            )}
          </div>
        </div>
      )}

      {/* High-Density Accounting Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-slate-600">
              <tr>
                <th className="py-2 px-2.5 font-semibold w-10 text-center align-middle">#</th>
                <th className="py-2 px-2.5 font-semibold whitespace-nowrap align-middle">Ngày GD</th>
                <th className="py-2 px-2.5 font-semibold min-w-[340px] align-middle">
                  <div className="flex items-center gap-2">
                    <span className="whitespace-nowrap shrink-0">Diễn giải (Sửa trực tiếp)</span>
                    <div className="relative flex-1 min-w-[150px] font-normal">
                      <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={descFilter}
                        onChange={(e) => setDescFilter(e.target.value)}
                        placeholder="Lọc ký tự diễn giải..."
                        className={`w-full h-7 pl-6 pr-6 text-[11px] rounded-md border focus:outline-none focus:border-blue-600 transition-colors ${
                          descFilter.trim()
                            ? 'border-blue-500 bg-blue-50/50 text-slate-900 font-medium'
                            : 'border-slate-200 bg-white text-slate-800'
                        }`}
                      />
                      {descFilter && (
                        <button
                          type="button"
                          onClick={() => setDescFilter('')}
                          title="Xóa bộ lọc diễn giải"
                          aria-label="Xóa bộ lọc diễn giải"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {descFilter.trim() && (
                      <span className="text-[10px] font-mono font-semibold text-blue-700 bg-blue-100/80 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                        {filteredRows.length}
                      </span>
                    )}
                  </div>
                </th>
                <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap align-middle">
                  PS Nợ (Chi)
                </th>
                <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap align-middle">
                  PS Có (Thu)
                </th>
                <th className="py-2 px-2.5 font-semibold min-w-[190px] align-middle">
                  Đối chiếu Hóa đơn
                </th>
                <th className="py-2 px-2.5 font-semibold min-w-[280px] max-w-[360px] align-middle">
                  Mã &amp; Tên Đối tượng
                </th>
                <th className="py-2 px-2.5 font-semibold w-20 text-center align-middle">TK Nợ</th>
                <th className="py-2 px-2.5 font-semibold w-20 text-center align-middle">TK Có</th>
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
                      className={`group align-top transition-colors ${
                        isMissingPartner
                          ? 'bg-red-50/40 hover:bg-red-50/70'
                          : row.taxRiskWarning || row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT'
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
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={row.description}
                            onChange={(e) => onUpdateRow(row.id, { description: e.target.value })}
                            className="flex-1 min-w-0 px-1.5 py-1 text-xs text-slate-800 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-blue-600 rounded focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleQuickFilterByRow(row)}
                            title="Lọc nhanh theo đối tác / từ khóa của dòng này"
                            aria-label="Lọc nhanh theo dòng này"
                            className="p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 opacity-25 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                          >
                            <Filter className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {(row.counterpartyName ||
                          row.counterpartyAccount ||
                          row.counterpartyHint ||
                          row.extractedMst ||
                          (row.extractedInvoiceNumbers && row.extractedInvoiceNumbers.length > 0)) && (
                          <div className="text-[11px] text-slate-500 px-1.5 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 max-w-md">
                            {row.counterpartyName || row.counterpartyAccount ? (
                              <span className="truncate">
                                Đối ứng: {row.counterpartyName || '—'}
                                {row.counterpartyAccount ? ` · STK ${row.counterpartyAccount}` : ''}
                              </span>
                            ) : row.counterpartyHint ? (
                              <span className="truncate">
                                Gợi ý đối tác:{' '}
                                <span className="font-mono font-medium text-slate-700">
                                  {row.counterpartyHint}
                                </span>
                              </span>
                            ) : null}
                            {row.extractedMst && (
                              <span className="font-mono text-indigo-700">
                                · MST tách: {row.extractedMst}
                              </span>
                            )}
                            {row.extractedInvoiceNumbers && row.extractedInvoiceNumbers.length > 0 && (
                              <span className="font-mono text-slate-600">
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

                        {row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' &&
                          row.ambiguousInvoiceCandidates &&
                          row.ambiguousInvoiceCandidates.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded">
                                <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
                                <span>
                                  {row.ambiguousInvoiceCandidates.length === 1
                                    ? 'Trùng tiền · Cần xác nhận (1 HĐ)'
                                    : `Trùng tiền (Có ${row.ambiguousInvoiceCandidates.length} HĐ cùng số tiền)`}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 leading-snug">
                                Chưa tự động chốt do thiếu thông tin định danh trên sao kê.
                              </div>
                              <button
                                type="button"
                                onClick={() => setAmbiguousPickerRowId(row.id)}
                                className="inline-flex items-center gap-1 h-6 px-2.5 text-[11px] font-semibold text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded transition-colors"
                              >
                                {row.ambiguousInvoiceCandidates.length === 1
                                  ? 'Xem & chọn HĐ (1)'
                                  : `Chọn đúng HĐ (${row.ambiguousInvoiceCandidates.length})`}
                              </button>
                            </div>
                          )}

                        {row.matchTier === 'TIER2_VARIANCE_SUGGESTED' &&
                          row.suggestedVarianceInvoices &&
                          row.suggestedVarianceInvoices.length > 0 && (() => {
                            const sumInv = row.suggestedVarianceInvoices.reduce(
                              (s, inv) => s + inv.tongTien,
                              0
                            );
                            const stmtAmt = row.credit > 0 ? row.credit : row.debit;
                            const diff = row.varianceAmount ?? Math.round(stmtAmt - sumInv);
                            const invNos = row.suggestedVarianceInvoices
                              .map((i) => i.soHoaDon)
                              .join(', ');
                            const isPartial = row.varianceKind === 'PARTIAL_PAYMENT';
                            const isIncomplete = row.varianceKind === 'INCOMPLETE_INVOICE_LIST';
                            const pct =
                              sumInv > 0
                                ? Math.max(1, Math.min(99, Math.round((stmtAmt / sumInv) * 100)))
                                : 0;

                            return (
                              <div
                                className={`space-y-1.5 p-2 rounded-md border ${
                                  isPartial
                                    ? 'bg-sky-50/70 border-sky-200'
                                    : 'bg-indigo-50/70 border-indigo-200'
                                }`}
                              >
                                <div
                                  className={`text-[11px] font-semibold leading-snug ${
                                    isPartial ? 'text-sky-900' : 'text-indigo-900'
                                  }`}
                                >
                                  {isPartial
                                    ? `Gợi ý trả 1 phần (${pct}%) · HĐ ${invNos}`
                                    : isIncomplete
                                    ? `Gợi ý khớp ${row.suggestedVarianceInvoices.length}/${
                                        row.extractedInvoiceNumbers?.length ??
                                        row.suggestedVarianceInvoices.length
                                      } HĐ (${invNos})`
                                    : `Gợi ý lệch phí/làm tròn · HĐ ${invNos}`}
                                </div>

                                <div className="text-[11px] text-slate-700 font-mono tabular-nums leading-snug">
                                  {isPartial ? (
                                    <>
                                      Sao kê {formatCurrencyVN(stmtAmt)} / HĐ {formatCurrencyVN(sumInv)} đ
                                      <span className="text-sky-800 font-semibold">
                                        {' '}
                                        (Còn lại {formatCurrencyVN(Math.max(0, sumInv - stmtAmt))} đ)
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      HĐ {formatCurrencyVN(sumInv)} đ · Sao kê {formatCurrencyVN(stmtAmt)} đ ·{' '}
                                      <span className="text-indigo-800 font-semibold">
                                        Lệch {diff > 0 ? '+' : ''}
                                        {formatCurrencyVN(diff)} đ
                                      </span>
                                    </>
                                  )}
                                </div>

                                {row.missingInvoiceNumbers && row.missingInvoiceNumbers.length > 0 && (
                                  <div className="text-[11px] text-amber-800 font-medium">
                                    Thiếu HĐ chưa có trong bảng kê: {row.missingInvoiceNumbers.join(', ')}
                                  </div>
                                )}

                                <div className="flex items-center gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => onConfirmVarianceMatch(row.id)}
                                    className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-semibold text-white rounded transition-colors ${
                                      isPartial
                                        ? 'bg-sky-700 hover:bg-sky-800'
                                        : 'bg-indigo-700 hover:bg-indigo-800'
                                    }`}
                                  >
                                    <Check className="w-3 h-3" />
                                    Xác nhận khớp
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDismissVarianceMatch(row.id)}
                                    className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors"
                                  >
                                    <X className="w-3 h-3" />
                                    Bỏ qua
                                  </button>
                                </div>
                              </div>
                            );
                          })()}

                        {row.matchTier === 'TIER3_BATCH_SUGGESTED' && row.suggestedBatchInvoices && (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-blue-800 font-semibold">
                                Gợi ý gộp {row.suggestedBatchInvoices.length} HĐ:
                              </span>
                              {Boolean(row.suggestedBatchVariance) && (
                                <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded">
                                  Lệch {(row.suggestedBatchVariance || 0) > 0 ? '+' : ''}
                                  {formatCurrencyVN(row.suggestedBatchVariance || 0)} đ
                                </span>
                              )}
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
                            {row.unmatchedReason && (
                              <div className="text-[11px] text-slate-500 leading-snug">
                                {row.unmatchedReason}
                              </div>
                            )}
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
                            const isAmbiguousRow =
                              row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' &&
                              Boolean(row.ambiguousInvoiceCandidates?.length);
                            return (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-1.5 px-0.5">
                                  {isAmbiguousRow ? (
                                    <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                      Cần chọn đúng HĐ trùng tiền
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                      <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                                      CHƯA CÓ MÃ
                                    </span>
                                  )}
                                  {isAmbiguousRow ? (
                                    <button
                                      type="button"
                                      onClick={() => setAmbiguousPickerRowId(row.id)}
                                      className="inline-flex items-center gap-1 h-5 px-2 text-[10px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded whitespace-nowrap"
                                    >
                                      Chọn HĐ
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openPartnerModal(row, 'CREATE')}
                                      className="inline-flex items-center gap-1 h-5 px-1.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded"
                                    >
                                      <UserPlus className="w-3 h-3" />
                                      Tạo mới
                                    </button>
                                  )}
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
      {(editingPartnerRow || creatingForBulk) && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {editingPartnerRow
                    ? `Ánh xạ Mã Đối tượng — Dòng #${editingPartnerRow.rowIndex}`
                    : 'Tạo nhanh Đối tượng mới — Thanh gán hàng loạt'}
                </h3>
                <p className="text-[11px] text-slate-500 truncate max-w-md mt-0.5">
                  {editingPartnerRow
                    ? editingPartnerRow.description
                    : `Đang lọc từ khóa "${descFilter.trim()}" (${filteredRows.length} dòng)`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPartnerRow(null);
                  setCreatingForBulk(false);
                }}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingPartnerRow && (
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
            )}

            <div className="p-5 space-y-4">
              {modalErr && (
                <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {modalErr}
                </div>
              )}

              {editingPartnerRow && pickerTab === 'SELECT' ? (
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
                            }).then((resync) => {
                              setEditingPartnerRow(null);
                              showResyncToast(resync);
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
                  {editingPartnerRow && (
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveRuleChecked}
                        onChange={(e) => setSaveRuleChecked(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      Đồng thời lưu quy tắc ánh xạ cho đối tượng mới này
                    </label>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPartnerRow(null);
                        setCreatingForBulk(false);
                      }}
                      className="h-8 px-3.5 text-slate-700 border border-slate-200 rounded"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                    >
                      {editingPartnerRow ? 'Tạo & Gán vào dòng' : 'Tạo & Chọn đối tượng'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ambiguous Same-Amount Invoice Picker Modal */}
      {ambiguousPickerRow &&
        ambiguousPickerRow.ambiguousInvoiceCandidates &&
        ambiguousPickerRow.ambiguousInvoiceCandidates.length > 0 && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
              <div className="flex items-start justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-amber-50/70">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Chọn đúng Hóa đơn trùng số tiền — Dòng #{ambiguousPickerRow.rowIndex}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 whitespace-normal break-words leading-snug">
                    Ngày <span className="font-mono">{ambiguousPickerRow.transactionDate}</span> · Số
                    tiền{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrencyVN(
                        ambiguousPickerRow.credit > 0
                          ? ambiguousPickerRow.credit
                          : ambiguousPickerRow.debit
                      )}{' '}
                      đ
                    </span>{' '}
                    · Diễn giải: <span className="text-slate-800">{ambiguousPickerRow.description}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAmbiguousPickerRowId(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg shrink-0"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-2">
                <div className="text-xs text-slate-600 pb-1">
                  Có{' '}
                  <strong className="text-amber-800">
                    {ambiguousPickerRow.ambiguousInvoiceCandidates.length} hóa đơn
                  </strong>{' '}
                  cùng số tiền chưa khớp. Bấm chọn đúng hóa đơn để điền đồng thời{' '}
                  <strong>Số hóa đơn</strong> và <strong>Mã đối tượng</strong>:
                </div>

                {ambiguousPickerRow.ambiguousInvoiceCandidates.map((inv) => {
                  const catalogPartner = inv.mst?.trim()
                    ? partnerByMst.get(inv.mst.trim().toUpperCase()) ??
                      partnerByCode.get(inv.mst.trim().toUpperCase())
                    : undefined;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        onSelectAmbiguousInvoice(ambiguousPickerRow.id, inv);
                        setAmbiguousPickerRowId(null);
                        setToast(
                          catalogPartner
                            ? `Đã chọn HĐ ${inv.soHoaDon} và gán mã ${catalogPartner.maDoiTuong} (${catalogPartner.tenDoiTuong}).`
                            : `Đã chọn HĐ ${inv.soHoaDon} (${inv.tenDoiTuong} — MST ${inv.mst}).`
                        );
                        setTimeout(() => setToast(''), 5000);
                      }}
                      className="w-full text-left p-3.5 border border-slate-200 hover:border-blue-500 hover:bg-blue-50/50 rounded-lg transition-colors space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded">
                            HĐ {inv.soHoaDon}
                          </span>
                          <span className="font-mono text-slate-600">Ngày {inv.ngayHoaDon}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-slate-700">
                            MST: <strong>{inv.mst || '—'}</strong>
                          </span>
                          {catalogPartner && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded">
                              Mã ĐT: {catalogPartner.maDoiTuong}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatCurrencyVN(inv.tongTien)} đ
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-800 whitespace-normal break-words leading-snug">
                        {inv.tenDoiTuong}
                      </div>
                      {!catalogPartner && (
                        <div className="text-[11px] text-amber-700">
                          (MST này chưa có trong danh mục — chọn xong bạn có thể bấm &ldquo;Tạo
                          mới&rdquo; để thêm nhanh)
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onDismissAmbiguousInvoice(ambiguousPickerRow.id);
                    setAmbiguousPickerRowId(null);
                    setToast(
                      `Đã chuyển dòng #${ambiguousPickerRow.rowIndex} sang trạng thái Chưa khớp hóa đơn.`
                    );
                    setTimeout(() => setToast(''), 4000);
                  }}
                  className="h-8 px-3 font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors"
                >
                  Không phải HĐ nào (Chuyển Chưa khớp)
                </button>
                <button
                  type="button"
                  onClick={() => setAmbiguousPickerRowId(null)}
                  className="h-8 px-3.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
