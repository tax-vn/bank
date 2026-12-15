import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Database,
  HardDrive,
  Palette,
  Plus,
  Settings,
  Sparkles,
} from 'lucide-react';
import type {
  BankAccount,
  ColumnMappingConfig,
  Company,
  KeywordCategoryConfig,
  MappingRule,
  Partner,
  PartnerType,
  ReconciledRow,
  RuleMatchType,
} from './types';
import { companyRepo } from './services/storage/companyRepo';
import { bankAccountRepo } from './services/storage/bankAccountRepo';
import { partnerRepo } from './services/storage/partnerRepo';
import { ruleRepo } from './services/storage/ruleRepo';
import { getUnsavedBackupChanges } from './services/storage/db';
import { createSampleCompanyAndData } from './services/storage/sampleDataService';
import {
  extractInvoicesFromRows,
  extractStatementRows,
  type InvoiceField,
  type RawSheetData,
} from './utils/excelParsers';
import { detectBankStatementStructure } from './utils/bankStatementDetector';
import { detectInvoiceColumns } from './utils/excelParsers';
import {
  computeValidationSummary,
  confirmBatchMatchOnRow,
  DEFAULT_KEYWORD_CONFIGS,
  extractBulkRuleCandidates,
  loadTier1KeywordConfigs,
  runReconciliationEngine,
  saveTier1KeywordConfigs,
} from './utils/reconciliationEngine';
import { normalizeCompanyName } from './utils/normalizeVN';
import { parseBankAmount } from './utils/bankStatementDetector';
import { CompanySwitcher } from './components/CompanySwitcher';
import { CompanyManagerModal, type ManagerTab } from './components/CompanyManagerModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { UploadWizard } from './components/UploadWizard';
import { ColumnMapper } from './components/ColumnMapper';
import { ReconciliationTable } from './components/ReconciliationTable';
import { MappingRulesModal } from './components/MappingRulesModal';
import { MisaExportModal } from './components/MisaExportModal';
import { AppearanceModal } from './components/AppearanceModal';
import { UserGuideModal } from './components/UserGuideModal';
import {
  applyAppearanceToDocument,
  DEFAULT_APPEARANCE,
  loadAppearanceSettings,
  saveAppearanceSettings,
  type AppearanceSettings,
} from './services/appearanceService';
import defaultBrandIcon from './assets/images/brand_icon_accounting_1797246505817.jpg';

type WorkspaceStage = 'UPLOAD' | 'MAP_COLUMNS' | 'RECONCILE';

const ACTIVE_COMPANY_KEY = 'snh_active_company_id';

export default function App() {
  const [loading, setLoading] = useState(true);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompany, setActiveCompany] = useState<Company | null>(null);

  // Active company isolated IndexedDB data
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [selectedBankAccount, setSelectedBankAccount] = useState<BankAccount | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [rules, setRules] = useState<MappingRule[]>([]);

  // Active reconciliation session (strictly cleared on company switch!)
  const [stage, setStage] = useState<WorkspaceStage>('UPLOAD');
  const [statementFile, setStatementFile] = useState<RawSheetData | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<RawSheetData | null>(null);
  const [keywordConfigs, setKeywordConfigs] = useState<KeywordCategoryConfig[]>(
    DEFAULT_KEYWORD_CONFIGS
  );
  const [reconciledRows, setReconciledRows] = useState<ReconciledRow[]>([]);
  const [newSessionPartners, setNewSessionPartners] = useState<Partner[]>([]);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('0');
  const [closingBalanceInput, setClosingBalanceInput] = useState('');

  // Modals & backup reminder
  const [managerOpen, setManagerOpen] = useState(false);
  const [managerInitialTab, setManagerInitialTab] = useState<ManagerTab>('COMPANIES');
  const [managerStartCreate, setManagerStartCreate] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    loadAppearanceSettings()
  );
  const [unsavedChanges, setUnsavedChanges] = useState<number>(() => getUnsavedBackupChanges());
  const [creatingSample, setCreatingSample] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  useEffect(() => {
    applyAppearanceToDocument(appearance, defaultBrandIcon);
    saveAppearanceSettings(appearance);
  }, [appearance]);

  const resetSessionState = useCallback(() => {
    setStage('UPLOAD');
    setStatementFile(null);
    setInvoiceFile(null);
    setReconciledRows([]);
    setNewSessionPartners([]);
    setOpeningBalanceInput('0');
    setClosingBalanceInput('');
  }, []);

  const loadCompanySubData = useCallback(async (companyId: string, preferredBankId?: string) => {
    const [bks, pts, rls] = await Promise.all([
      bankAccountRepo.listByCompany(companyId),
      partnerRepo.listByCompany(companyId),
      ruleRepo.listByCompany(companyId),
    ]);
    setBankAccounts(bks);
    setPartners(pts);
    setRules(rls);
    setKeywordConfigs(loadTier1KeywordConfigs(companyId));
    setSelectedBankAccount((prev) => {
      const targetId = preferredBankId ?? prev?.id;
      const found = targetId ? bks.find((b) => b.id === targetId) : undefined;
      return found ?? bks[0] ?? null;
    });
  }, []);

  const handleKeywordConfigsChange = useCallback(
    (next: KeywordCategoryConfig[]) => {
      setKeywordConfigs(next);
      if (activeCompany) {
        saveTier1KeywordConfigs(activeCompany.id, next);
      }
    },
    [activeCompany]
  );

  const refreshAllFromDb = useCallback(
    async (selectCompanyId?: string, clearSessionIfCompanyChanged = true) => {
      try {
        setDbError(null);
        const list = await companyRepo.list();
        setCompanies(list);

        let nextCompany: Company | null = null;
        if (selectCompanyId) {
          nextCompany = list.find((c) => c.id === selectCompanyId) ?? null;
        } else {
          const savedId = localStorage.getItem(ACTIVE_COMPANY_KEY);
          nextCompany =
            (savedId ? list.find((c) => c.id === savedId) : undefined) ?? list[0] ?? null;
        }

        const companyChanged = nextCompany?.id !== activeCompany?.id;
        setActiveCompany(nextCompany);

        if (nextCompany) {
          localStorage.setItem(ACTIVE_COMPANY_KEY, nextCompany.id);
          if (companyChanged && clearSessionIfCompanyChanged) {
            resetSessionState();
          }
          await loadCompanySubData(nextCompany.id);
        } else {
          localStorage.removeItem(ACTIVE_COMPANY_KEY);
          setBankAccounts([]);
          setSelectedBankAccount(null);
          setPartners([]);
          setRules([]);
          resetSessionState();
        }
      } catch (err) {
        console.error('IndexedDB load error:', err);
        setDbError(
          err instanceof Error
            ? err.message
            : 'Không thể mở cơ sở dữ liệu IndexedDB trên trình duyệt này.'
        );
      } finally {
        setLoading(false);
      }
    },
    [activeCompany?.id, loadCompanySubData, resetSessionState]
  );

  useEffect(() => {
    void refreshAllFromDb();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<number>;
      setUnsavedChanges(typeof custom.detail === 'number' ? custom.detail : getUnsavedBackupChanges());
    };
    window.addEventListener('snh-mutation-count', handler);
    return () => window.removeEventListener('snh-mutation-count', handler);
  }, []);

  // Strict Data Isolation when switching company
  const handleSwitchCompany = async (company: Company) => {
    if (company.id === activeCompany?.id) return;
    resetSessionState();
    setActiveCompany(company);
    localStorage.setItem(ACTIVE_COMPANY_KEY, company.id);
    await loadCompanySubData(company.id);
  };

  const handleCreateSampleCompanyAndRun = async (runDirectlyToTable = false) => {
    setCreatingSample(true);
    try {
      const bundle = await createSampleCompanyAndData();
      const list = await companyRepo.list();
      setCompanies(list);
      setActiveCompany(bundle.company);
      localStorage.setItem(ACTIVE_COMPANY_KEY, bundle.company.id);

      const [bks, pts, rls] = await Promise.all([
        bankAccountRepo.listByCompany(bundle.company.id),
        partnerRepo.listByCompany(bundle.company.id),
        ruleRepo.listByCompany(bundle.company.id),
      ]);
      setBankAccounts(bks);
      setSelectedBankAccount(bundle.bankAccount);
      setPartners(pts);
      setRules(rls);

      const rawStmt: RawSheetData = {
        fileName: 'Mau_SaoKe_VCB_Thang11.xlsx',
        sheetNames: ['SaoKe_VCB'],
        selectedSheet: 'SaoKe_VCB',
        rows: bundle.rawStatementRows,
      };
      const rawInv: RawSheetData = {
        fileName: 'Mau_HoaDon_Thang11.xlsx',
        sheetNames: ['BangKe_HoaDon'],
        selectedSheet: 'BangKe_HoaDon',
        rows: bundle.rawInvoiceRows,
      };
      setStatementFile(rawStmt);
      setInvoiceFile(rawInv);
      setNewSessionPartners([]);
      setOpeningBalanceInput(String(bundle.openingBalance));
      setClosingBalanceInput(String(bundle.expectedClosingBalance));

      if (runDirectlyToTable) {
        const detStmt = detectBankStatementStructure(rawStmt.rows);
        const detInv = detectInvoiceColumns(rawInv.rows);
        const parsedStmt = extractStatementRows(
          rawStmt.rows,
          detStmt.headerRowIndex,
          detStmt.columnMap
        );
        const parsedInv = extractInvoicesFromRows(
          rawInv.rows,
          detInv.headerRowIndex,
          detInv.columnMap
        );
        const reconciled = runReconciliationEngine({
          statementRows: parsedStmt,
          invoices: parsedInv,
          partners: pts,
          rules: rls,
          regime: bundle.company.cheDoKeToan,
          keywordConfigs: loadTier1KeywordConfigs(bundle.company.id),
          companyShortName: bundle.company.tenVietTat,
          companyFullName: bundle.company.tenCongTy,
        });
        setReconciledRows(reconciled);
        setStage('RECONCILE');
      } else {
        setStage('MAP_COLUMNS');
      }
    } finally {
      setCreatingSample(false);
    }
  };

  const handleConfirmMappingAndReconcile = async (params: {
    statementConfig: ColumnMappingConfig;
    invoiceHeaderRowIndex: number;
    invoiceColumnMap: Partial<Record<InvoiceField, number>>;
    saveMappingToAccount: boolean;
  }) => {
    if (!activeCompany || !selectedBankAccount || !statementFile) return;

    if (params.saveMappingToAccount) {
      await bankAccountRepo.updateColumnMapping(selectedBankAccount.id, params.statementConfig);
      const updated = await bankAccountRepo.getById(selectedBankAccount.id);
      if (updated) {
        setSelectedBankAccount(updated);
        setBankAccounts((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      }
    }

    const parsedStmt = extractStatementRows(
      statementFile.rows,
      params.statementConfig.headerRowIndex,
      params.statementConfig.columnMap
    );

    const parsedInv = invoiceFile
      ? extractInvoicesFromRows(
          invoiceFile.rows,
          params.invoiceHeaderRowIndex,
          params.invoiceColumnMap
        )
      : [];

    const reconciled = runReconciliationEngine({
      statementRows: parsedStmt,
      invoices: parsedInv,
      partners,
      rules,
      regime: activeCompany.cheDoKeToan,
      keywordConfigs,
      companyShortName: activeCompany.tenVietTat,
      companyFullName: activeCompany.tenCongTy,
    });

    setReconciledRows(reconciled);
    setNewSessionPartners([]);
    setStage('RECONCILE');
  };

  // Validation computation
  const validation = useMemo(() => {
    const opening = parseBankAmount(openingBalanceInput);
    const closing =
      closingBalanceInput.trim() === '' ? null : parseBankAmount(closingBalanceInput);
    return computeValidationSummary(reconciledRows, partners, opening, closing);
  }, [reconciledRows, partners, openingBalanceInput, closingBalanceInput]);

  const autoMatchRate = useMemo(() => {
    if (reconciledRows.length === 0) return 0;
    const matched = reconciledRows.filter(
      (r) =>
        r.matchTier === 'TIER1_NON_INVOICE' ||
        r.matchTier === 'TIER2_EXACT_1_1' ||
        r.matchTier === 'TIER3_BATCH_CONFIRMED'
    ).length;
    return Math.round((matched / reconciledRows.length) * 100);
  }, [reconciledRows]);

  const handleUpdateRow = (rowId: string, patch: Partial<ReconciledRow>) => {
    setReconciledRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r))
    );
  };

  const handleConfirmBatchMatch = (rowId: string) => {
    setReconciledRows((prev) => confirmBatchMatchOnRow(prev, rowId, partners));
  };

  const handleAssignPartnerToRow = async (params: {
    rowId: string;
    partner: Partner;
    saveAsRule: boolean;
    ruleMatchType: RuleMatchType;
    rulePattern: string;
  }) => {
    if (!activeCompany) return;
    const targetRow = reconciledRows.find((r) => r.id === params.rowId);

    setReconciledRows((prev) =>
      prev.map((r) =>
        r.id === params.rowId
          ? {
              ...r,
              maDoiTuong: params.partner.maDoiTuong,
              tenDoiTuong: params.partner.tenDoiTuong,
              mstDoiTuong: params.partner.mst || r.mstDoiTuong,
              diaChiDoiTuong: params.partner.diaChi,
              partnerSource: 'MANUAL',
              needsPartnerReview: false,
            }
          : r
      )
    );

    if (params.saveAsRule && params.rulePattern.trim()) {
      await ruleRepo.upsertRule({
        companyId: activeCompany.id,
        pattern: params.rulePattern.trim(),
        matchType: params.ruleMatchType,
        maDoiTuong: params.partner.maDoiTuong,
        tkNoGoiY: targetRow?.tkNo,
        tkCoGoiY: targetRow?.tkCo,
      });
      const updatedRules = await ruleRepo.listByCompany(activeCompany.id);
      setRules(updatedRules);
    }
  };

  const handleCreateNewPartnerForRow = async (params: {
    rowId: string;
    maDoiTuong: string;
    mst: string;
    tenDoiTuong: string;
    loai: PartnerType;
    diaChi: string;
    dienThoai: string;
    saveAsRule: boolean;
  }): Promise<Partner | null> => {
    if (!activeCompany) return null;
    const created = await partnerRepo.upsertPartner({
      companyId: activeCompany.id,
      maDoiTuong: params.maDoiTuong,
      mst: params.mst,
      tenDoiTuong: params.tenDoiTuong,
      loai: params.loai,
      diaChi: params.diaChi,
      dienThoai: params.dienThoai,
    });

    const updatedPartners = await partnerRepo.listByCompany(activeCompany.id);
    setPartners(updatedPartners);
    setNewSessionPartners((prev) => {
      const exists = prev.some((p) => p.maDoiTuong.toUpperCase() === created.maDoiTuong.toUpperCase());
      return exists ? prev.map((p) => (p.maDoiTuong.toUpperCase() === created.maDoiTuong.toUpperCase() ? created : p)) : [...prev, created];
    });

    const targetRow = reconciledRows.find((r) => r.id === params.rowId);

    // Update the edited row AND any other row in the session sharing the same invoice MST
    setReconciledRows((prev) =>
      prev.map((r) => {
        const sameRow = r.id === params.rowId;
        const sameUnmappedMst =
          !r.maDoiTuong &&
          Boolean(created.mst) &&
          (r.mstDoiTuong === created.mst || r.matchedInvoices[0]?.mst === created.mst);

        if (sameRow || sameUnmappedMst) {
          return {
            ...r,
            maDoiTuong: created.maDoiTuong,
            tenDoiTuong: created.tenDoiTuong,
            mstDoiTuong: created.mst || r.mstDoiTuong,
            diaChiDoiTuong: created.diaChi,
            partnerSource: sameRow ? 'MANUAL' : 'MST_INVOICE',
            needsPartnerReview: false,
          };
        }
        return r;
      })
    );

    if (params.saveAsRule && targetRow) {
      const stk = targetRow.counterpartyAccount.trim();
      const core =
        targetRow.counterpartyHint && targetRow.counterpartyHint.length >= 2
          ? targetRow.counterpartyHint
          : normalizeCompanyName(created.tenDoiTuong);
      if (stk.length >= 6) {
        await ruleRepo.upsertRule({
          companyId: activeCompany.id,
          pattern: stk,
          matchType: 'COUNTERPARTY_STK',
          maDoiTuong: created.maDoiTuong,
          tkNoGoiY: targetRow.tkNo,
          tkCoGoiY: targetRow.tkCo,
        });
      } else if (core.length >= 2) {
        await ruleRepo.upsertRule({
          companyId: activeCompany.id,
          pattern: core,
          matchType: 'KEYWORD',
          maDoiTuong: created.maDoiTuong,
          tkNoGoiY: targetRow.tkNo,
          tkCoGoiY: targetRow.tkCo,
        });
      }
      const updatedRules = await ruleRepo.listByCompany(activeCompany.id);
      setRules(updatedRules);
    }

    return created;
  };

  const handleApplyPartnerToSimilarRows = async (params: {
    rowIds: string[];
    partner: Partner;
    hint: string;
    tkNoGoiY?: string;
    tkCoGoiY?: string;
  }) => {
    if (!activeCompany || params.rowIds.length === 0) return;
    const idSet = new Set(params.rowIds);

    setReconciledRows((prev) =>
      prev.map((r) =>
        idSet.has(r.id)
          ? {
              ...r,
              maDoiTuong: params.partner.maDoiTuong,
              tenDoiTuong: params.partner.tenDoiTuong,
              mstDoiTuong: params.partner.mst || r.mstDoiTuong,
              diaChiDoiTuong: params.partner.diaChi,
              partnerSource: 'RULE_COMPANY',
              needsPartnerReview: false,
            }
          : r
      )
    );

    if (params.hint.trim()) {
      await ruleRepo.upsertRule({
        companyId: activeCompany.id,
        pattern: params.hint.trim(),
        matchType: 'KEYWORD',
        maDoiTuong: params.partner.maDoiTuong,
        tkNoGoiY: params.tkNoGoiY,
        tkCoGoiY: params.tkCoGoiY,
      });
      const updatedRules = await ruleRepo.listByCompany(activeCompany.id);
      setRules(updatedRules);
    }
  };

  const handleBulkLearnRules = async (): Promise<number> => {
    if (!activeCompany) return 0;
    const candidates = extractBulkRuleCandidates(reconciledRows);
    if (candidates.length === 0) return 0;
    const savedCount = await ruleRepo.bulkUpsertRules(activeCompany.id, candidates);
    const updatedRules = await ruleRepo.listByCompany(activeCompany.id);
    setRules(updatedRules);
    return savedCount;
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas text-slate-900">
      {/* Top Navigation Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            {appearance.logoStyle === 'LOGO_ONLY' && appearance.customLogoDataUrl ? (
              <img
                src={appearance.customLogoDataUrl}
                alt={appearance.brandName || DEFAULT_APPEARANCE.brandName}
                className="h-8 max-w-[160px] object-contain"
              />
            ) : (
              <>
                <img
                  src={
                    appearance.customLogoDataUrl ||
                    appearance.customIconDataUrl ||
                    defaultBrandIcon
                  }
                  alt={appearance.brandName || DEFAULT_APPEARANCE.brandName}
                  className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <span className="text-sm font-bold tracking-tight text-slate-900">
                  {appearance.brandName || DEFAULT_APPEARANCE.brandName}
                </span>
              </>
            )}
          </div>

          <span className="hidden sm:inline text-slate-300">/</span>

          <CompanySwitcher
            companies={companies}
            activeCompany={activeCompany}
            onSelectCompany={(c) => void handleSwitchCompany(c)}
            onAddCompany={() => {
              setManagerInitialTab('COMPANIES');
              setManagerStartCreate(true);
              setManagerOpen(true);
            }}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setManagerInitialTab('COMPANIES');
              setManagerStartCreate(true);
              setManagerOpen(true);
            }}
            className="hidden xl:flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm công ty
          </button>

          <button
            type="button"
            onClick={() => {
              setManagerInitialTab('COMPANIES');
              setManagerStartCreate(false);
              setManagerOpen(true);
            }}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5 text-slate-500" />
            Quản trị Công ty
          </button>

          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            className="hidden md:flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <HardDrive className="w-3.5 h-3.5 text-slate-500" />
            Sao lưu / Khôi phục
          </button>

          <button
            type="button"
            onClick={() => setAppearanceOpen(true)}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Tùy chỉnh màu nền, phông chữ, cỡ chữ và logo thương hiệu riêng"
          >
            <Palette className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden lg:inline">Giao diện</span>
          </button>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Xem & tải tài liệu hướng dẫn sử dụng"
          >
            <BookOpen className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden lg:inline">Hướng dẫn</span>
          </button>
        </div>
      </header>

      {/* Periodic Backup Reminder Banner (when >= 5 local changes since last backup) */}
      {unsavedChanges >= 5 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Bạn đã thực hiện <strong>{unsavedChanges}</strong> thay đổi dữ liệu mới trên trình duyệt máy này. Nên xuất file sao lưu <code className="font-mono">.json</code> định kỳ để tránh mất dữ liệu khi xóa bộ nhớ trình duyệt.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            className="text-xs font-semibold text-amber-900 underline hover:text-amber-950 whitespace-nowrap"
          >
            Sao lưu ngay
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 p-4 lg:p-6">
        {dbError && (
          <div className="max-w-3xl mx-auto mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex flex-wrap items-center justify-between gap-3">
            <span>Lỗi cơ sở dữ liệu cục bộ (IndexedDB): {dbError}</span>
            <button
              type="button"
              onClick={() => void refreshAllFromDb()}
              className="h-8 px-3 font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
            >
              Thử mở lại
            </button>
          </div>
        )}
        {loading ? (
          <div className="max-w-5xl mx-auto py-16 text-center text-sm text-slate-500">
            Đang nạp dữ liệu cục bộ từ IndexedDB...
          </div>
        ) : !activeCompany ? (
          /* Empty state when no company exists yet */
          <div className="max-w-3xl mx-auto my-8 bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
                <Database className="w-4 h-4" />
                <span>Lưu trữ cục bộ IndexedDB · Bảo mật tuyệt đối 100% trên trình duyệt</span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Đối chiếu Sao kê Ngân hàng &amp; Xuất Import MISA AMIS Đa Công Ty
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Quản lý riêng biệt từng doanh nghiệp dịch vụ kế toán, tự động nhận diện cấu trúc sao kê ngân hàng Việt Nam (VCB, ACB, BIDV, Sacombank, Techcombank, MB, VietinBank, VPBank), đối chiếu hóa đơn 3 tầng và xuất đủ 5 sheet chuẩn Import MISA AMIS.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
              <div>
                <div className="font-semibold text-slate-900 mb-1">01. Đa công ty cô lập</div>
                <div>Danh mục đối tượng, tài khoản NH và quy tắc ánh xạ lưu riêng theo từng MST.</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 mb-1">02. Đối chiếu 3 tầng</div>
                <div>Phân loại phí/thuế/lương, khớp 1-1 chính xác và gợi ý tổ hợp thanh toán gộp 1-nhiều.</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 mb-1">03. 3 Chốt kiểm soát</div>
                <div>Kiểm tra số dư PDF, bắt buộc mã 131/331/141 và cảnh báo rủi ro khấu trừ thuế GTGT.</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={creatingSample}
                onClick={() => void handleCreateSampleCompanyAndRun(true)}
                className="flex items-center gap-2 h-10 px-5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {creatingSample ? 'Đang khởi tạo dữ liệu mẫu...' : 'Tạo 1 công ty dữ liệu mẫu'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setManagerInitialTab('COMPANIES');
                  setManagerStartCreate(true);
                  setManagerOpen(true);
                }}
                className="flex items-center gap-2 h-10 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                <Building2 className="w-4 h-4 text-slate-600" />
                Tự tạo hồ sơ công ty mới
              </button>

              <button
                type="button"
                onClick={() => setBackupOpen(true)}
                className="flex items-center gap-2 h-10 px-4 text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                <HardDrive className="w-4 h-4" />
                Khôi phục từ file .json
              </button>
            </div>
          </div>
        ) : stage === 'UPLOAD' ? (
          <UploadWizard
            company={activeCompany}
            bankAccounts={bankAccounts}
            selectedBankAccount={selectedBankAccount}
            partnerCount={partners.length}
            ruleCount={rules.length}
            keywordConfigs={keywordConfigs}
            statementFile={statementFile}
            invoiceFile={invoiceFile}
            onSelectBankAccount={(acc) => setSelectedBankAccount(acc)}
            onBankAccountCreated={async (acc) => {
              await loadCompanySubData(activeCompany.id, acc.id);
            }}
            onPartnersUpdated={async () => {
              const pts = await partnerRepo.listByCompany(activeCompany.id);
              setPartners(pts);
            }}
            onStatementFileLoaded={(data) => setStatementFile(data)}
            onInvoiceFileLoaded={(data) => setInvoiceFile(data)}
            onKeywordConfigsChange={handleKeywordConfigsChange}
            onProceedToMapping={() => setStage('MAP_COLUMNS')}
            onLoadSampleSession={() => handleCreateSampleCompanyAndRun(false)}
          />
        ) : stage === 'MAP_COLUMNS' && selectedBankAccount && statementFile ? (
          <ColumnMapper
            bankAccount={selectedBankAccount}
            statementFile={statementFile}
            invoiceFile={invoiceFile}
            onBack={() => setStage('UPLOAD')}
            onConfirmAndReconcile={handleConfirmMappingAndReconcile}
          />
        ) : stage === 'RECONCILE' && selectedBankAccount ? (
          <ReconciliationTable
            company={activeCompany}
            bankAccount={selectedBankAccount}
            rows={reconciledRows}
            partners={partners}
            ruleCount={rules.length}
            newSessionPartners={newSessionPartners}
            validation={validation}
            openingBalanceInput={openingBalanceInput}
            closingBalanceInput={closingBalanceInput}
            onOpeningBalanceChange={setOpeningBalanceInput}
            onClosingBalanceChange={setClosingBalanceInput}
            onUpdateRow={handleUpdateRow}
            onConfirmBatchMatch={handleConfirmBatchMatch}
            onAssignPartnerToRow={handleAssignPartnerToRow}
            onCreateNewPartnerForRow={handleCreateNewPartnerForRow}
            onApplyPartnerToSimilarRows={handleApplyPartnerToSimilarRows}
            onBulkLearnRules={handleBulkLearnRules}
            onOpenRulesModal={() => setRulesModalOpen(true)}
            onOpenExportModal={() => setExportModalOpen(true)}
            onBackToUpload={() => setStage('MAP_COLUMNS')}
          />
        ) : null}
      </main>

      {/* Modals */}
      <CompanyManagerModal
        isOpen={managerOpen}
        initialTab={managerInitialTab}
        startCreatingCompany={managerStartCreate}
        companies={companies}
        activeCompany={activeCompany}
        onClose={() => setManagerOpen(false)}
        onDataChanged={async (selectId) => {
          await refreshAllFromDb(selectId, selectId !== activeCompany?.id);
        }}
      />

      <BackupRestoreModal
        isOpen={backupOpen}
        activeCompany={activeCompany}
        onClose={() => setBackupOpen(false)}
        onRestored={async () => {
          await refreshAllFromDb();
        }}
      />

      <MappingRulesModal
        isOpen={rulesModalOpen}
        company={activeCompany}
        rules={rules}
        partners={partners}
        keywordConfigs={keywordConfigs}
        onKeywordConfigsChange={handleKeywordConfigsChange}
        onClose={() => setRulesModalOpen(false)}
        onRulesChanged={async () => {
          if (!activeCompany) return;
          const updated = await ruleRepo.listByCompany(activeCompany.id);
          setRules(updated);
        }}
      />

      {activeCompany && selectedBankAccount && (
        <MisaExportModal
          isOpen={exportModalOpen}
          company={activeCompany}
          bankAccount={selectedBankAccount}
          rows={reconciledRows}
          newSessionPartners={newSessionPartners}
          validation={validation}
          autoMatchRate={autoMatchRate}
          onClose={() => setExportModalOpen(false)}
          onAfterCounterUpdated={async () => {
            await loadCompanySubData(activeCompany.id, selectedBankAccount.id);
          }}
        />
      )}

      <AppearanceModal
        isOpen={appearanceOpen}
        settings={appearance}
        onChange={setAppearance}
        onClose={() => setAppearanceOpen(false)}
      />

      <UserGuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
