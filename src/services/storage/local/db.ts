import Dexie, { type Table } from 'dexie';
import type {
  Company,
  BankAccount,
  Partner,
  MappingRule,
  ReconciliationLog,
} from '../../../types';

export class KeToanDoiChieuDB extends Dexie {
  companies!: Table<Company, string>;
  bankAccounts!: Table<BankAccount, string>;
  partners!: Table<Partner, string>;
  mappingRules!: Table<MappingRule, string>;
  reconciliationLogs!: Table<ReconciliationLog, string>;

  constructor() {
    super('KeToanDoiChieuDB');

    this.version(1).stores({
      companies: 'id, &mst, tenVietTat, tenCongTy, cheDoKeToan, createdAt, updatedAt',
      bankAccounts: 'id, companyId, [companyId+soTaiKhoan], tenNganHang',
      partners:
        'id, companyId, [companyId+maDoiTuong], [companyId+mst], tenDoiTuong, loai, diaChi, updatedAt',
      mappingRules:
        'id, companyId, [companyId+pattern], matchType, maDoiTuong, tkNoGoiY, tkCoGoiY, updatedAt',
      reconciliationLogs:
        'id, companyId, bankAccountId, kyDoiChieu, soDuDauKy, soDuCuoiKy, tongDong, tyLeKhop, createdAt',
    });
  }
}

export const db = new KeToanDoiChieuDB();

const CHANGE_COUNTER_KEY = 'snh_unsaved_backup_changes';
const LAST_BACKUP_KEY = 'snh_last_backup_at';

export function recordLocalMutation(weight = 1): number {
  try {
    const current = Number(localStorage.getItem(CHANGE_COUNTER_KEY) || '0');
    const next = current + weight;
    localStorage.setItem(CHANGE_COUNTER_KEY, String(next));
    window.dispatchEvent(new CustomEvent('snh-mutation-count', { detail: next }));
    return next;
  } catch {
    return 0;
  }
}

export function getUnsavedBackupChanges(): number {
  try {
    return Number(localStorage.getItem(CHANGE_COUNTER_KEY) || '0');
  } catch {
    return 0;
  }
}

export function getLastBackupTimestamp(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function markBackupCompleted(): void {
  try {
    localStorage.setItem(CHANGE_COUNTER_KEY, '0');
    localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
    window.dispatchEvent(new CustomEvent('snh-mutation-count', { detail: 0 }));
  } catch {
    // ignore storage quota errors
  }
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
