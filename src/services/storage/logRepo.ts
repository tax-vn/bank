import type { ReconciliationLog } from '../../types';
import { db, generateId, recordLocalMutation } from './db';

export interface ReconciliationLogInput {
  companyId: string;
  bankAccountId: string;
  kyDoiChieu: string;
  soDuDauKy: number;
  soDuCuoiKy: number;
  tongDong: number;
  tyLeKhop: number;
}

export interface ILogRepo {
  listByCompany(companyId: string): Promise<ReconciliationLog[]>;
  addLog(input: ReconciliationLogInput): Promise<ReconciliationLog>;
  deleteById(id: string): Promise<void>;
}

export const logRepo: ILogRepo = {
  async listByCompany(companyId) {
    const items = await db.reconciliationLogs.where('companyId').equals(companyId).toArray();
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async addLog(input) {
    const log: ReconciliationLog = {
      id: generateId(),
      companyId: input.companyId,
      bankAccountId: input.bankAccountId,
      kyDoiChieu: input.kyDoiChieu.trim(),
      soDuDauKy: input.soDuDauKy,
      soDuCuoiKy: input.soDuCuoiKy,
      tongDong: input.tongDong,
      tyLeKhop: input.tyLeKhop,
      createdAt: new Date().toISOString(),
    };
    await db.reconciliationLogs.add(log);
    recordLocalMutation(1);
    return log;
  },

  async deleteById(id) {
    await db.reconciliationLogs.delete(id);
    recordLocalMutation(1);
  },
};
