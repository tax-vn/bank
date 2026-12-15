import {
  Timestamp,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type UpdateData,
} from 'firebase/firestore';
import type { AccountingRegime, ColumnMappingConfig, PartnerType, RuleMatchType } from '../../../types';
import { generateId } from '../local/db';

export const MAX_BATCH_OPS = 450;

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function ensureValidDocId(rawId?: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return generateId();
}

export function clipString(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

export function sanitizeRegime(val: unknown): AccountingRegime {
  if (val === 'TT200' || val === 'TT133' || val === 'TT99') return val;
  return 'TT99';
}

export function sanitizePartnerType(val: unknown): PartnerType {
  if (val === 'KH' || val === 'NCC' || val === 'KH_NCC') return val;
  return 'KH_NCC';
}

export function sanitizeRuleMatchType(val: unknown): RuleMatchType {
  return val === 'COUNTERPARTY_STK' ? 'COUNTERPARTY_STK' : 'KEYWORD';
}

export function sanitizeColumnMappingConfig(
  cfg?: ColumnMappingConfig
): ColumnMappingConfig | undefined {
  if (!cfg || typeof cfg !== 'object') return undefined;
  const cleanMap: Record<string, number> = {};
  if (cfg.columnMap && typeof cfg.columnMap === 'object') {
    for (const [k, v] of Object.entries(cfg.columnMap)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 500) {
        cleanMap[k.slice(0, 40)] = Math.trunc(v);
      }
    }
  }
  const result: ColumnMappingConfig = {
    headerRowIndex: Math.max(0, Math.min(1000, Math.trunc(Number(cfg.headerRowIndex) || 0))),
    columnMap: cleanMap,
  };
  if (cfg.detectedBankCode) {
    result.detectedBankCode = clipString(cfg.detectedBankCode, 40);
  }
  if (cfg.detectedBankName) {
    result.detectedBankName = clipString(cfg.detectedBankName, 120);
  }
  return result;
}

export function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference };

/**
 * Commits an arbitrary number of Firestore write/update/delete operations
 * safely chunked into batches of max 450 operations (below Firestore's 500-op hard limit).
 */
export async function commitBatchOperations(db: Firestore, ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set') {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data as UpdateData<Record<string, unknown>>);
      } else {
        batch.delete(op.ref);
      }
    }
    await batch.commit();
  }
}

// Lightweight in-memory parent lookup caches so callers omitting optional companyId still work seamlessly
export const bankAccountCompanyCache = new Map<string, string>();
export const partnerCompanyCache = new Map<string, string>();
export const ruleCompanyCache = new Map<string, string>();
export const logCompanyCache = new Map<string, string>();

export function clearCloudLookupCaches(): void {
  bankAccountCompanyCache.clear();
  partnerCompanyCache.clear();
  ruleCompanyCache.clear();
  logCompanyCache.clear();
}
