import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  BookMarked,
  Building2,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Eraser,
  Eye,
  Filter,
  History,
  Landmark,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AccountingRegime, Company, Partner, PartnerType } from '../types';
import { removeDiacritics } from '../utils/normalizeVN';
import { useStorage } from '../contexts/StorageContext';
import {
  cleanupCompanyCloudLogs,
  cloudBackupService,
  cloudRuleRepo,
  deleteCloudLogsBatch,
  deleteCloudPartnersBatch,
  deleteCloudRulesBatch,
  estimateCollectionBytes,
  estimateDocumentBytes,
  fetchCompanyCloudDetails,
  fetchFirebaseUsageOverview,
  formatByteSize,
  getCachedCompanyDetails,
  getCachedFirebaseOverview,
  recalculateOverviewTotals,
  setCachedCompanyDetails,
  setCachedFirebaseOverview,
  type CompanyCloudDetails,
  type CompanyCloudStats,
  type FirebaseUsageOverview,
} from '../services/storage/cloud';
import type { MappingRuleInput } from '../services/storage/interfaces';
import { getQuotaUpgradeUrl, isQuotaExceededError } from '../services/firebase/errorHandler';
import { RulesExcelActions, type RulesImportMode } from './RulesExcelActions';

interface FirebaseDataModalProps {
  isOpen: boolean;
  activeCompany: Company | null;
  onClose: () => void;
  /** Called after deleting partners/rules/logs so parent App refreshes active company state if affected */
  onCloudDataMutated?: (companyId: string) => Promise<void> | void;
}

type MainTab = 'OVERVIEW' | 'EXPLORER';
type ExplorerSubTab = 'PARTNERS' | 'RULES' | 'BANK_ACCOUNTS' | 'LOGS';
type OverviewDataFilter = 'ALL' | 'HAS_DATA' | 'EMPTY' | 'HAS_LOGS' | 'SHARED';
type OverviewSortKey =
  | 'BYTES_DESC'
  | 'BYTES_ASC'
  | 'NAME_ASC'
  | 'PARTNERS_DESC'
  | 'RULES_DESC'
  | 'LOGS_DESC'
  | 'BANKS_DESC';

interface LogCleanupDialogState {
  company: Company;
  currentLogCount: number;
  keepLatest: number;
}

interface BatchDeleteConfirmState {
  entityType: 'PARTNERS' | 'RULES' | 'LOGS';
  companyId: string;
  ids: string[];
  label: string;
}

function formatDateTimeVn(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnlyVn(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatVnd(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return Math.round(amount).toLocaleString('vi-VN');
}

function getPartnerTypeLabel(loai: PartnerType): string {
  if (loai === 'KH') return 'Khách hàng';
  if (loai === 'NCC') return 'Nhà cung cấp';
  return 'KH & NCC';
}

function getPartnerTypeBadgeClass(loai: PartnerType): string {
  if (loai === 'KH') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (loai === 'NCC') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

function getProgressBarColor(percent: number): {
  bar: string;
  text: string;
  bg: string;
  border: string;
  statusLabel: string;
} {
  if (percent > 85) {
    return {
      bar: 'bg-red-600',
      text: 'text-red-700',
      bg: 'bg-red-50',
      border: 'border-red-200',
      statusLabel: 'Cảnh báo sắp đầy (> 85%)',
    };
  }
  if (percent >= 70) {
    return {
      bar: 'bg-amber-500',
      text: 'text-amber-700',
      bg: 'bg-amber-50',
      border: 'border-amber-200',
      statusLabel: 'Cần theo dõi (70% – 85%)',
    };
  }
  return {
    bar: 'bg-emerald-600',
    text: 'text-emerald-700',
    bg: 'bg-emerald-50',
    border: 'border-emerald-200',
    statusLabel: 'An toàn (< 70%)',
  };
}

export function FirebaseDataModal({
  isOpen,
  activeCompany,
  onClose,
  onCloudDataMutated,
}: FirebaseDataModalProps) {
  const { storageMode, isAdmin, workspaceName, projectId, user } = useStorage();
  const isCloud = storageMode === 'CLOUD';

  const [mainTab, setMainTab] = useState<MainTab>('OVERVIEW');
  const [overview, setOverview] = useState<FirebaseUsageOverview | null>(() =>
    getCachedFirebaseOverview()
  );
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Tab 1 Overview table filters & sort
  const [overviewSearch, setOverviewSearch] = useState('');
  const [overviewCreatorFilter, setOverviewCreatorFilter] = useState<string>('ALL');
  const [overviewRegimeFilter, setOverviewRegimeFilter] = useState<'ALL' | AccountingRegime>('ALL');
  const [overviewDataFilter, setOverviewDataFilter] = useState<OverviewDataFilter>('ALL');
  const [overviewSort, setOverviewSort] = useState<OverviewSortKey>('BYTES_DESC');

  // Tab 2 Explorer state
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [explorerSubTab, setExplorerSubTab] = useState<ExplorerSubTab>('PARTNERS');
  const [companyDetails, setCompanyDetails] = useState<CompanyCloudDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Filters & Selections inside Tab 2
  const [partnerSearch, setPartnerSearch] = useState('');
  const [partnerTypeFilter, setPartnerTypeFilter] = useState<'ALL' | PartnerType>('ALL');
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<Set<string>>(new Set());

  const [ruleSearch, setRuleSearch] = useState('');
  const [selectedRuleIds, setSelectedRuleIds] = useState<Set<string>>(new Set());

  const [logSearch, setLogSearch] = useState('');
  const [selectedLogIds, setSelectedLogIds] = useState<Set<string>>(new Set());

  // Action states & feedback
  const [exportingCompanyId, setExportingCompanyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [logCleanupDialog, setLogCleanupDialog] = useState<LogCleanupDialogState | null>(null);
  const [batchDeleteConfirm, setBatchDeleteConfirm] = useState<BatchDeleteConfirmState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quotaUrl, setQuotaUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleActionError = useCallback((err: unknown, fallbackMessage: string) => {
    if (isQuotaExceededError(err)) {
      setError(
        'Đã vượt hạn mức miễn phí Firestore trong ngày (đặt lại vào nửa đêm giờ Thái Bình Dương). Vui lòng thử lại ngày mai hoặc kiểm tra hạn mức gói Firebase.'
      );
      setQuotaUrl(getQuotaUpgradeUrl());
      return;
    }
    setQuotaUrl(null);
    setError(err instanceof Error ? err.message : fallbackMessage);
  }, []);

  const loadOverview = useCallback(
    async (forceRefresh: boolean) => {
      if (!forceRefresh) {
        const cached = getCachedFirebaseOverview();
        if (cached) {
          setOverview(cached);
          return cached;
        }
      }
      setLoadingOverview(true);
      setError(null);
      setQuotaUrl(null);
      try {
        const fresh = await fetchFirebaseUsageOverview(isAdmin);
        setOverview(fresh);
        return fresh;
      } catch (err) {
        handleActionError(err, 'Không thể tải số liệu thống kê từ Firebase Firestore.');
        return null;
      } finally {
        setLoadingOverview(false);
      }
    },
    [handleActionError, isAdmin]
  );

  const loadDetailsForCompany = useCallback(
    async (companyId: string, forceRefresh: boolean, companyObj?: Company) => {
      if (!companyId) {
        setCompanyDetails(null);
        return;
      }
      if (!forceRefresh) {
        const cached = getCachedCompanyDetails(companyId);
        if (cached) {
          setCompanyDetails(cached);
          return;
        }
      }
      setLoadingDetails(true);
      setError(null);
      setQuotaUrl(null);
      try {
        const details = await fetchCompanyCloudDetails(companyId, companyObj);
        setCompanyDetails(details);
        // Sync refined exact-measured bytes back to overview state if present
        const updatedOverview = getCachedFirebaseOverview();
        if (updatedOverview) {
          setOverview(updatedOverview);
        }
      } catch (err) {
        handleActionError(err, 'Không thể tải chi tiết dữ liệu của công ty trên Firebase.');
      } finally {
        setLoadingDetails(false);
      }
    },
    [handleActionError]
  );

  // Only query Firestore when user explicitly opens the modal (never on initial page load)
  useEffect(() => {
    if (!isOpen || !isCloud) return;
    setError(null);
    setNotice(null);
    setBatchDeleteConfirm(null);
    setLogCleanupDialog(null);
    void loadOverview(false).then((data) => {
      if (!data) return;
      setSelectedCompanyId((prev) => {
        if (prev && data.companies.some((c) => c.company.id === prev)) return prev;
        if (activeCompany && data.companies.some((c) => c.company.id === activeCompany.id)) {
          return activeCompany.id;
        }
        return data.companies[0]?.company.id ?? '';
      });
    });
  }, [isOpen, isCloud, activeCompany, loadOverview]);

  // Load selected company details ONLY when user is viewing Tab 2
  useEffect(() => {
    if (!isOpen || !isCloud || mainTab !== 'EXPLORER' || !selectedCompanyId) return;
    setSelectedPartnerIds(new Set());
    setSelectedRuleIds(new Set());
    setSelectedLogIds(new Set());
    const matchedComp = overview?.companies.find((c) => c.company.id === selectedCompanyId)?.company;
    void loadDetailsForCompany(selectedCompanyId, false, matchedComp);
  }, [isOpen, isCloud, mainTab, selectedCompanyId, overview, loadDetailsForCompany]);

  const selectedCompanyObj = useMemo(() => {
    if (!overview || !selectedCompanyId) return null;
    return overview.companies.find((c) => c.company.id === selectedCompanyId)?.company ?? null;
  }, [overview, selectedCompanyId]);

  // Unique creators list for Admin filter dropdown in Tab 1
  const overviewCreatorOptions = useMemo(() => {
    if (!overview) return { emails: [] as string[], hasUnassigned: false };
    const emailSet = new Set<string>();
    let hasUnassigned = false;
    for (const item of overview.companies) {
      const creator = (item.company.createdBy || '').trim().toLowerCase();
      if (creator) {
        emailSet.add(creator);
      } else {
        hasUnassigned = true;
      }
    }
    return {
      emails: Array.from(emailSet).sort((a, b) => a.localeCompare(b)),
      hasUnassigned,
    };
  }, [overview]);

  const hasActiveOverviewFilters =
    overviewSearch.trim().length > 0 ||
    overviewCreatorFilter !== 'ALL' ||
    overviewRegimeFilter !== 'ALL' ||
    overviewDataFilter !== 'ALL' ||
    overviewSort !== 'BYTES_DESC';

  const resetOverviewFilters = () => {
    setOverviewSearch('');
    setOverviewCreatorFilter('ALL');
    setOverviewRegimeFilter('ALL');
    setOverviewDataFilter('ALL');
    setOverviewSort('BYTES_DESC');
  };

  // Filtered & sorted companies list for Tab 1 breakdown table
  const filteredOverviewCompanies = useMemo(() => {
    if (!overview) return [] as CompanyCloudStats[];
    const q = removeDiacritics(overviewSearch).trim().toLowerCase();

    const matched = overview.companies.filter((row) => {
      if (overviewRegimeFilter !== 'ALL' && row.company.cheDoKeToan !== overviewRegimeFilter) {
        return false;
      }
      if (isAdmin && overviewCreatorFilter !== 'ALL') {
        const creator = (row.company.createdBy || '').trim().toLowerCase();
        if (overviewCreatorFilter === '__UNASSIGNED__') {
          if (creator) return false;
        } else if (creator !== overviewCreatorFilter) {
          return false;
        }
      }
      if (overviewDataFilter === 'HAS_DATA') {
        if (
          row.partnersCount === 0 &&
          row.mappingRulesCount === 0 &&
          row.reconciliationLogsCount === 0
        ) {
          return false;
        }
      } else if (overviewDataFilter === 'EMPTY') {
        if (
          row.partnersCount > 0 ||
          row.mappingRulesCount > 0 ||
          row.reconciliationLogsCount > 0
        ) {
          return false;
        }
      } else if (overviewDataFilter === 'HAS_LOGS') {
        if (row.reconciliationLogsCount === 0) return false;
      } else if (overviewDataFilter === 'SHARED') {
        const sharedCount = (row.company.sharedWith || []).filter(
          (e) => e && e !== row.company.createdBy
        ).length;
        if (sharedCount === 0) return false;
      }

      if (!q) return true;
      const hay = removeDiacritics(
        `${row.company.tenVietTat} ${row.company.tenCongTy} ${row.company.mst || ''} ${
          row.company.cheDoKeToan
        } ${row.company.createdBy || ''} ${(row.company.sharedWith || []).join(' ')}`
      ).toLowerCase();
      return hay.includes(q);
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      switch (overviewSort) {
        case 'BYTES_ASC':
          return a.estimatedBytes - b.estimatedBytes;
        case 'NAME_ASC':
          return a.company.tenVietTat.localeCompare(b.company.tenVietTat, 'vi');
        case 'PARTNERS_DESC':
          return b.partnersCount - a.partnersCount || b.estimatedBytes - a.estimatedBytes;
        case 'RULES_DESC':
          return b.mappingRulesCount - a.mappingRulesCount || b.estimatedBytes - a.estimatedBytes;
        case 'LOGS_DESC':
          return (
            b.reconciliationLogsCount - a.reconciliationLogsCount ||
            b.estimatedBytes - a.estimatedBytes
          );
        case 'BANKS_DESC':
          return b.bankAccountsCount - a.bankAccountsCount || b.estimatedBytes - a.estimatedBytes;
        case 'BYTES_DESC':
        default:
          return b.estimatedBytes - a.estimatedBytes;
      }
    });
    return sorted;
  }, [
    overview,
    overviewSearch,
    overviewCreatorFilter,
    overviewRegimeFilter,
    overviewDataFilter,
    overviewSort,
    isAdmin,
  ]);

  const filteredOverviewTotals = useMemo(() => {
    return filteredOverviewCompanies.reduce(
      (acc, r) => ({
        bankAccounts: acc.bankAccounts + r.bankAccountsCount,
        partners: acc.partners + r.partnersCount,
        rules: acc.rules + r.mappingRulesCount,
        logs: acc.logs + r.reconciliationLogsCount,
        bytes: acc.bytes + r.estimatedBytes,
      }),
      { bankAccounts: 0, partners: 0, rules: 0, logs: 0, bytes: 0 }
    );
  }, [filteredOverviewCompanies]);

  // Bank account lookup map for resolving bankAccountId in Tab 2 Logs
  const bankAccountMap = useMemo(() => {
    const map = new Map<string, { soTaiKhoan: string; tenNganHang: string; loaiTien: string }>();
    if (companyDetails) {
      for (const b of companyDetails.bankAccounts) {
        map.set(b.id, {
          soTaiKhoan: b.soTaiKhoan,
          tenNganHang: b.tenNganHang,
          loaiTien: b.loaiTien,
        });
      }
    }
    return map;
  }, [companyDetails]);

  // Filtered lists for Tab 2
  const filteredPartners = useMemo(() => {
    if (!companyDetails) return [];
    const q = partnerSearch.trim().toLowerCase();
    return companyDetails.partners.filter((p) => {
      if (partnerTypeFilter !== 'ALL' && p.loai !== partnerTypeFilter) return false;
      if (!q) return true;
      return (
        p.maDoiTuong.toLowerCase().includes(q) ||
        p.tenDoiTuong.toLowerCase().includes(q) ||
        p.mst.toLowerCase().includes(q)
      );
    });
  }, [companyDetails, partnerSearch, partnerTypeFilter]);

  const partnerByCodeMap = useMemo(() => {
    const map = new Map<string, Partner>();
    if (!companyDetails) return map;
    for (const p of companyDetails.partners) {
      map.set(p.maDoiTuong.trim().toUpperCase(), p);
    }
    return map;
  }, [companyDetails]);

  const filteredRules = useMemo(() => {
    if (!companyDetails) return [];
    const q = removeDiacritics(ruleSearch).trim().toLowerCase();
    return companyDetails.mappingRules.filter((r) => {
      if (!q) return true;
      const partner = partnerByCodeMap.get(r.maDoiTuong.trim().toUpperCase());
      const hay = removeDiacritics(
        `${r.pattern} ${r.maDoiTuong} ${partner?.tenDoiTuong || ''} ${r.tkNoGoiY || ''} ${
          r.tkCoGoiY || ''
        }`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [companyDetails, ruleSearch, partnerByCodeMap]);

  const filteredLogs = useMemo(() => {
    if (!companyDetails) return [];
    const q = logSearch.trim().toLowerCase();
    return companyDetails.reconciliationLogs.filter((l) => {
      if (!q) return true;
      const bk = bankAccountMap.get(l.bankAccountId);
      return (
        l.kyDoiChieu.toLowerCase().includes(q) ||
        (bk?.soTaiKhoan || '').toLowerCase().includes(q) ||
        (bk?.tenNganHang || '').toLowerCase().includes(q)
      );
    });
  }, [companyDetails, logSearch, bankAccountMap]);

  if (!isOpen || !isCloud) return null;

  const handleManualRefresh = async () => {
    setNotice(null);
    const freshOverview = await loadOverview(true);
    if (mainTab === 'EXPLORER' && selectedCompanyId) {
      const comp = freshOverview?.companies.find((c) => c.company.id === selectedCompanyId)?.company;
      await loadDetailsForCompany(selectedCompanyId, true, comp);
    }
    setNotice('Đã cập nhật số liệu mới nhất từ Firebase Firestore.');
  };

  const handleOpenCompanyInExplorer = (company: Company, subTab: ExplorerSubTab = 'PARTNERS') => {
    setSelectedCompanyId(company.id);
    setExplorerSubTab(subTab);
    setMainTab('EXPLORER');
    setNotice(null);
    setError(null);
  };

  const handleExportCompanyJson = async (company: Company) => {
    setExportingCompanyId(company.id);
    setError(null);
    setNotice(null);
    try {
      const payload = await cloudBackupService.exportBackup(company.id);
      const safeShort = (company.tenVietTat || company.mst || 'Company')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 40);
      cloudBackupService.downloadBackupJson(payload, `SaoLuu_Firebase_${safeShort}`);
      setNotice(
        `Đã xuất file sao lưu JSON cho ${company.tenVietTat} (${payload.partners.length} đối tượng, ${payload.mappingRules.length} quy tắc, ${payload.reconciliationLogs.length} nhật ký).`
      );
    } catch (err) {
      handleActionError(err, `Không thể xuất sao lưu JSON cho ${company.tenVietTat}.`);
    } finally {
      setExportingCompanyId(null);
    }
  };

  // Helper to update local cached details + overview right after deletions (zero extra Firestore reads)
  const syncAfterCompanySubcollectionMutation = (
    companyId: string,
    patchDetails: (prev: CompanyCloudDetails) => CompanyCloudDetails
  ) => {
    const existingDetails = getCachedCompanyDetails(companyId);
    const compObj = overview?.companies.find((c) => c.company.id === companyId)?.company;
    if (existingDetails) {
      const nextRaw = patchDetails(existingDetails);
      const bankBytes = estimateCollectionBytes(nextRaw.bankAccounts);
      const partnerBytes = estimateCollectionBytes(nextRaw.partners);
      const ruleBytes = estimateCollectionBytes(nextRaw.mappingRules);
      const logBytes = estimateCollectionBytes(nextRaw.reconciliationLogs);
      const compSelfBytes = compObj ? estimateDocumentBytes(compObj) : 320;

      const nextDetails: CompanyCloudDetails = {
        ...nextRaw,
        fetchedAt: new Date().toISOString(),
        measuredBytes: {
          bankAccounts: bankBytes,
          partners: partnerBytes,
          mappingRules: ruleBytes,
          reconciliationLogs: logBytes,
          total: compSelfBytes + bankBytes + partnerBytes + ruleBytes + logBytes,
        },
      };
      setCachedCompanyDetails(companyId, nextDetails);
      if (selectedCompanyId === companyId) {
        setCompanyDetails(nextDetails);
      }

      if (overview) {
        const nextCompanies: CompanyCloudStats[] = overview.companies.map((c) =>
          c.company.id === companyId
            ? {
                ...c,
                bankAccountsCount: nextDetails.bankAccounts.length,
                partnersCount: nextDetails.partners.length,
                mappingRulesCount: nextDetails.mappingRules.length,
                reconciliationLogsCount: nextDetails.reconciliationLogs.length,
                totalDocsCount:
                  1 +
                  nextDetails.bankAccounts.length +
                  nextDetails.partners.length +
                  nextDetails.mappingRules.length +
                  nextDetails.reconciliationLogs.length,
                estimatedBytes: nextDetails.measuredBytes.total,
                exactMeasured: true,
              }
            : c
        );
        const nextOverview = recalculateOverviewTotals({
          ...overview,
          companies: nextCompanies,
        });
        setCachedFirebaseOverview(nextOverview);
        setOverview(nextOverview);
      }
    }
  };

  const handleConfirmLogCleanup = async () => {
    if (!logCleanupDialog) return;
    const { company, keepLatest } = logCleanupDialog;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await cleanupCompanyCloudLogs(company.id, keepLatest);
      setLogCleanupDialog(null);
      if (res.deletedCount === 0) {
        setNotice(`Không có nhật ký cũ nào cần xóa cho ${company.tenVietTat}.`);
      } else {
        setNotice(
          `Đã xóa ${res.deletedCount} nhật ký đối chiếu của ${company.tenVietTat} (còn lại ${res.remainingCount} kỳ).`
        );
        // Update Tab 2 cache if loaded
        const cachedDet = getCachedCompanyDetails(company.id);
        if (cachedDet) {
          syncAfterCompanySubcollectionMutation(company.id, (prev) => ({
            ...prev,
            reconciliationLogs: prev.reconciliationLogs.slice(0, keepLatest),
          }));
        } else if (overview) {
          // Update Tab 1 estimate immediately without extra reads
          const nextCompanies = overview.companies.map((c) => {
            if (c.company.id !== company.id) return c;
            const deltaLogs = Math.max(0, c.reconciliationLogsCount - res.remainingCount);
            const approxFreed = deltaLogs * (240 + 64);
            return {
              ...c,
              reconciliationLogsCount: res.remainingCount,
              totalDocsCount: Math.max(1, c.totalDocsCount - deltaLogs),
              estimatedBytes: Math.max(320, c.estimatedBytes - approxFreed),
            };
          });
          const nextOverview = recalculateOverviewTotals({
            ...overview,
            companies: nextCompanies,
          });
          setCachedFirebaseOverview(nextOverview);
          setOverview(nextOverview);
        }
        setSelectedLogIds(new Set());
        await onCloudDataMutated?.(company.id);
      }
    } catch (err) {
      handleActionError(err, `Không thể dọn nhật ký cho ${company.tenVietTat}.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (!batchDeleteConfirm) return;
    const { entityType, companyId, ids, label } = batchDeleteConfirm;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const idSet = new Set(ids);
      let deletedCount = 0;

      if (entityType === 'PARTNERS') {
        deletedCount = await deleteCloudPartnersBatch(companyId, ids);
        syncAfterCompanySubcollectionMutation(companyId, (prev) => ({
          ...prev,
          partners: prev.partners.filter((p) => !idSet.has(p.id)),
        }));
        setSelectedPartnerIds(new Set());
      } else if (entityType === 'RULES') {
        deletedCount = await deleteCloudRulesBatch(companyId, ids);
        syncAfterCompanySubcollectionMutation(companyId, (prev) => ({
          ...prev,
          mappingRules: prev.mappingRules.filter((r) => !idSet.has(r.id)),
        }));
        setSelectedRuleIds(new Set());
      } else {
        deletedCount = await deleteCloudLogsBatch(companyId, ids);
        syncAfterCompanySubcollectionMutation(companyId, (prev) => ({
          ...prev,
          reconciliationLogs: prev.reconciliationLogs.filter((l) => !idSet.has(l.id)),
        }));
        setSelectedLogIds(new Set());
      }

      setBatchDeleteConfirm(null);
      setNotice(`Đã xóa vĩnh viễn ${deletedCount} ${label} khỏi Firebase Firestore.`);
      await onCloudDataMutated?.(companyId);
    } catch (err) {
      handleActionError(err, `Không thể xóa ${label} trên Firebase.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleImportRulesFromExcel = async (
    items: Omit<MappingRuleInput, 'companyId'>[],
    mode: RulesImportMode
  ) => {
    if (!companyDetails) return;
    const companyId = companyDetails.companyId;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      let deletedOldCount = 0;
      if (mode === 'REPLACE') {
        const incomingPatterns = new Set(items.map((it) => it.pattern.trim().toUpperCase()));
        const toDeleteIds = companyDetails.mappingRules
          .filter((r) => !incomingPatterns.has(r.pattern.trim().toUpperCase()))
          .map((r) => r.id);
        if (toDeleteIds.length > 0) {
          deletedOldCount = await deleteCloudRulesBatch(companyId, toDeleteIds);
        }
      }

      const savedCount = await cloudRuleRepo.bulkUpsertRules(companyId, items);
      const freshRules = await cloudRuleRepo.listByCompany(companyId);
      syncAfterCompanySubcollectionMutation(companyId, (prev) => ({
        ...prev,
        mappingRules: freshRules,
      }));
      setSelectedRuleIds(new Set());
      setNotice(
        mode === 'REPLACE'
          ? `Đã thay thế quy tắc tự học trên Firebase: lưu ${savedCount} quy tắc từ Excel${
              deletedOldCount > 0 ? ` và xóa ${deletedOldCount} quy tắc cũ` : ''
            }.`
          : `Đã nhập khẩu thành công ${savedCount} quy tắc tự học từ Excel lên Firebase Firestore.`
      );
      await onCloudDataMutated?.(companyId);
    } catch (err) {
      handleActionError(err, 'Không thể nhập khẩu quy tắc tự học lên Firebase.');
      throw err;
    } finally {
      setBusyAction(false);
    }
  };

  const toggleSelectAllPartners = () => {
    if (
      filteredPartners.length > 0 &&
      filteredPartners.every((p) => selectedPartnerIds.has(p.id))
    ) {
      setSelectedPartnerIds(new Set());
    } else {
      setSelectedPartnerIds(new Set(filteredPartners.map((p) => p.id)));
    }
  };

  const toggleSelectAllRules = () => {
    if (filteredRules.length > 0 && filteredRules.every((r) => selectedRuleIds.has(r.id))) {
      setSelectedRuleIds(new Set());
    } else {
      setSelectedRuleIds(new Set(filteredRules.map((r) => r.id)));
    }
  };

  const toggleSelectAllLogs = () => {
    if (filteredLogs.length > 0 && filteredLogs.every((l) => selectedLogIds.has(l.id))) {
      setSelectedLogIds(new Set());
    } else {
      setSelectedLogIds(new Set(filteredLogs.map((l) => l.id)));
    }
  };

  const progressStyle = getProgressBarColor(overview?.usagePercent ?? 0);
  const visualProgressWidth = overview
    ? Math.min(100, Math.max(overview.estimatedTotalBytes > 0 ? 1.2 : 0, overview.usagePercent))
    : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  Quản lý &amp; Thống kê Dữ liệu Firebase
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded">
                  <Cloud className="w-3 h-3" />
                  {workspaceName}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {projectId ? `Project: ${projectId}` : 'Firebase Cloud Firestore'}
                {overview?.fetchedAt
                  ? ` · Số liệu phiên lúc ${formatTimeOnlyVn(overview.fetchedAt)}`
                  : ''}
                {user?.email ? ` · ${user.email}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingOverview || loadingDetails || busyAction}
              onClick={() => void handleManualRefresh()}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-lg transition-colors"
              title="Đếm lại trực tiếp từ Firestore và làm mới dữ liệu hiển thị"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingOverview || loadingDetails ? 'animate-spin' : ''}`}
              />
              Làm mới số liệu
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              aria-label="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-Tab Navigation Bar */}
        <div className="flex items-center justify-between gap-2 px-5 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMainTab('OVERVIEW')}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors ${
                mainTab === 'OVERVIEW'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database className="w-4 h-4" />
              Tab 1: Tổng quan Dung lượng &amp; Công ty
            </button>
            <button
              type="button"
              onClick={() => setMainTab('EXPLORER')}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors ${
                mainTab === 'EXPLORER'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-4 h-4" />
              Tab 2: Tra cứu &amp; Dọn dẹp chi tiết
            </button>
          </div>

          <div className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-500">
            <span>Tối ưu gói miễn phí:</span>
            <span className="font-mono text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
              getCountFromServer
            </span>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40">
          {/* Feedback banners */}
          {error && (
            <div className="flex items-start justify-between gap-3 px-4 py-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>{error}</div>
                  {quotaUrl && (
                    <a
                      href={quotaUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block font-semibold underline text-red-900"
                    >
                      Mở trang quản lý hạn mức Firebase Console →
                    </a>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setQuotaUrl(null);
                }}
                className="text-red-500 hover:text-red-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {notice && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-emerald-600 hover:text-emerald-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ==================== TAB 1: OVERVIEW ==================== */}
          {mainTab === 'OVERVIEW' && (
            <>
              {loadingOverview && !overview ? (
                <div className="bg-white border border-slate-200 rounded-xl py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-700" />
                  <div className="text-sm font-medium text-slate-700">
                    Đang thống kê số bản ghi trên Firebase Firestore...
                  </div>
                  <div className="text-xs text-slate-500">
                    Sử dụng đếm chỉ mục phía máy chủ (1 lượt đọc / 1.000 bản ghi) để tiết kiệm hạn mức.
                  </div>
                </div>
              ) : overview ? (
                <div className="space-y-5">
                  {/* 4 KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {/* KPI 1: Estimated Storage + Spark Progress Bar */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Dung lượng ước tính
                          </div>
                          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                            {formatByteSize(overview.estimatedTotalBytes)}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${progressStyle.bg} ${progressStyle.text} ${progressStyle.border}`}
                        >
                          {overview.usagePercent < 0.01 && overview.estimatedTotalBytes > 0
                            ? '< 0,01%'
                            : `${overview.usagePercent.toLocaleString('vi-VN', {
                                maximumFractionDigits: 2,
                              })}%`}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${progressStyle.bar}`}
                            style={{ width: `${visualProgressWidth}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className={`font-medium ${progressStyle.text}`}>
                            {progressStyle.statusLabel}
                          </span>
                          <span className="tabular-nums">Trần 1.024 MB (1 GiB)</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          UTF-8 + ~64B metadata/tài liệu · {overview.totalDocuments.toLocaleString('vi-VN')} doc
                        </div>
                      </div>
                    </div>

                    {/* KPI 2: Total Companies */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Tổng số Công ty
                        </div>
                        <Building2 className="w-4 h-4 text-blue-700" />
                      </div>
                      <div className="text-2xl font-bold text-slate-900 tabular-nums">
                        {overview.totalCompanies.toLocaleString('vi-VN')}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                        <span>Tài khoản ngân hàng</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {overview.totalBankAccounts.toLocaleString('vi-VN')} TK
                        </span>
                      </div>
                    </div>

                    {/* KPI 3: Partners & Mapping Rules */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Đối tượng &amp; Quy tắc
                        </div>
                        <BookMarked className="w-4 h-4 text-indigo-600" />
                      </div>
                      <div className="text-2xl font-bold text-slate-900 tabular-nums">
                        {(overview.totalPartners + overview.totalMappingRules).toLocaleString('vi-VN')}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                        <span>
                          Đối tượng:{' '}
                          <strong className="text-slate-900 tabular-nums">
                            {overview.totalPartners.toLocaleString('vi-VN')}
                          </strong>
                        </span>
                        <span>
                          Quy tắc:{' '}
                          <strong className="text-slate-900 tabular-nums">
                            {overview.totalMappingRules.toLocaleString('vi-VN')}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* KPI 4: Reconciliation Logs & Allowed Users */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Nhật ký &amp; Gmail cấp quyền
                        </div>
                        <Users className="w-4 h-4 text-emerald-700" />
                      </div>
                      <div className="flex items-baseline gap-3">
                        <div className="text-2xl font-bold text-slate-900 tabular-nums">
                          {overview.totalReconciliationLogs.toLocaleString('vi-VN')}
                        </div>
                        <span className="text-xs text-slate-500">kỳ nhật ký</span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                        <span>Gmail được cấp quyền</span>
                        {overview.allowedUsersCount !== null ? (
                          <span className="font-semibold text-emerald-700 tabular-nums">
                            {overview.allowedUsersCount.toLocaleString('vi-VN')} tài khoản
                          </span>
                        ) : (
                          <span
                            className="text-[11px] text-slate-400 italic"
                            title="Chỉ tài khoản Quản trị viên (Admin) mới có quyền đếm danh sách allowedUsers"
                          >
                            Chỉ Admin xem
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Per-Company Breakdown Table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Phân bổ dữ liệu theo từng Công ty trên Firebase (
                          {filteredOverviewCompanies.length !== overview.companies.length
                            ? `${filteredOverviewCompanies.length}/${overview.companies.length}`
                            : overview.companies.length}
                          )
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {isAdmin
                            ? 'Quản trị viên chính: đang hiển thị toàn bộ công ty của tất cả tài khoản. '
                            : 'Chế độ cô lập: chỉ thống kê các công ty do bạn tạo hoặc được Quản trị viên chia sẻ. '}
                          Bấm <strong>Xem dữ liệu</strong> để kiểm tra &amp; dọn dẹp ở Tab 2, hoặc xuất file JSON riêng từng công ty.
                        </p>
                      </div>
                    </div>

                    {/* Filter & Sort Toolbar */}
                    {overview.companies.length > 0 && (
                      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-2">
                        {/* Search by name / MST / email */}
                        <div className="relative flex-1 min-w-[200px] max-w-xs">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={overviewSearch}
                            onChange={(e) => setOverviewSearch(e.target.value)}
                            placeholder="Tìm tên viết tắt, tên công ty, MST, Gmail..."
                            className="w-full h-8 pl-8 pr-7 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 placeholder:text-slate-400"
                          />
                          {overviewSearch && (
                            <button
                              type="button"
                              onClick={() => setOverviewSearch('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                              aria-label="Xóa từ khóa tìm kiếm"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Creator filter (Admin only) */}
                        {isAdmin && (
                          <div className="inline-flex items-center gap-1.5">
                            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <select
                              value={overviewCreatorFilter}
                              onChange={(e) => setOverviewCreatorFilter(e.target.value)}
                              className="h-8 px-2.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 max-w-[210px]"
                              title="Lọc theo Gmail người tạo công ty"
                            >
                              <option value="ALL">Tất cả người tạo</option>
                              {overviewCreatorOptions.emails.map((email) => (
                                <option key={email} value={email}>
                                  {email}
                                </option>
                              ))}
                              {overviewCreatorOptions.hasUnassigned && (
                                <option value="__UNASSIGNED__">Chưa gán (Cũ)</option>
                              )}
                            </select>
                          </div>
                        )}

                        {/* Accounting Regime filter */}
                        <select
                          value={overviewRegimeFilter}
                          onChange={(e) =>
                            setOverviewRegimeFilter(e.target.value as 'ALL' | AccountingRegime)
                          }
                          className="h-8 px-2.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          title="Lọc theo chế độ kế toán"
                        >
                          <option value="ALL">Mọi CĐKT</option>
                          <option value="TT133">TT133</option>
                          <option value="TT200">TT200</option>
                          <option value="TT99">TT99</option>
                        </select>

                        {/* Data presence filter */}
                        <select
                          value={overviewDataFilter}
                          onChange={(e) =>
                            setOverviewDataFilter(e.target.value as OverviewDataFilter)
                          }
                          className="h-8 px-2.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          title="Lọc theo tình trạng dữ liệu"
                        >
                          <option value="ALL">Tất cả trạng thái</option>
                          <option value="HAS_DATA">Có dữ liệu (ĐT/QT/NK)</option>
                          <option value="EMPTY">Trống (0 ĐT · 0 QT · 0 NK)</option>
                          <option value="HAS_LOGS">Có nhật ký đối chiếu</option>
                          <option value="SHARED">Đang chia sẻ Gmail</option>
                        </select>

                        {/* Sort selector */}
                        <div className="inline-flex items-center gap-1.5 ml-auto">
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <select
                            value={overviewSort}
                            onChange={(e) => setOverviewSort(e.target.value as OverviewSortKey)}
                            className="h-8 px-2.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            title="Sắp xếp bảng thống kê"
                          >
                            <option value="BYTES_DESC">Dung lượng: Cao → Thấp</option>
                            <option value="BYTES_ASC">Dung lượng: Thấp → Cao</option>
                            <option value="NAME_ASC">Tên viết tắt: A → Z</option>
                            <option value="PARTNERS_DESC">Số Đối tượng nhiều nhất</option>
                            <option value="RULES_DESC">Số Quy tắc nhiều nhất</option>
                            <option value="LOGS_DESC">Nhật ký kỳ nhiều nhất</option>
                            <option value="BANKS_DESC">Số TK NH nhiều nhất</option>
                          </select>
                        </div>

                        {hasActiveOverviewFilters && (
                          <button
                            type="button"
                            onClick={resetOverviewFilters}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
                            title="Đặt lại toàn bộ bộ lọc và sắp xếp mặc định"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Xóa lọc
                          </button>
                        )}
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-3.5 font-semibold">
                              Tên viết tắt &amp; Tên công ty
                            </th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">MST</th>
                            {isAdmin && (
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Người tạo
                              </th>
                            )}
                            <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                              Số TK NH
                            </th>
                            <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                              Số Đối tượng
                            </th>
                            <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                              Số Quy tắc
                            </th>
                            <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                              Nhật ký kỳ
                            </th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                              Dung lượng
                            </th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                              Tỷ trọng (%)
                            </th>
                            <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">
                              Thao tác nhanh
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {overview.companies.length === 0 ? (
                            <tr>
                              <td
                                colSpan={isAdmin ? 10 : 9}
                                className="py-12 text-center text-slate-500"
                              >
                                {isAdmin
                                  ? 'Chưa có công ty nào được lưu trên Firebase Cloud Firestore.'
                                  : 'Bạn chưa tạo công ty nào và chưa được Quản trị viên chia sẻ công ty nào.'}
                              </td>
                            </tr>
                          ) : filteredOverviewCompanies.length === 0 ? (
                            <tr>
                              <td
                                colSpan={isAdmin ? 10 : 9}
                                className="py-10 text-center text-slate-500"
                              >
                                <div className="flex flex-col items-center gap-2">
                                  <span>Không tìm thấy công ty nào khớp bộ lọc hiện tại.</span>
                                  <button
                                    type="button"
                                    onClick={resetOverviewFilters}
                                    className="inline-flex items-center gap-1 h-7 px-3 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Xóa bộ lọc
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            filteredOverviewCompanies.map((row) => {
                              const sharePercent =
                                overview.estimatedTotalBytes > 0
                                  ? (row.estimatedBytes / overview.estimatedTotalBytes) * 100
                                  : 0;
                              const isCurrentActive = activeCompany?.id === row.company.id;
                              const isExporting = exportingCompanyId === row.company.id;

                              return (
                                <tr
                                  key={row.company.id}
                                  className="hover:bg-slate-50/80 transition-colors"
                                >
                                  <td className="py-2.5 px-3.5 max-w-[260px]">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-slate-900">
                                        {row.company.tenVietTat}
                                      </span>
                                      <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded">
                                        {row.company.cheDoKeToan}
                                      </span>
                                      {isCurrentActive && (
                                        <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-700 rounded">
                                          Đang chọn
                                        </span>
                                      )}
                                    </div>
                                    <div
                                      className="text-[11px] text-slate-500 truncate mt-0.5"
                                      title={row.company.tenCongTy}
                                    >
                                      {row.company.tenCongTy}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                                    {row.company.mst || '—'}
                                  </td>
                                  {isAdmin && (
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      {row.company.createdBy ? (
                                        <div>
                                          <div className="font-mono text-[11px] text-slate-700">
                                            {row.company.createdBy}
                                          </div>
                                          {(row.company.sharedWith || []).filter(
                                            (e) => e && e !== row.company.createdBy
                                          ).length > 0 && (
                                            <div className="text-[10px] text-blue-700">
                                              Chia sẻ:{' '}
                                              {
                                                (row.company.sharedWith || []).filter(
                                                  (e) => e && e !== row.company.createdBy
                                                ).length
                                              }{' '}
                                              Gmail
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded">
                                          Chưa gán (Cũ)
                                        </span>
                                      )}
                                    </td>
                                  )}
                                  <td className="py-2.5 px-2.5 text-right tabular-nums font-medium text-slate-800">
                                    {row.bankAccountsCount.toLocaleString('vi-VN')}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right tabular-nums font-medium text-slate-800">
                                    {row.partnersCount.toLocaleString('vi-VN')}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right tabular-nums font-medium text-slate-800">
                                    {row.mappingRulesCount.toLocaleString('vi-VN')}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right tabular-nums font-medium text-slate-800">
                                    {row.reconciliationLogsCount.toLocaleString('vi-VN')}
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    <div className="font-semibold text-slate-900 tabular-nums">
                                      {formatByteSize(row.estimatedBytes)}
                                    </div>
                                    <div className="text-[10px] text-slate-400">
                                      {row.exactMeasured ? 'Thực đo UTF-8' : 'Ước tính'}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    <div className="inline-flex flex-col items-end gap-1">
                                      <span className="font-semibold text-slate-800 tabular-nums">
                                        {sharePercent.toLocaleString('vi-VN', {
                                          maximumFractionDigits: 1,
                                        })}
                                        %
                                      </span>
                                      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-blue-600 rounded-full"
                                          style={{ width: `${Math.min(100, sharePercent)}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleOpenCompanyInExplorer(row.company)}
                                        className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors"
                                      >
                                        <Eye className="w-3 h-3" />
                                        Xem dữ liệu
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isExporting || busyAction}
                                        onClick={() => void handleExportCompanyJson(row.company)}
                                        className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-50 rounded-md transition-colors"
                                        title="Tải file sao lưu .json của riêng công ty này"
                                      >
                                        {isExporting ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Download className="w-3 h-3" />
                                        )}
                                        Xuất JSON
                                      </button>
                                      <button
                                        type="button"
                                        disabled={row.reconciliationLogsCount === 0 || busyAction}
                                        onClick={() =>
                                          setLogCleanupDialog({
                                            company: row.company,
                                            currentLogCount: row.reconciliationLogsCount,
                                            keepLatest: row.reconciliationLogsCount > 3 ? 3 : 0,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-40 rounded-md transition-colors"
                                        title="Xóa bớt nhật ký đối chiếu cũ để giải phóng dung lượng"
                                      >
                                        <Eraser className="w-3 h-3" />
                                        Dọn nhật ký
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                        {filteredOverviewCompanies.length > 0 &&
                          filteredOverviewCompanies.length !== overview.companies.length && (
                            <tfoot className="bg-slate-50/90 border-t border-slate-200 text-xs font-semibold text-slate-800">
                              <tr>
                                <td
                                  colSpan={isAdmin ? 3 : 2}
                                  className="py-2.5 px-3.5 text-slate-700"
                                >
                                  Tổng nhóm đang lọc ({filteredOverviewCompanies.length} công ty)
                                </td>
                                <td className="py-2.5 px-2.5 text-right tabular-nums">
                                  {filteredOverviewTotals.bankAccounts.toLocaleString('vi-VN')}
                                </td>
                                <td className="py-2.5 px-2.5 text-right tabular-nums">
                                  {filteredOverviewTotals.partners.toLocaleString('vi-VN')}
                                </td>
                                <td className="py-2.5 px-2.5 text-right tabular-nums">
                                  {filteredOverviewTotals.rules.toLocaleString('vi-VN')}
                                </td>
                                <td className="py-2.5 px-2.5 text-right tabular-nums">
                                  {filteredOverviewTotals.logs.toLocaleString('vi-VN')}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                                  {formatByteSize(filteredOverviewTotals.bytes)}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                                  {(overview.estimatedTotalBytes > 0
                                    ? (filteredOverviewTotals.bytes /
                                        overview.estimatedTotalBytes) *
                                      100
                                    : 0
                                  ).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}
                                  %
                                </td>
                                <td className="py-2.5 px-3.5" />
                              </tr>
                            </tfoot>
                          )}
                      </table>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}

          {/* ==================== TAB 2: FIREBASE DATA EXPLORER ==================== */}
          {mainTab === 'EXPLORER' && (
            <div className="space-y-4">
              {/* Company Selector Bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                  <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                    Chọn công ty tra cứu:
                  </label>
                  <select
                    value={selectedCompanyId}
                    onChange={(e) => {
                      setSelectedCompanyId(e.target.value);
                      setPartnerSearch('');
                      setPartnerTypeFilter('ALL');
                      setRuleSearch('');
                      setLogSearch('');
                    }}
                    className="h-9 px-3 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 min-w-[240px] max-w-md flex-1"
                  >
                    {(!overview || overview.companies.length === 0) && (
                      <option value="">— Chưa có công ty nào trên Firebase —</option>
                    )}
                    {overview?.companies.map((c) => (
                      <option key={c.company.id} value={c.company.id}>
                        {c.company.tenVietTat} — {c.company.tenCongTy} (MST: {c.company.mst})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedCompanyObj && companyDetails && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {isAdmin && (
                      <span className="px-2.5 py-1 bg-blue-50 text-blue-800 border border-blue-200 rounded-md text-[11px] font-mono">
                        Tạo bởi: {selectedCompanyObj.createdBy || 'Chưa gán (Cũ)'}
                      </span>
                    )}
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-md font-medium">
                      Dung lượng thực đo:{' '}
                      <strong className="text-slate-900 tabular-nums">
                        {formatByteSize(companyDetails.measuredBytes.total)}
                      </strong>
                    </span>
                    <button
                      type="button"
                      disabled={loadingDetails}
                      onClick={() =>
                        void loadDetailsForCompany(selectedCompanyObj.id, true, selectedCompanyObj)
                      }
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingDetails ? 'animate-spin' : ''}`} />
                      Tải lại công ty này
                    </button>
                  </div>
                )}
              </div>

              {!selectedCompanyId ? (
                <div className="bg-white border border-slate-200 rounded-xl py-12 text-center text-xs text-slate-500">
                  Hãy chọn một công ty để tra cứu dữ liệu chi tiết trên Firebase Firestore.
                </div>
              ) : loadingDetails && !companyDetails ? (
                <div className="bg-white border border-slate-200 rounded-xl py-14 flex flex-col items-center justify-center gap-2.5 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
                  <span className="text-xs font-medium text-slate-700">
                    Đang tải dữ liệu chi tiết của {selectedCompanyObj?.tenVietTat || 'công ty'} từ Firestore...
                  </span>
                </div>
              ) : companyDetails ? (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  {/* 4 Explorer Sub-tabs */}
                  <div className="flex flex-wrap items-center gap-1 px-4 pt-2.5 border-b border-slate-200 bg-slate-50/60">
                    <button
                      type="button"
                      onClick={() => setExplorerSubTab('PARTNERS')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                        explorerSubTab === 'PARTNERS'
                          ? 'border-blue-700 text-blue-700 bg-white rounded-t-md'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      Danh mục Đối tượng
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 tabular-nums">
                        {companyDetails.partners.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExplorerSubTab('RULES')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                        explorerSubTab === 'RULES'
                          ? 'border-blue-700 text-blue-700 bg-white rounded-t-md'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                      Quy tắc tự học
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 tabular-nums">
                        {companyDetails.mappingRules.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExplorerSubTab('BANK_ACCOUNTS')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                        explorerSubTab === 'BANK_ACCOUNTS'
                          ? 'border-blue-700 text-blue-700 bg-white rounded-t-md'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Landmark className="w-3.5 h-3.5" />
                      Tài khoản Ngân hàng
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 tabular-nums">
                        {companyDetails.bankAccounts.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExplorerSubTab('LOGS')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                        explorerSubTab === 'LOGS'
                          ? 'border-blue-700 text-blue-700 bg-white rounded-t-md'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      Nhật ký Đối chiếu
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 tabular-nums">
                        {companyDetails.reconciliationLogs.length}
                      </span>
                    </button>
                  </div>

                  {/* ---------- SUB-TAB 1: PARTNERS ---------- */}
                  {explorerSubTab === 'PARTNERS' && (
                    <div>
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-white">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                          <div className="relative flex-1 min-w-[200px] max-w-sm">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={partnerSearch}
                              onChange={(e) => setPartnerSearch(e.target.value)}
                              placeholder="Tìm theo Mã ĐT, Tên đối tượng, MST..."
                              className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <select
                            value={partnerTypeFilter}
                            onChange={(e) =>
                              setPartnerTypeFilter(e.target.value as 'ALL' | PartnerType)
                            }
                            className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                          >
                            <option value="ALL">Tất cả loại</option>
                            <option value="KH">Khách hàng (KH)</option>
                            <option value="NCC">Nhà cung cấp (NCC)</option>
                            <option value="KH_NCC">KH &amp; NCC</option>
                          </select>
                          <span className="text-[11px] text-slate-500">
                            Hiển thị {filteredPartners.length}/{companyDetails.partners.length} ·{' '}
                            {formatByteSize(companyDetails.measuredBytes.partners)}
                          </span>
                        </div>

                        {selectedPartnerIds.size > 0 && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() =>
                              setBatchDeleteConfirm({
                                entityType: 'PARTNERS',
                                companyId: companyDetails.companyId,
                                ids: Array.from(selectedPartnerIds),
                                label: 'đối tượng đã chọn',
                              })
                            }
                            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Xóa đã chọn ({selectedPartnerIds.size})
                          </button>
                        )}
                      </div>

                      <div className="overflow-x-auto max-h-[420px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-2.5 px-3 w-9">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredPartners.length > 0 &&
                                    filteredPartners.every((p) => selectedPartnerIds.has(p.id))
                                  }
                                  onChange={toggleSelectAllPartners}
                                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                />
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Mã ĐT</th>
                              <th className="py-2.5 px-3 font-semibold">Tên đối tượng</th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">MST</th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Loại (KH/NCC)
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Cập nhật lúc
                              </th>
                              <th className="py-2.5 px-3 font-semibold text-right">Xóa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredPartners.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-10 text-center text-slate-500">
                                  Không có đối tượng nào khớp điều kiện lọc.
                                </td>
                              </tr>
                            ) : (
                              filteredPartners.map((p) => {
                                const checked = selectedPartnerIds.has(p.id);
                                return (
                                  <tr
                                    key={p.id}
                                    className={checked ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}
                                  >
                                    <td className="py-2 px-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setSelectedPartnerIds((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(p.id)) next.delete(p.id);
                                            else next.add(p.id);
                                            return next;
                                          });
                                        }}
                                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                      />
                                    </td>
                                    <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                      {p.maDoiTuong}
                                    </td>
                                    <td className="py-2 px-3 text-slate-800 max-w-[320px]">
                                      <div className="font-medium truncate" title={p.tenDoiTuong}>
                                        {p.tenDoiTuong}
                                      </div>
                                      {p.diaChi && (
                                        <div
                                          className="text-[11px] text-slate-400 truncate"
                                          title={p.diaChi}
                                        >
                                          {p.diaChi}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                                      {p.mst || '—'}
                                    </td>
                                    <td className="py-2 px-3 whitespace-nowrap">
                                      <span
                                        className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border ${getPartnerTypeBadgeClass(
                                          p.loai
                                        )}`}
                                      >
                                        {getPartnerTypeLabel(p.loai)}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap tabular-nums">
                                      {formatDateTimeVn(p.updatedAt)}
                                    </td>
                                    <td className="py-2 px-3 text-right">
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() =>
                                          setBatchDeleteConfirm({
                                            entityType: 'PARTNERS',
                                            companyId: companyDetails.companyId,
                                            ids: [p.id],
                                            label: `đối tượng "${p.maDoiTuong}"`,
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                                        title="Xóa đối tượng này"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* ---------- SUB-TAB 2: MAPPING RULES ---------- */}
                  {explorerSubTab === 'RULES' && (
                    <div>
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-white">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                          <div className="relative flex-1 min-w-[200px] max-w-sm">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={ruleSearch}
                              onChange={(e) => setRuleSearch(e.target.value)}
                              placeholder="Tìm theo Từ khóa, STK, Mã ĐT, Tên ĐT, TK..."
                              className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <span className="text-[11px] text-slate-500">
                            Hiển thị {filteredRules.length}/{companyDetails.mappingRules.length} ·{' '}
                            {formatByteSize(companyDetails.measuredBytes.mappingRules)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <RulesExcelActions
                            company={selectedCompanyObj}
                            rules={companyDetails.mappingRules}
                            partners={companyDetails.partners}
                            disabled={busyAction || loadingDetails}
                            onConfirmImport={handleImportRulesFromExcel}
                            onExportSuccess={(msg) => {
                              setError(null);
                              setNotice(msg);
                            }}
                            onError={handleActionError}
                          />

                          {selectedRuleIds.size > 0 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                setBatchDeleteConfirm({
                                  entityType: 'RULES',
                                  companyId: companyDetails.companyId,
                                  ids: Array.from(selectedRuleIds),
                                  label: 'quy tắc đã chọn',
                                })
                              }
                              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa đã chọn ({selectedRuleIds.size})
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto max-h-[420px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-2.5 px-3 w-9">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredRules.length > 0 &&
                                    filteredRules.every((r) => selectedRuleIds.has(r.id))
                                  }
                                  onChange={toggleSelectAllRules}
                                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                />
                              </th>
                              <th className="py-2.5 px-3 font-semibold">Từ khóa / STK</th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Loại khớp
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Mã ĐT gán
                              </th>
                              <th className="py-2.5 px-3 font-semibold min-w-[220px]">
                                Tên đối tượng
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                TK Nợ / Có gợi ý
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Cập nhật lúc
                              </th>
                              <th className="py-2.5 px-3 font-semibold text-right">Xóa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredRules.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-10 text-center text-slate-500">
                                  Không có quy tắc tự học nào khớp điều kiện lọc.
                                </td>
                              </tr>
                            ) : (
                              filteredRules.map((r) => {
                                const checked = selectedRuleIds.has(r.id);
                                const matchedPartner = partnerByCodeMap.get(
                                  r.maDoiTuong.trim().toUpperCase()
                                );
                                return (
                                  <tr
                                    key={r.id}
                                    className={`align-top ${
                                      checked ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                                    }`}
                                  >
                                    <td className="py-2 px-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setSelectedRuleIds((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(r.id)) next.delete(r.id);
                                            else next.add(r.id);
                                            return next;
                                          });
                                        }}
                                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                      />
                                    </td>
                                    <td className="py-2 px-3 font-mono font-medium text-slate-900 max-w-[220px] whitespace-normal break-words leading-snug">
                                      {r.pattern}
                                    </td>
                                    <td className="py-2 px-3 whitespace-nowrap">
                                      {r.matchType === 'COUNTERPARTY_STK' ? (
                                        <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
                                          STK đối ứng
                                        </span>
                                      ) : (
                                        <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded">
                                          Từ khóa diễn giải
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                                      {r.maDoiTuong}
                                    </td>
                                    <td
                                      className="py-2 px-3 min-w-[220px] max-w-[320px] whitespace-normal break-words leading-snug text-slate-800"
                                      title={matchedPartner?.tenDoiTuong || ''}
                                    >
                                      {matchedPartner ? (
                                        matchedPartner.tenDoiTuong
                                      ) : (
                                        <span className="text-slate-400 italic">
                                          (Chưa có trong danh mục)
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                                      {r.tkNoGoiY || r.tkCoGoiY ? (
                                        <span>
                                          Nợ {r.tkNoGoiY || '—'} / Có {r.tkCoGoiY || '—'}
                                        </span>
                                      ) : (
                                        <span className="text-slate-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap tabular-nums">
                                      {formatDateTimeVn(r.updatedAt)}
                                    </td>
                                    <td className="py-2 px-3 text-right">
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() =>
                                          setBatchDeleteConfirm({
                                            entityType: 'RULES',
                                            companyId: companyDetails.companyId,
                                            ids: [r.id],
                                            label: `quy tắc "${r.pattern}"`,
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                                        title="Xóa quy tắc này"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* ---------- SUB-TAB 3: BANK ACCOUNTS ---------- */}
                  {explorerSubTab === 'BANK_ACCOUNTS' && (
                    <div>
                      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Tổng cộng {companyDetails.bankAccounts.length} tài khoản ngân hàng ·{' '}
                          {formatByteSize(companyDetails.measuredBytes.bankAccounts)}
                        </span>
                        <span>
                          Chỉnh sửa hoặc thêm tài khoản tại nút <strong>Quản trị CT</strong>.
                        </span>
                      </div>
                      <div className="overflow-x-auto max-h-[420px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">
                                Số TK
                              </th>
                              <th className="py-2.5 px-3 font-semibold">Ngân hàng</th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Loại tiền
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                TK kế toán
                              </th>
                              <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">
                                Số chứng từ tiếp theo (NTT / UNC / PT / PC)
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {companyDetails.bankAccounts.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-10 text-center text-slate-500">
                                  Công ty chưa khai báo tài khoản ngân hàng nào trên Firebase.
                                </td>
                              </tr>
                            ) : (
                              companyDetails.bankAccounts.map((acc) => {
                                const isVnd = (acc.loaiTien || 'VND').toUpperCase() === 'VND';
                                const glAccount = isVnd ? '1121' : '1122';
                                return (
                                  <tr key={acc.id} className="hover:bg-slate-50/70">
                                    <td className="py-2.5 px-3.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                      {acc.soTaiKhoan}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-800">
                                      <div className="font-medium">{acc.tenNganHang}</div>
                                      <div className="text-[11px] text-slate-400">
                                        PTTT mặc định: {acc.phuongThucThanhToanMacDinh}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <span className="font-mono font-semibold text-slate-800">
                                        {acc.loaiTien || 'VND'}
                                      </span>
                                      {!isVnd && (
                                        <div className="text-[10px] text-slate-500 tabular-nums">
                                          Tỷ giá: {formatVnd(acc.tyGiaMacDinh)}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                                      {glAccount}
                                      <span className="ml-1.5 font-sans font-normal text-[11px] text-slate-500">
                                        {isVnd ? '(Tiền VNĐ)' : '(Ngoại tệ)'}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                          {acc.tienToBaoCo || 'NTT'}: #{acc.soTiepTheoBaoCo}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                          {acc.tienToBaoNo || 'UNC'}: #{acc.soTiepTheoBaoNo}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                                          PT: #{acc.soTiepTheoPhieuThu ?? 1}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                          PC: #{acc.soTiepTheoPhieuChi ?? 1}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                                          CTNB: #{acc.soTiepTheoChuyenNoiBo ?? 1}
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* ---------- SUB-TAB 4: RECONCILIATION LOGS ---------- */}
                  {explorerSubTab === 'LOGS' && (
                    <div>
                      <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-white">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                          <div className="relative flex-1 min-w-[200px] max-w-sm">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={logSearch}
                              onChange={(e) => setLogSearch(e.target.value)}
                              placeholder="Tìm theo Kỳ đối chiếu, Số TK ngân hàng..."
                              className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <span className="text-[11px] text-slate-500">
                            Hiển thị {filteredLogs.length}/{companyDetails.reconciliationLogs.length}{' '}
                            · {formatByteSize(companyDetails.measuredBytes.reconciliationLogs)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {selectedLogIds.size > 0 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                setBatchDeleteConfirm({
                                  entityType: 'LOGS',
                                  companyId: companyDetails.companyId,
                                  ids: Array.from(selectedLogIds),
                                  label: 'nhật ký đối chiếu đã chọn',
                                })
                              }
                              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa đã chọn ({selectedLogIds.size})
                            </button>
                          )}

                          {selectedCompanyObj && companyDetails.reconciliationLogs.length > 0 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                setLogCleanupDialog({
                                  company: selectedCompanyObj,
                                  currentLogCount: companyDetails.reconciliationLogs.length,
                                  keepLatest:
                                    companyDetails.reconciliationLogs.length > 3 ? 3 : 0,
                                })
                              }
                              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 rounded-lg"
                            >
                              <Eraser className="w-3.5 h-3.5" />
                              Dọn hàng loạt kỳ cũ
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto max-h-[420px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-2.5 px-3 w-9">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredLogs.length > 0 &&
                                    filteredLogs.every((l) => selectedLogIds.has(l.id))
                                  }
                                  onChange={toggleSelectAllLogs}
                                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                />
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Kỳ đối chiếu
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Tài khoản
                              </th>
                              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                                Số dư đầu kỳ
                              </th>
                              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                                Số dư cuối kỳ
                              </th>
                              <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                                Tổng dòng
                              </th>
                              <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">
                                % khớp tự động
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Người thực hiện
                              </th>
                              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                                Ngày tạo
                              </th>
                              <th className="py-2.5 px-3 font-semibold text-right">Xóa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredLogs.length === 0 ? (
                              <tr>
                                <td colSpan={10} className="py-10 text-center text-slate-500">
                                  Chưa có nhật ký đối chiếu nào cho công ty này.
                                </td>
                              </tr>
                            ) : (
                              filteredLogs.map((log) => {
                                const checked = selectedLogIds.has(log.id);
                                const bk = bankAccountMap.get(log.bankAccountId);
                                const rateColor =
                                  log.tyLeKhop >= 80
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                    : log.tyLeKhop >= 50
                                    ? 'text-amber-700 bg-amber-50 border-amber-200'
                                    : 'text-slate-700 bg-slate-100 border-slate-200';
                                return (
                                  <tr
                                    key={log.id}
                                    className={checked ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}
                                  >
                                    <td className="py-2 px-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setSelectedLogIds((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(log.id)) next.delete(log.id);
                                            else next.add(log.id);
                                            return next;
                                          });
                                        }}
                                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                      />
                                    </td>
                                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                                      {log.kyDoiChieu}
                                    </td>
                                    <td className="py-2 px-3 whitespace-nowrap">
                                      {bk ? (
                                        <div>
                                          <div className="font-mono font-medium text-slate-800">
                                            {bk.soTaiKhoan}
                                          </div>
                                          <div className="text-[10px] text-slate-400">
                                            {bk.tenNganHang}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="font-mono text-slate-500">
                                          {log.bankAccountId}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                      {formatVnd(log.soDuDauKy)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                                      {formatVnd(log.soDuCuoiKy)}
                                    </td>
                                    <td className="py-2 px-2.5 text-right tabular-nums text-slate-800">
                                      {log.tongDong.toLocaleString('vi-VN')}
                                    </td>
                                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                                      <span
                                        className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border tabular-nums ${rateColor}`}
                                      >
                                        {log.tyLeKhop}%
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                                      {workspaceName}
                                    </td>
                                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap tabular-nums">
                                      {formatDateTimeVn(log.createdAt)}
                                    </td>
                                    <td className="py-2 px-3 text-right">
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() =>
                                          setBatchDeleteConfirm({
                                            entityType: 'LOGS',
                                            companyId: companyDetails.companyId,
                                            ids: [log.id],
                                            label: `nhật ký kỳ "${log.kyDoiChieu}"`,
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                                        title="Xóa nhật ký kỳ này"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Dialog 1: Clean up old Reconciliation Logs */}
      {logCleanupDialog && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-800">
                <Eraser className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Dọn dẹp Nhật ký đối chiếu cũ
                </h3>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setLogCleanupDialog(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-600">
              <p className="leading-relaxed">
                Công ty <strong className="text-slate-900">{logCleanupDialog.company.tenVietTat}</strong>{' '}
                hiện có <strong className="text-slate-900">{logCleanupDialog.currentLogCount}</strong>{' '}
                bản ghi nhật ký đối chiếu trên Firebase. Hãy chọn số lượng kỳ gần nhất muốn giữ lại:
              </p>

              <div className="space-y-2">
                {[
                  {
                    value: 6,
                    title: 'Giữ 6 kỳ gần nhất',
                    desc: `Xóa ${Math.max(0, logCleanupDialog.currentLogCount - 6)} nhật ký cũ hơn`,
                  },
                  {
                    value: 3,
                    title: 'Giữ 3 kỳ gần nhất',
                    desc: `Xóa ${Math.max(0, logCleanupDialog.currentLogCount - 3)} nhật ký cũ hơn`,
                  },
                  {
                    value: 0,
                    title: 'Xóa toàn bộ nhật ký đối chiếu',
                    desc: `Xóa tất cả ${logCleanupDialog.currentLogCount} nhật ký (không ảnh hưởng đối tượng & quy tắc)`,
                  },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      logCleanupDialog.keepLatest === opt.value
                        ? 'border-blue-600 bg-blue-50/50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="keepLatestLogs"
                      checked={logCleanupDialog.keepLatest === opt.value}
                      onChange={() =>
                        setLogCleanupDialog((prev) =>
                          prev ? { ...prev, keepLatest: opt.value } : null
                        )
                      }
                      className="mt-0.5 text-blue-700"
                    />
                    <div>
                      <div className="font-semibold text-slate-900">{opt.title}</div>
                      <div className="text-[11px] text-slate-500">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => setLogCleanupDialog(null)}
                  className="h-8 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={
                    busyAction ||
                    logCleanupDialog.currentLogCount <= logCleanupDialog.keepLatest
                  }
                  onClick={() => void handleConfirmLogCleanup()}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg"
                >
                  {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Xác nhận dọn (
                  {Math.max(0, logCleanupDialog.currentLogCount - logCleanupDialog.keepLatest)} kỳ)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog 2: Safe Batch Deletion (Partners / Rules / Logs) */}
      {batchDeleteConfirm && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Xác nhận xóa dữ liệu trên Firebase
                </h3>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setBatchDeleteConfirm(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-600">
              <p className="leading-relaxed">
                Bạn sắp xóa vĩnh viễn{' '}
                <strong className="text-red-700">
                  {batchDeleteConfirm.ids.length} {batchDeleteConfirm.label}
                </strong>{' '}
                trên Firebase Cloud Firestore (tự động chia lô an toàn tối đa 450 bản ghi/batch).
                Thao tác này không thể hoàn tác.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => setBatchDeleteConfirm(null)}
                  className="h-8 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleConfirmBatchDelete()}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                >
                  {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Xác nhận xóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
