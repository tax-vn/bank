import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Building2,
  Cloud,
  Database,
  FolderOpen,
  HardDrive,
  Laptop,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
} from 'lucide-react';
import type {
  BankAccount,
  ColumnMappingConfig,
  Company,
  InvoiceRecord,
  InvoiceSessionStats,
  KeywordCategoryConfig,
  MappingRule,
  Partner,
  PartnerType,
  ReconciledRow,
  RuleMatchType,
} from './types';
import { useStorage } from './contexts/StorageContext';
import { getUnsavedBackupChanges } from './services/storage/local/db';
import { createSampleCompanyAndData } from './services/storage/sampleDataService';
import {
  detectInvoiceColumns,
  extractInvoicesDetailed,
  extractStatementRows,
  parsePartnerListFromRows,
  readExcelOrCsvFile,
  type InvoiceMappingConfig,
  type RawSheetData,
} from './utils/excelParsers';
import { detectBankStatementStructure, parseBankAmount } from './utils/bankStatementDetector';
import {
  computeValidationSummary,
  confirmBatchMatchOnRow,
  confirmVarianceMatchOnRow,
  DEFAULT_KEYWORD_CONFIGS,
  dismissAmbiguousInvoiceOnRow,
  dismissVarianceMatchOnRow,
  extractBulkRuleCandidates,
  loadTier1KeywordConfigs,
  reassignPartnerAndResyncInvoices,
  runReconciliationEngine,
  saveTier1KeywordConfigs,
  selectAmbiguousInvoiceOnRow,
  type PartnerResyncResult,
} from './utils/reconciliationEngine';
import { normalizeCompanyName } from './utils/normalizeVN';
import {
  deriveSafeKeywordPattern,
  validateKeywordRulePattern,
} from './utils/invoiceExtractor';
import { buildAutoPartnerKeywordRules } from './utils/partnerKeywordGenerator';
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
  GoogleDriveModal,
  type DriveModalMode,
  type DriveSpreadsheetTarget,
} from './components/GoogleDriveModal';
import { AllowedUsersModal } from './components/AllowedUsersModal';
import { FirebaseDataModal } from './components/FirebaseDataModal';
import { OnlineStatusDialogs } from './components/OnlineStatusDialogs';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { clearFirebaseStatsSessionCache } from './services/storage/cloud';
import {
  applyAppearanceToDocument,
  DEFAULT_APPEARANCE,
  loadAppearanceSettings,
  saveAppearanceSettings,
  type AppearanceSettings,
} from './services/appearanceService';
import defaultBrandIcon from './assets/images/brand_icon_accounting_1797246505817.jpg';

type WorkspaceStage = 'UPLOAD' | 'MAP_COLUMNS' | 'RECONCILE';

function getActiveCompanyStorageKey(mode: 'LOCAL' | 'CLOUD', userEmail?: string | null): string {
  if (mode === 'CLOUD') {
    const clean = (userEmail || '').trim().toLowerCase();
    return clean ? `snh_active_company_id_cloud_${clean}` : 'snh_active_company_id_cloud';
  }
  return 'snh_active_company_id';
}

export default function App() {
  const {
    storageMode,
    repos,
    user,
    allowedUser,
    isAdmin,
    workspaceName,
    isSigningIn,
    driveToken,
    signInOnline,
    signOutToLocal,
    connectGoogleDrive,
  } = useStorage();
  const isCloud = storageMode === 'CLOUD';

  const [loading, setLoading] = useState(true);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompany, setActiveCompany] = useState<Company | null>(null);

  // Active company isolated data (from IndexedDB in LOCAL mode or Firestore in CLOUD mode)
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [selectedBankAccount, setSelectedBankAccount] = useState<BankAccount | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [rules, setRules] = useState<MappingRule[]>([]);

  // Active reconciliation session (strictly cleared on company switch or storage mode switch!)
  const [stage, setStage] = useState<WorkspaceStage>('UPLOAD');
  const [statementFile, setStatementFile] = useState<RawSheetData | null>(null);
  const [buyInvoiceFile, setBuyInvoiceFile] = useState<RawSheetData | null>(null);
  const [sellInvoiceFile, setSellInvoiceFile] = useState<RawSheetData | null>(null);
  const [invoiceStats, setInvoiceStats] = useState<InvoiceSessionStats>({
    buyCount: 0,
    sellCount: 0,
    excludedCancelledCount: 0,
  });
  const [keywordConfigs, setKeywordConfigs] = useState<KeywordCategoryConfig[]>(
    DEFAULT_KEYWORD_CONFIGS
  );
  const [reconciledRows, setReconciledRows] = useState<ReconciledRow[]>([]);
  const [sessionInvoices, setSessionInvoices] = useState<InvoiceRecord[]>([]);
  const [newSessionPartners, setNewSessionPartners] = useState<Partner[]>([]);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('0');
  const [closingBalanceInput, setClosingBalanceInput] = useState('');

  // Modals
  const [managerOpen, setManagerOpen] = useState(false);
  const [managerInitialTab, setManagerInitialTab] = useState<ManagerTab>('COMPANIES');
  const [managerStartCreate, setManagerStartCreate] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [allowedUsersOpen, setAllowedUsersOpen] = useState(false);
  const [firebaseDataOpen, setFirebaseDataOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveModalMode, setDriveModalMode] = useState<DriveModalMode>('BROWSE');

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
    setBuyInvoiceFile(null);
    setSellInvoiceFile(null);
    setInvoiceStats({ buyCount: 0, sellCount: 0, excludedCancelledCount: 0 });
    setSessionInvoices([]);
    setReconciledRows([]);
    setNewSessionPartners([]);
    setOpeningBalanceInput('0');
    setClosingBalanceInput('');
  }, []);

  const loadCompanySubData = useCallback(
    async (companyId: string, preferredBankId?: string) => {
      const [bks, pts, rls] = await Promise.all([
        repos.bankAccountRepo.listByCompany(companyId),
        repos.partnerRepo.listByCompany(companyId),
        repos.ruleRepo.listByCompany(companyId),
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
    },
    [repos]
  );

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
      const storageKey = getActiveCompanyStorageKey(storageMode, allowedUser?.email || user?.email);
      try {
        setDbError(null);
        const list = await repos.companyRepo.list();
        setCompanies(list);

        let nextCompany: Company | null = null;
        if (selectCompanyId) {
          nextCompany = list.find((c) => c.id === selectCompanyId) ?? null;
        } else {
          const savedId = localStorage.getItem(storageKey);
          nextCompany =
            (savedId ? list.find((c) => c.id === savedId) : undefined) ?? list[0] ?? null;
        }

        const companyChanged = nextCompany?.id !== activeCompany?.id;
        setActiveCompany(nextCompany);

        if (nextCompany) {
          localStorage.setItem(storageKey, nextCompany.id);
          if (companyChanged && clearSessionIfCompanyChanged) {
            resetSessionState();
          }
          await loadCompanySubData(nextCompany.id);
        } else {
          localStorage.removeItem(storageKey);
          setBankAccounts([]);
          setSelectedBankAccount(null);
          setPartners([]);
          setRules([]);
          resetSessionState();
        }
      } catch (err) {
        console.error(`Storage load error (${storageMode}):`, err);
        setDbError(
          err instanceof Error
            ? err.message
            : storageMode === 'CLOUD'
            ? `Không thể nạp dữ liệu từ ${workspaceName} (Firebase Firestore).`
            : 'Không thể mở cơ sở dữ liệu IndexedDB trên trình duyệt này.'
        );
      } finally {
        setLoading(false);
      }
    },
    [
      activeCompany?.id,
      allowedUser?.email,
      loadCompanySubData,
      repos,
      resetSessionState,
      storageMode,
      user?.email,
      workspaceName,
    ]
  );

  // Strictly clear in-memory companies, session state, & caches whenever storageMode or signed-in user/role changes
  useEffect(() => {
    setLoading(true);
    resetSessionState();
    setCompanies([]);
    setActiveCompany(null);
    setBankAccounts([]);
    setSelectedBankAccount(null);
    setPartners([]);
    setRules([]);
    setAllowedUsersOpen(false);
    setFirebaseDataOpen(false);
    clearFirebaseStatsSessionCache();
    void refreshAllFromDb(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageMode, user?.email, allowedUser?.email, allowedUser?.role]);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<number>;
      setUnsavedChanges(
        typeof custom.detail === 'number' ? custom.detail : getUnsavedBackupChanges()
      );
    };
    window.addEventListener('snh-mutation-count', handler);
    return () => window.removeEventListener('snh-mutation-count', handler);
  }, []);

  const handleManualCloudRefresh = async () => {
    setSyncingCloud(true);
    try {
      await refreshAllFromDb(activeCompany?.id, false);
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleOpenDrivePicker = useCallback((target: DriveSpreadsheetTarget) => {
    setDriveModalMode(
      target === 'STATEMENT'
        ? 'PICK_STATEMENT'
        : target === 'INVOICE_BUY'
        ? 'PICK_INVOICE_BUY'
        : target === 'INVOICE_SELL'
        ? 'PICK_INVOICE_SELL'
        : 'PICK_PARTNER'
    );
    setDriveModalOpen(true);
  }, []);

  const handleSpreadsheetPickedFromDrive = useCallback(
    async (file: File, target: DriveSpreadsheetTarget) => {
      const hint =
        target === 'INVOICE_BUY'
          ? 'MUA_VAO'
          : target === 'INVOICE_SELL'
          ? 'BAN_RA'
          : undefined;
      const raw = await readExcelOrCsvFile(file, hint);
      if (target === 'STATEMENT') {
        setStatementFile(raw);
      } else if (target === 'INVOICE_BUY') {
        setBuyInvoiceFile(raw);
      } else if (target === 'INVOICE_SELL') {
        setSellInvoiceFile(raw);
      } else if (activeCompany) {
        const parsed = parsePartnerListFromRows(raw.rows);
        if (parsed.length === 0) {
          throw new Error('Tệp danh mục đối tượng từ Google Drive không có dữ liệu hợp lệ.');
        }
        await repos.partnerRepo.bulkUpsert(activeCompany.id, parsed);
        const [pts, existingRules] = await Promise.all([
          repos.partnerRepo.listByCompany(activeCompany.id),
          repos.ruleRepo.listByCompany(activeCompany.id),
        ]);
        const generated = buildAutoPartnerKeywordRules({
          allPartners: pts,
          targetPartnerCodes: parsed.map((p) => p.maDoiTuong),
          existingRules,
          company: activeCompany,
        });
        if (generated.newRules.length > 0) {
          await repos.ruleRepo.bulkUpsertRules(activeCompany.id, generated.newRules);
        }
        const latestRules =
          generated.newRules.length > 0
            ? await repos.ruleRepo.listByCompany(activeCompany.id)
            : existingRules;
        setPartners(pts);
        setRules(latestRules);
      }
    },
    [activeCompany, repos.partnerRepo, repos.ruleRepo]
  );

  // Strict Data Isolation when switching company
  const handleSwitchCompany = async (company: Company) => {
    if (company.id === activeCompany?.id) return;
    resetSessionState();
    setActiveCompany(company);
    localStorage.setItem(getActiveCompanyStorageKey(storageMode), company.id);
    await loadCompanySubData(company.id);
  };

  const handleCreateSampleCompanyAndRun = async (runDirectlyToTable = false) => {
    setCreatingSample(true);
    try {
      const bundle = await createSampleCompanyAndData(repos);
      const list = await repos.companyRepo.list();
      setCompanies(list);
      setActiveCompany(bundle.company);
      localStorage.setItem(getActiveCompanyStorageKey(storageMode), bundle.company.id);

      const [bks, pts, rls] = await Promise.all([
        repos.bankAccountRepo.listByCompany(bundle.company.id),
        repos.partnerRepo.listByCompany(bundle.company.id),
        repos.ruleRepo.listByCompany(bundle.company.id),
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
        sheetsByName: { SaoKe_VCB: bundle.rawStatementRows },
      };
      const rawBuyInv: RawSheetData = {
        fileName: 'Mau_BangKe_HD_MuaVao_Thang11.xlsx',
        sheetNames: ['HD_MuaVao'],
        selectedSheet: 'HD_MuaVao',
        rows: bundle.rawBuyInvoiceRows,
        sheetsByName: { HD_MuaVao: bundle.rawBuyInvoiceRows },
      };
      const rawSellInv: RawSheetData = {
        fileName: 'Mau_BangKe_HD_BanRa_Thang11.xlsx',
        sheetNames: ['HD_BanRa'],
        selectedSheet: 'HD_BanRa',
        rows: bundle.rawSellInvoiceRows,
        sheetsByName: { HD_BanRa: bundle.rawSellInvoiceRows },
      };
      setStatementFile(rawStmt);
      setBuyInvoiceFile(rawBuyInv);
      setSellInvoiceFile(rawSellInv);
      setNewSessionPartners([]);
      setOpeningBalanceInput(String(bundle.openingBalance));
      setClosingBalanceInput(String(bundle.expectedClosingBalance));

      if (runDirectlyToTable) {
        const detStmt = detectBankStatementStructure(rawStmt.rows);
        const detBuy = detectInvoiceColumns(rawBuyInv.rows, 'MUA_VAO');
        const detSell = detectInvoiceColumns(rawSellInv.rows, 'BAN_RA');

        const parsedStmt = extractStatementRows(
          rawStmt.rows,
          detStmt.headerRowIndex,
          detStmt.columnMap
        );
        const buyRes = extractInvoicesDetailed(rawBuyInv.rows, detBuy, 'MUA_VAO');
        const sellRes = extractInvoicesDetailed(rawSellInv.rows, detSell, 'BAN_RA');
        const mergedInvoices = [...buyRes.invoices, ...sellRes.invoices];

        setInvoiceStats({
          buyCount: buyRes.invoices.length,
          sellCount: sellRes.invoices.length,
          excludedCancelledCount:
            buyRes.excludedCancelledCount + sellRes.excludedCancelledCount,
        });

        const reconciled = runReconciliationEngine({
          statementRows: parsedStmt,
          invoices: mergedInvoices,
          partners: pts,
          rules: rls,
          regime: bundle.company.cheDoKeToan,
          keywordConfigs: loadTier1KeywordConfigs(bundle.company.id),
          companyShortName: bundle.company.tenVietTat,
          companyFullName: bundle.company.tenCongTy,
          companyMst: bundle.company.mst,
          companyBankAccounts: bks,
          currentBankAccountNumber: bundle.bankAccount.soTaiKhoan,
        });
        setSessionInvoices(mergedInvoices);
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
    buyInvoiceConfig: InvoiceMappingConfig | null;
    sellInvoiceConfig: InvoiceMappingConfig | null;
    saveMappingToAccount: boolean;
  }) => {
    if (!activeCompany || !selectedBankAccount || !statementFile) return;

    if (params.saveMappingToAccount) {
      await repos.bankAccountRepo.updateColumnMapping(
        selectedBankAccount.id,
        params.statementConfig,
        activeCompany.id
      );
      const updated = await repos.bankAccountRepo.getById(
        selectedBankAccount.id,
        activeCompany.id
      );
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

    const buyRes =
      buyInvoiceFile && params.buyInvoiceConfig
        ? extractInvoicesDetailed(buyInvoiceFile.rows, params.buyInvoiceConfig, 'MUA_VAO')
        : { invoices: [], excludedCancelledCount: 0, excludedSummaryRowsCount: 0 };

    const sellRes =
      sellInvoiceFile && params.sellInvoiceConfig
        ? extractInvoicesDetailed(sellInvoiceFile.rows, params.sellInvoiceConfig, 'BAN_RA')
        : { invoices: [], excludedCancelledCount: 0, excludedSummaryRowsCount: 0 };

    const mergedInvoices = [...buyRes.invoices, ...sellRes.invoices];
    setInvoiceStats({
      buyCount: buyRes.invoices.length,
      sellCount: sellRes.invoices.length,
      excludedCancelledCount:
        buyRes.excludedCancelledCount + sellRes.excludedCancelledCount,
    });

    const reconciled = runReconciliationEngine({
      statementRows: parsedStmt,
      invoices: mergedInvoices,
      partners,
      rules,
      regime: activeCompany.cheDoKeToan,
      keywordConfigs,
      companyShortName: activeCompany.tenVietTat,
      companyFullName: activeCompany.tenCongTy,
      companyMst: activeCompany.mst,
      companyBankAccounts: bankAccounts,
      currentBankAccountNumber: selectedBankAccount.soTaiKhoan,
    });

    setSessionInvoices(mergedInvoices);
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

  const handleSelectAmbiguousInvoice = (rowId: string, invoice: InvoiceRecord) => {
    setReconciledRows((prev) => selectAmbiguousInvoiceOnRow(prev, rowId, invoice, partners));
  };

  const handleDismissAmbiguousInvoice = (rowId: string) => {
    setReconciledRows((prev) => dismissAmbiguousInvoiceOnRow(prev, rowId));
  };

  const handleConfirmVarianceMatch = (rowId: string) => {
    setReconciledRows((prev) => confirmVarianceMatchOnRow(prev, rowId, partners));
  };

  const handleDismissVarianceMatch = (rowId: string) => {
    setReconciledRows((prev) => dismissVarianceMatchOnRow(prev, rowId));
  };

  const handleAssignPartnerToRow = async (params: {
    rowId: string;
    partner: Partner;
    saveAsRule: boolean;
    ruleMatchType: RuleMatchType;
    rulePattern: string;
  }): Promise<PartnerResyncResult | void> => {
    if (!activeCompany) return;
    const targetRow = reconciledRows.find((r) => r.id === params.rowId);

    const resync = reassignPartnerAndResyncInvoices(
      reconciledRows,
      params.rowId,
      params.partner,
      sessionInvoices,
      'MANUAL'
    );
    setReconciledRows((prev) =>
      reassignPartnerAndResyncInvoices(
        prev,
        params.rowId,
        params.partner,
        sessionInvoices,
        'MANUAL'
      ).nextRows
    );

    if (params.saveAsRule && params.rulePattern.trim()) {
      const cleanPattern = params.rulePattern.trim();
      const canSave =
        params.ruleMatchType === 'COUNTERPARTY_STK' ||
        validateKeywordRulePattern(cleanPattern, activeCompany.tenVietTat, activeCompany.tenCongTy)
          .valid;
      if (canSave) {
        await repos.ruleRepo.upsertRule({
          companyId: activeCompany.id,
          pattern: cleanPattern,
          matchType: params.ruleMatchType,
          maDoiTuong: params.partner.maDoiTuong,
          tkNoGoiY: targetRow?.tkNo,
          tkCoGoiY: targetRow?.tkCo,
        });
        const updatedRules = await repos.ruleRepo.listByCompany(activeCompany.id);
        setRules(updatedRules);
      }
    }

    return resync;
  };

  const handleCreateNewPartnerForRow = async (params: {
    rowId?: string;
    maDoiTuong: string;
    mst: string;
    tenDoiTuong: string;
    loai: PartnerType;
    diaChi: string;
    dienThoai: string;
    saveAsRule: boolean;
  }): Promise<Partner | null> => {
    if (!activeCompany) return null;
    const created = await repos.partnerRepo.upsertPartner({
      companyId: activeCompany.id,
      maDoiTuong: params.maDoiTuong,
      mst: params.mst,
      tenDoiTuong: params.tenDoiTuong,
      loai: params.loai,
      diaChi: params.diaChi,
      dienThoai: params.dienThoai,
    });

    const updatedPartners = await repos.partnerRepo.listByCompany(activeCompany.id);
    setPartners(updatedPartners);
    setNewSessionPartners((prev) => {
      const exists = prev.some(
        (p) => p.maDoiTuong.toUpperCase() === created.maDoiTuong.toUpperCase()
      );
      return exists
        ? prev.map((p) =>
            p.maDoiTuong.toUpperCase() === created.maDoiTuong.toUpperCase() ? created : p
          )
        : [...prev, created];
    });

    const targetRow = params.rowId
      ? reconciledRows.find((r) => r.id === params.rowId)
      : undefined;

    if (params.rowId || created.mst) {
      setReconciledRows((prev) => {
        let next = prev;
        if (params.rowId) {
          next = reassignPartnerAndResyncInvoices(
            next,
            params.rowId,
            created,
            sessionInvoices,
            'MANUAL'
          ).nextRows;
        }
        if (created.mst) {
          next = next.map((r) => {
            if (r.id === params.rowId) return r;
            const sameUnmappedMst =
              !r.maDoiTuong &&
              (r.mstDoiTuong === created.mst || r.matchedInvoices[0]?.mst === created.mst);
            if (!sameUnmappedMst) return r;
            return {
              ...r,
              maDoiTuong: created.maDoiTuong,
              tenDoiTuong: created.tenDoiTuong,
              mstDoiTuong: created.mst || r.mstDoiTuong,
              diaChiDoiTuong: created.diaChi,
              partnerSource: 'MST_INVOICE',
              needsPartnerReview: false,
            };
          });
        }
        return next;
      });
    }

    if (params.saveAsRule) {
      if (targetRow) {
        const stk = targetRow.counterpartyAccount.trim();
        const core = deriveSafeKeywordPattern({
          counterpartyHint: targetRow.counterpartyHint,
          partnerName: created.tenDoiTuong,
          counterpartyName: targetRow.counterpartyName,
          companyShortName: activeCompany.tenVietTat,
          companyFullName: activeCompany.tenCongTy,
        });
        if (stk.length >= 6) {
          await repos.ruleRepo.upsertRule({
            companyId: activeCompany.id,
            pattern: stk,
            matchType: 'COUNTERPARTY_STK',
            maDoiTuong: created.maDoiTuong,
            tkNoGoiY: targetRow.tkNo,
            tkCoGoiY: targetRow.tkCo,
          });
        } else if (core.length >= 2) {
          await repos.ruleRepo.upsertRule({
            companyId: activeCompany.id,
            pattern: core,
            matchType: 'KEYWORD',
            maDoiTuong: created.maDoiTuong,
            tkNoGoiY: targetRow.tkNo,
            tkCoGoiY: targetRow.tkCo,
          });
        }
      }

      // Bổ sung tự động từ khóa chuẩn hóa từ tên đối tượng mới (không ghi đè quy tắc vừa lưu)
      const currentRules = await repos.ruleRepo.listByCompany(activeCompany.id);
      const autoGenerated = buildAutoPartnerKeywordRules({
        allPartners: updatedPartners,
        targetPartnerCodes: [created.maDoiTuong],
        existingRules: currentRules,
        company: activeCompany,
      });
      if (autoGenerated.newRules.length > 0) {
        await repos.ruleRepo.bulkUpsertRules(activeCompany.id, autoGenerated.newRules);
      }

      const updatedRules = await repos.ruleRepo.listByCompany(activeCompany.id);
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

    setReconciledRows((prev) => {
      let next = prev;
      for (const rid of params.rowIds) {
        next = reassignPartnerAndResyncInvoices(
          next,
          rid,
          params.partner,
          sessionInvoices,
          'RULE_COMPANY'
        ).nextRows;
      }
      return next;
    });

    if (
      params.hint.trim() &&
      validateKeywordRulePattern(
        params.hint.trim(),
        activeCompany.tenVietTat,
        activeCompany.tenCongTy
      ).valid
    ) {
      await repos.ruleRepo.upsertRule({
        companyId: activeCompany.id,
        pattern: params.hint.trim(),
        matchType: 'KEYWORD',
        maDoiTuong: params.partner.maDoiTuong,
        tkNoGoiY: params.tkNoGoiY,
        tkCoGoiY: params.tkCoGoiY,
      });
      const updatedRules = await repos.ruleRepo.listByCompany(activeCompany.id);
      setRules(updatedRules);
    }
  };

  const handleBulkAssignPartnerToRows = async (params: {
    rowIds: string[];
    partner: Partner;
    saveAsRule: boolean;
    rulePattern: string;
  }): Promise<{ updatedCount: number; savedRule: boolean; ruleRejectedReason?: string }> => {
    if (!activeCompany || params.rowIds.length === 0) {
      return { updatedCount: 0, savedRule: false };
    }
    const idSet = new Set(params.rowIds);

    setReconciledRows((prev) => {
      let next = prev;
      for (const rid of params.rowIds) {
        next = reassignPartnerAndResyncInvoices(
          next,
          rid,
          params.partner,
          sessionInvoices,
          'MANUAL'
        ).nextRows;
      }
      return next;
    });

    let savedRule = false;
    let ruleRejectedReason: string | undefined;
    const cleanPattern = params.rulePattern.trim();
    if (params.saveAsRule && cleanPattern) {
      const check = validateKeywordRulePattern(
        cleanPattern,
        activeCompany.tenVietTat,
        activeCompany.tenCongTy
      );
      if (check.valid) {
        const sampleRow = reconciledRows.find((r) => idSet.has(r.id));
        await repos.ruleRepo.upsertRule({
          companyId: activeCompany.id,
          pattern: cleanPattern,
          matchType: 'KEYWORD',
          maDoiTuong: params.partner.maDoiTuong,
          tkNoGoiY: sampleRow?.tkNo,
          tkCoGoiY: sampleRow?.tkCo,
        });
        const updatedRules = await repos.ruleRepo.listByCompany(activeCompany.id);
        setRules(updatedRules);
        savedRule = true;
      } else {
        ruleRejectedReason = check.reason;
      }
    }

    return { updatedCount: params.rowIds.length, savedRule, ruleRejectedReason };
  };

  const handleBulkLearnRules = async (): Promise<number> => {
    if (!activeCompany) return 0;
    const candidates = extractBulkRuleCandidates(
      reconciledRows,
      activeCompany.tenVietTat,
      activeCompany.tenCongTy
    );
    if (candidates.length === 0) return 0;
    const savedCount = await repos.ruleRepo.bulkUpsertRules(activeCompany.id, candidates);
    const updatedRules = await repos.ruleRepo.listByCompany(activeCompany.id);
    setRules(updatedRules);
    return savedCount;
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas text-slate-900">
      {/* Top Navigation Header — Strictly single horizontal row */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 lg:px-4 h-14 flex flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 shrink">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            {appearance.logoStyle === 'LOGO_ONLY' && appearance.customLogoDataUrl ? (
              <img
                src={appearance.customLogoDataUrl}
                alt={appearance.brandName || DEFAULT_APPEARANCE.brandName}
                className="h-7 max-w-[130px] object-contain"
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
                  className="w-7 h-7 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <span className="hidden sm:inline text-sm font-bold tracking-tight text-slate-900">
                  {appearance.brandName || DEFAULT_APPEARANCE.brandName}
                </span>
              </>
            )}
          </div>

          <span className="hidden xl:inline text-slate-300 shrink-0">/</span>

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

          {/* Active Storage Mode Indicator */}
          {isCloud ? (
            <button
              type="button"
              onClick={() => setFirebaseDataOpen(true)}
              className="flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 hover:border-emerald-300 rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title="Bấm để xem thống kê dung lượng & quản lý dữ liệu Firebase"
            >
              <Cloud className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="hidden sm:inline max-w-[155px] truncate">
                Online: {workspaceName}
              </span>
              <span className="sm:hidden">Online</span>
              <BarChart3 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </button>
          ) : (
            <div
              className="hidden lg:flex items-center gap-1.5 h-8 px-2 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap shrink-0"
              title="Dữ liệu đang lưu trực tiếp trên trình duyệt máy này (IndexedDB)"
            >
              <Laptop className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span>Lưu tại máy</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 flex-nowrap shrink-0">
          <button
            type="button"
            onClick={() => {
              setManagerInitialTab('COMPANIES');
              setManagerStartCreate(true);
              setManagerOpen(true);
            }}
            className="hidden min-[1760px]:flex items-center gap-1 h-8 px-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm CT
          </button>

          <button
            type="button"
            onClick={() => {
              setManagerInitialTab('COMPANIES');
              setManagerStartCreate(false);
              setManagerOpen(true);
            }}
            className="flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Quản trị công ty, tài khoản ngân hàng & đối tượng"
          >
            <Settings className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden sm:inline">Quản trị CT</span>
          </button>

          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            className="flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Xuất / Khôi phục file .json (cầu nối chuyển dữ liệu giữa Lưu tại máy và Kho Online)"
          >
            <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden xl:inline">Sao lưu</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDriveModalMode('BROWSE');
              setDriveModalOpen(true);
            }}
            className="hidden sm:flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Mở Google Drive để chọn file sao kê/hóa đơn hoặc sao lưu .json"
          >
            <FolderOpen className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span className="hidden xl:inline">Drive</span>
          </button>

          {/* Dual-Mode Auth & Workspace Controls */}
          {isCloud ? (
            <>
              <button
                type="button"
                disabled={syncingCloud}
                onClick={() => void handleManualCloudRefresh()}
                className="flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-blue-800 border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title="Đồng bộ dữ liệu mới nhất từ Firebase Firestore"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${syncingCloud ? 'animate-spin' : ''}`}
                />
                <span className="hidden lg:inline">Đồng bộ</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setAllowedUsersOpen(true)}
                  className="flex items-center gap-1.5 h-8 px-2 text-xs font-semibold text-indigo-800 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  title="Quản lý danh sách Gmail được cấp quyền truy cập Kho Online"
                >
                  <Shield className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <span className="hidden lg:inline">QL Gmail</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void signOutToLocal()}
                className="flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title={`Đang đăng nhập: ${user?.email || ''}. Bấm để đăng xuất và quay về Lưu tại máy`}
              >
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Gmail'}
                    className="w-4 h-4 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <LogOut className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                )}
                <span className="hidden min-[1680px]:inline max-w-[115px] truncate text-[11px] text-slate-600">
                  {user?.email}
                </span>
                <span className="hidden min-[1680px]:inline text-slate-300">·</span>
                <span className="font-semibold text-slate-800">Về lưu tại máy</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void signInOnline()}
              disabled={isSigningIn}
              className="flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              title="Đăng nhập bằng Gmail đã được cấp quyền để dùng Kho Online chung (Project Bank)"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>{isSigningIn ? 'Đang đăng nhập...' : 'Đăng nhập Online'}</span>
            </button>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setAppearanceOpen(true)}
            className="flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Tùy chỉnh màu nền, phông chữ, cỡ chữ và logo thương hiệu riêng"
          >
            <Palette className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden min-[1840px]:inline">Giao diện</span>
          </button>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Xem & tải tài liệu hướng dẫn sử dụng"
          >
            <BookOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden min-[1840px]:inline">Hướng dẫn</span>
          </button>
        </div>
      </header>

      {/* Periodic Backup Reminder Banner (LOCAL mode only, when >= 5 local changes since last backup) */}
      {!isCloud && unsavedChanges >= 5 && (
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
            <span>
              Lỗi cơ sở dữ liệu ({isCloud ? workspaceName : 'IndexedDB cục bộ'}): {dbError}
            </span>
            <button
              type="button"
              onClick={() => void refreshAllFromDb()}
              className="h-8 px-3 font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
            >
              Thử tải lại
            </button>
          </div>
        )}
        {loading ? (
          <div className="max-w-5xl mx-auto py-16 text-center text-sm text-slate-500">
            {isCloud
              ? `Đang nạp dữ liệu từ ${workspaceName} (Firebase Firestore)...`
              : 'Đang nạp dữ liệu cục bộ từ IndexedDB...'}
          </div>
        ) : !activeCompany ? (
          /* Empty state when no company exists yet */
          <div className="max-w-3xl mx-auto my-8 bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
                {isCloud ? <Cloud className="w-4 h-4" /> : <Database className="w-4 h-4" />}
                <span>
                  {isCloud
                    ? `Online dùng chung (${workspaceName}) · Dữ liệu đồng bộ thời gian thực qua Firebase Firestore`
                    : 'Lưu trữ cục bộ IndexedDB · Dùng ngay không cần đăng nhập · Hỗ trợ đăng nhập Online dùng chung'}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Đối chiếu Sao kê Ngân hàng &amp; Xuất Import MISA AMIS / SME / Smart Pro
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Quản lý riêng biệt từng doanh nghiệp dịch vụ kế toán, tự động nhận diện cấu trúc sao kê ngân hàng Việt Nam (VCB, ACB, BIDV, Sacombank, Techcombank, MB, VietinBank, VPBank), đối chiếu hóa đơn 3 tầng và xuất file Excel chuẩn Import cho MISA AMIS, MISA SME và Smart Pro.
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
                <div className="font-semibold text-slate-900 mb-1">03. 2 Luồng linh hoạt</div>
                <div>Dùng ngay tại máy (IndexedDB) hoặc đăng nhập Gmail để làm việc chung Online.</div>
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
            buyInvoiceFile={buyInvoiceFile}
            sellInvoiceFile={sellInvoiceFile}
            onSelectBankAccount={(acc) => setSelectedBankAccount(acc)}
            onBankAccountCreated={async (acc) => {
              await loadCompanySubData(activeCompany.id, acc.id);
            }}
            onPartnersUpdated={async () => {
              const [pts, rls] = await Promise.all([
                repos.partnerRepo.listByCompany(activeCompany.id),
                repos.ruleRepo.listByCompany(activeCompany.id),
              ]);
              setPartners(pts);
              setRules(rls);
            }}
            onStatementFileLoaded={(data) => setStatementFile(data)}
            onBuyInvoiceFileLoaded={(data) => setBuyInvoiceFile(data)}
            onSellInvoiceFileLoaded={(data) => setSellInvoiceFile(data)}
            onKeywordConfigsChange={handleKeywordConfigsChange}
            onProceedToMapping={() => setStage('MAP_COLUMNS')}
            onLoadSampleSession={() => handleCreateSampleCompanyAndRun(false)}
            onOpenDrivePicker={handleOpenDrivePicker}
          />
        ) : stage === 'MAP_COLUMNS' && selectedBankAccount && statementFile ? (
          <ColumnMapper
            bankAccount={selectedBankAccount}
            statementFile={statementFile}
            buyInvoiceFile={buyInvoiceFile}
            sellInvoiceFile={sellInvoiceFile}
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
            invoiceStats={invoiceStats}
            newSessionPartners={newSessionPartners}
            validation={validation}
            openingBalanceInput={openingBalanceInput}
            closingBalanceInput={closingBalanceInput}
            onOpeningBalanceChange={setOpeningBalanceInput}
            onClosingBalanceChange={setClosingBalanceInput}
            onUpdateRow={handleUpdateRow}
            onConfirmBatchMatch={handleConfirmBatchMatch}
            onSelectAmbiguousInvoice={handleSelectAmbiguousInvoice}
            onDismissAmbiguousInvoice={handleDismissAmbiguousInvoice}
            onConfirmVarianceMatch={handleConfirmVarianceMatch}
            onDismissVarianceMatch={handleDismissVarianceMatch}
            onAssignPartnerToRow={handleAssignPartnerToRow}
            onCreateNewPartnerForRow={handleCreateNewPartnerForRow}
            onApplyPartnerToSimilarRows={handleApplyPartnerToSimilarRows}
            onBulkAssignPartnerToRows={handleBulkAssignPartnerToRows}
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
        companies={companies}
        activeCompany={activeCompany}
        onClose={() => setBackupOpen(false)}
        onRestored={async () => {
          await refreshAllFromDb();
        }}
        onOpenGoogleDrive={() => {
          setDriveModalMode('BROWSE');
          setDriveModalOpen(true);
        }}
      />

      <AllowedUsersModal
        isOpen={allowedUsersOpen}
        onClose={() => setAllowedUsersOpen(false)}
        onPermissionsSaved={async () => {
          await refreshAllFromDb(activeCompany?.id, false);
        }}
      />

      <FirebaseDataModal
        isOpen={firebaseDataOpen}
        activeCompany={activeCompany}
        onClose={() => setFirebaseDataOpen(false)}
        onCloudDataMutated={async (companyId) => {
          if (activeCompany?.id === companyId) {
            await loadCompanySubData(companyId);
          }
        }}
      />

      <GoogleDriveModal
        isOpen={driveModalOpen}
        mode={driveModalMode}
        activeCompany={activeCompany}
        hasDriveToken={Boolean(driveToken)}
        onRequireReAuth={connectGoogleDrive}
        onClose={() => setDriveModalOpen(false)}
        onSpreadsheetPicked={handleSpreadsheetPickedFromDrive}
        onRestoredFromDrive={async () => {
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
          const updated = await repos.ruleRepo.listByCompany(activeCompany.id);
          setRules(updated);
        }}
      />

      {activeCompany && selectedBankAccount && (
        <MisaExportModal
          isOpen={exportModalOpen}
          company={activeCompany}
          bankAccount={selectedBankAccount}
          companyBankAccounts={bankAccounts}
          rows={reconciledRows}
          newSessionPartners={newSessionPartners}
          validation={validation}
          autoMatchRate={autoMatchRate}
          hasDriveToken={Boolean(driveToken)}
          onRequireDriveReAuth={connectGoogleDrive}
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

      {/* Unauthorized Gmail & Firebase .env Config Guide Dialogs */}
      <OnlineStatusDialogs />

      {/* PWA Offline Indicator & Update Toast */}
      <OfflineIndicator />
    </div>
  );
}
