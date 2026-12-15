import type { ReconciliationLog } from '../../../types';
import type { ILogRepo } from '../interfaces';
import { db, generateId, recordLocalMutation } from './db';

export const localLogRepo: ILogRepo = {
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
