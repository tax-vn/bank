import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  query,
} from 'firebase/firestore';
import type {
  BankAccount,
  Company,
  MappingRule,
  Partner,
  ReconciliationLog,
} from '../../../types';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  commitBatchOperations,
  ensureValidDocId,
  logCompanyCache,
  partnerCompanyCache,
  ruleCompanyCache,
  type BatchOp,
} from './batchUtils';
import { mapCompanyDoc } from './companyRepo';
import { cloudBankAccountRepo } from './bankAccountRepo';
import { cloudPartnerRepo } from './partnerRepo';
import { cloudRuleRepo } from './ruleRepo';
import { cloudLogRepo } from './logRepo';

const COMPANIES_COL = 'companies';
const ALLOWED_USERS_COL = 'allowedUsers';

/** Firebase Spark (Free Tier) Cloud Firestore storage cap: 1 GiB = 1,024 MiB */
export const FIREBASE_SPARK_LIMIT_BYTES = 1024 * 1024 * 1024;
export const FIRESTORE_DOC_METADATA_OVERHEAD_BYTES = 64;

/**
 * Average payload bytes per document type (UTF-8 JSON fields + Firestore index/field keys)
 * plus ~64 bytes document metadata overhead, used for fast Tab 1 estimation via getCountFromServer.
 */
const AVG_DOC_BYTES = {
  bankAccount: 520 + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES,
  partner: 360 + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES,
  mappingRule: 220 + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES,
  reconciliationLog: 240 + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES,
  allowedUser: 220 + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES,
} as const;

export interface CompanyCloudStats {
  company: Company;
  bankAccountsCount: number;
  partnersCount: number;
  mappingRulesCount: number;
  reconciliationLogsCount: number;
  totalDocsCount: number;
  estimatedBytes: number;
  /** True once Tab 2 has loaded actual subcollection documents and measured exact UTF-8 byte sizes */
  exactMeasured: boolean;
}

export interface FirebaseUsageOverview {
  fetchedAt: string;
  companies: CompanyCloudStats[];
  totalCompanies: number;
  totalBankAccounts: number;
  totalPartners: number;
  totalMappingRules: number;
  totalReconciliationLogs: number;
  /** Null if current user is not Admin and Firestore rules disallow listing /allowedUsers */
  allowedUsersCount: number | null;
  totalDocuments: number;
  estimatedTotalBytes: number;
  sparkLimitBytes: number;
  usagePercent: number;
}

export interface CompanyCloudDetails {
  companyId: string;
  fetchedAt: string;
  bankAccounts: BankAccount[];
  partners: Partner[];
  mappingRules: MappingRule[];
  reconciliationLogs: ReconciliationLog[];
  measuredBytes: {
    bankAccounts: number;
    partners: number;
    mappingRules: number;
    reconciliationLogs: number;
    total: number;
  };
}

// Session-scoped in-memory cache so reopening FirebaseDataModal in the same session does not re-query Firestore
let cachedOverview: FirebaseUsageOverview | null = null;
const cachedCompanyDetails = new Map<string, CompanyCloudDetails>();

export function getCachedFirebaseOverview(): FirebaseUsageOverview | null {
  return cachedOverview;
}

export function setCachedFirebaseOverview(overview: FirebaseUsageOverview | null): void {
  cachedOverview = overview;
}

export function getCachedCompanyDetails(companyId: string): CompanyCloudDetails | null {
  return cachedCompanyDetails.get(companyId) ?? null;
}

export function setCachedCompanyDetails(companyId: string, details: CompanyCloudDetails): void {
  cachedCompanyDetails.set(companyId, details);
}

export function clearFirebaseStatsSessionCache(): void {
  cachedOverview = null;
  cachedCompanyDetails.clear();
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

/**
 * Estimates UTF-8 byte size of a Firestore document including ~64 bytes metadata overhead.
 */
export function estimateDocumentBytes(record: unknown): number {
  let serialized = '';
  try {
    serialized = JSON.stringify(record) || '';
  } catch {
    serialized = String(record ?? '');
  }
  const payloadBytes = utf8Encoder ? utf8Encoder.encode(serialized).length : serialized.length * 2;
  return payloadBytes + FIRESTORE_DOC_METADATA_OVERHEAD_BYTES;
}

export function estimateCollectionBytes(records: unknown[]): number {
  let total = 0;
  for (const r of records) {
    total += estimateDocumentBytes(r);
  }
  return total;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toLocaleString('vi-VN', { maximumFractionDigits: kb < 10 ? 2 : 1 })} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toLocaleString('vi-VN', { maximumFractionDigits: mb < 10 ? 2 : 1 })} MB`;
}

export function recalculateOverviewTotals(
  overview: FirebaseUsageOverview
): FirebaseUsageOverview {
  let totalBankAccounts = 0;
  let totalPartners = 0;
  let totalMappingRules = 0;
  let totalReconciliationLogs = 0;
  let companiesBytes = 0;

  for (const row of overview.companies) {
    totalBankAccounts += row.bankAccountsCount;
    totalPartners += row.partnersCount;
    totalMappingRules += row.mappingRulesCount;
    totalReconciliationLogs += row.reconciliationLogsCount;
    companiesBytes += row.estimatedBytes;
  }

  const allowedUsersBytes = (overview.allowedUsersCount ?? 0) * AVG_DOC_BYTES.allowedUser;
  const estimatedTotalBytes = companiesBytes + allowedUsersBytes;
  const totalDocuments =
    overview.companies.length +
    totalBankAccounts +
    totalPartners +
    totalMappingRules +
    totalReconciliationLogs +
    (overview.allowedUsersCount ?? 0);

  const usagePercent = Math.min(
    100,
    (estimatedTotalBytes / FIREBASE_SPARK_LIMIT_BYTES) * 100
  );

  return {
    ...overview,
    totalCompanies: overview.companies.length,
    totalBankAccounts,
    totalPartners,
    totalMappingRules,
    totalReconciliationLogs,
    totalDocuments,
    estimatedTotalBytes,
    sparkLimitBytes: FIREBASE_SPARK_LIMIT_BYTES,
    usagePercent,
  };
}

/**
 * Tab 1 Overview loader — Quota-optimized:
 * Uses `getCountFromServer` on each company's 4 subcollections (1 read unit per 1,000 index entries)
 * instead of downloading document contents, then estimates UTF-8 + metadata bytes.
 */
export async function fetchFirebaseUsageOverview(
  isAdmin: boolean
): Promise<FirebaseUsageOverview> {
  const db = requireFirestore();

  try {
    const [companiesSnap, allowedUsersCount] = await Promise.all([
      getDocs(query(collection(db, COMPANIES_COL), limit(500))),
      (async (): Promise<number | null> => {
        if (!isAdmin) return null;
        try {
          const agg = await getCountFromServer(collection(db, ALLOWED_USERS_COL));
          return agg.data().count;
        } catch {
          // Graceful fallback if user lacks admin list permission on /allowedUsers
          return null;
        }
      })(),
    ]);

    const companyDocs = companiesSnap.docs
      .map((d) => mapCompanyDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.tenVietTat.localeCompare(b.tenVietTat, 'vi'));

    const companyStatsList: CompanyCloudStats[] = await Promise.all(
      companyDocs.map(async (company) => {
        const cid = company.id;
        const [bAgg, pAgg, rAgg, lAgg] = await Promise.all([
          getCountFromServer(collection(db, COMPANIES_COL, cid, 'bankAccounts')),
          getCountFromServer(collection(db, COMPANIES_COL, cid, 'partners')),
          getCountFromServer(collection(db, COMPANIES_COL, cid, 'mappingRules')),
          getCountFromServer(collection(db, COMPANIES_COL, cid, 'reconciliationLogs')),
        ]);

        const bankAccountsCount = bAgg.data().count;
        const partnersCount = pAgg.data().count;
        const mappingRulesCount = rAgg.data().count;
        const reconciliationLogsCount = lAgg.data().count;

        const companyDocBytes = estimateDocumentBytes(company);
        const estimatedBytes =
          companyDocBytes +
          bankAccountsCount * AVG_DOC_BYTES.bankAccount +
          partnersCount * AVG_DOC_BYTES.partner +
          mappingRulesCount * AVG_DOC_BYTES.mappingRule +
          reconciliationLogsCount * AVG_DOC_BYTES.reconciliationLog;

        return {
          company,
          bankAccountsCount,
          partnersCount,
          mappingRulesCount,
          reconciliationLogsCount,
          totalDocsCount:
            1 +
            bankAccountsCount +
            partnersCount +
            mappingRulesCount +
            reconciliationLogsCount,
          estimatedBytes,
          exactMeasured: false,
        };
      })
    );

    const overview = recalculateOverviewTotals({
      fetchedAt: new Date().toISOString(),
      companies: companyStatsList,
      totalCompanies: companyStatsList.length,
      totalBankAccounts: 0,
      totalPartners: 0,
      totalMappingRules: 0,
      totalReconciliationLogs: 0,
      allowedUsersCount,
      totalDocuments: 0,
      estimatedTotalBytes: 0,
      sparkLimitBytes: FIREBASE_SPARK_LIMIT_BYTES,
      usagePercent: 0,
    });

    setCachedFirebaseOverview(overview);
    return overview;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
  }
}

/**
 * Tab 2 Detail loader — Loads the 4 subcollections of ONLY the selected company on demand
 * and computes exact UTF-8 byte sizes (+ 64 bytes/doc metadata overhead).
 */
export async function fetchCompanyCloudDetails(
  companyId: string,
  companyDoc?: Company
): Promise<CompanyCloudDetails> {
  const safeCid = ensureValidDocId(companyId);

  const [bankAccounts, partners, mappingRules, reconciliationLogs] = await Promise.all([
    cloudBankAccountRepo.listByCompany(safeCid),
    cloudPartnerRepo.listByCompany(safeCid),
    cloudRuleRepo.listByCompany(safeCid),
    cloudLogRepo.listByCompany(safeCid),
  ]);

  const bankBytes = estimateCollectionBytes(bankAccounts);
  const partnerBytes = estimateCollectionBytes(partners);
  const ruleBytes = estimateCollectionBytes(mappingRules);
  const logBytes = estimateCollectionBytes(reconciliationLogs);
  const companySelfBytes = companyDoc ? estimateDocumentBytes(companyDoc) : 320;

  const details: CompanyCloudDetails = {
    companyId: safeCid,
    fetchedAt: new Date().toISOString(),
    bankAccounts,
    partners,
    mappingRules,
    reconciliationLogs,
    measuredBytes: {
      bankAccounts: bankBytes,
      partners: partnerBytes,
      mappingRules: ruleBytes,
      reconciliationLogs: logBytes,
      total: companySelfBytes + bankBytes + partnerBytes + ruleBytes + logBytes,
    },
  };

  setCachedCompanyDetails(safeCid, details);

  // Refine Tab 1 cached row with exact measured UTF-8 byte size if overview is already cached
  if (cachedOverview) {
    const nextCompanies = cachedOverview.companies.map((c) =>
      c.company.id === safeCid
        ? {
            ...c,
            bankAccountsCount: bankAccounts.length,
            partnersCount: partners.length,
            mappingRulesCount: mappingRules.length,
            reconciliationLogsCount: reconciliationLogs.length,
            totalDocsCount:
              1 +
              bankAccounts.length +
              partners.length +
              mappingRules.length +
              reconciliationLogs.length,
            estimatedBytes: details.measuredBytes.total,
            exactMeasured: true,
          }
        : c
    );
    setCachedFirebaseOverview(
      recalculateOverviewTotals({
        ...cachedOverview,
        companies: nextCompanies,
      })
    );
  }

  return details;
}

/**
 * Safe batch deletion (chunked max 450 ops/batch via commitBatchOperations) for Partners.
 */
export async function deleteCloudPartnersBatch(
  companyId: string,
  partnerIds: string[]
): Promise<number> {
  if (partnerIds.length === 0) return 0;
  const db = requireFirestore();
  const safeCid = ensureValidDocId(companyId);
  const uniqueIds = Array.from(new Set(partnerIds.map((id) => ensureValidDocId(id))));
  const path = `${COMPANIES_COL}/${safeCid}/partners`;

  try {
    const ops: BatchOp[] = uniqueIds.map((id) => ({
      type: 'delete',
      ref: doc(db, COMPANIES_COL, safeCid, 'partners', id),
    }));
    await commitBatchOperations(db, ops);
    for (const id of uniqueIds) {
      partnerCompanyCache.delete(id);
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Safe batch deletion (chunked max 450 ops/batch via commitBatchOperations) for MappingRules.
 */
export async function deleteCloudRulesBatch(
  companyId: string,
  ruleIds: string[]
): Promise<number> {
  if (ruleIds.length === 0) return 0;
  const db = requireFirestore();
  const safeCid = ensureValidDocId(companyId);
  const uniqueIds = Array.from(new Set(ruleIds.map((id) => ensureValidDocId(id))));
  const path = `${COMPANIES_COL}/${safeCid}/mappingRules`;

  try {
    const ops: BatchOp[] = uniqueIds.map((id) => ({
      type: 'delete',
      ref: doc(db, COMPANIES_COL, safeCid, 'mappingRules', id),
    }));
    await commitBatchOperations(db, ops);
    for (const id of uniqueIds) {
      ruleCompanyCache.delete(id);
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Safe batch deletion (chunked max 450 ops/batch via commitBatchOperations) for ReconciliationLogs.
 */
export async function deleteCloudLogsBatch(
  companyId: string,
  logIds: string[]
): Promise<number> {
  if (logIds.length === 0) return 0;
  const db = requireFirestore();
  const safeCid = ensureValidDocId(companyId);
  const uniqueIds = Array.from(new Set(logIds.map((id) => ensureValidDocId(id))));
  const path = `${COMPANIES_COL}/${safeCid}/reconciliationLogs`;

  try {
    const ops: BatchOp[] = uniqueIds.map((id) => ({
      type: 'delete',
      ref: doc(db, COMPANIES_COL, safeCid, 'reconciliationLogs', id),
    }));
    await commitBatchOperations(db, ops);
    for (const id of uniqueIds) {
      logCompanyCache.delete(id);
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Cleans up older ReconciliationLogs for a company, keeping `keepLatestCount` newest logs
 * (0 = delete all logs). Uses chunked writeBatch (max 450 ops/batch).
 */
export async function cleanupCompanyCloudLogs(
  companyId: string,
  keepLatestCount: number
): Promise<{ deletedCount: number; remainingCount: number }> {
  const safeCid = ensureValidDocId(companyId);
  const logs = await cloudLogRepo.listByCompany(safeCid);
  // listByCompany already sorts newest-first (createdAt descending)
  const keepCount = Math.max(0, Math.trunc(keepLatestCount));
  const toDelete = logs.slice(keepCount);
  if (toDelete.length === 0) {
    return { deletedCount: 0, remainingCount: logs.length };
  }
  const deletedCount = await deleteCloudLogsBatch(
    safeCid,
    toDelete.map((l) => l.id)
  );
  return {
    deletedCount,
    remainingCount: Math.max(0, logs.length - deletedCount),
  };
}
