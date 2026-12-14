import type { Company, AccountingRegime } from '../../types';
import { db, generateId, recordLocalMutation } from './db';

export interface CompanyInput {
  mst: string;
  tenCongTy: string;
  tenVietTat: string;
  cheDoKeToan: AccountingRegime;
}

export interface ICompanyRepo {
  list(): Promise<Company[]>;
  getById(id: string): Promise<Company | undefined>;
  getByMst(mst: string): Promise<Company | undefined>;
  create(input: CompanyInput): Promise<Company>;
  update(id: string, patch: Partial<CompanyInput>): Promise<Company>;
  removeCascade(id: string): Promise<void>;
}

export const companyRepo: ICompanyRepo = {
  async list() {
    const items = await db.companies.toArray();
    return items.sort((a, b) => a.tenVietTat.localeCompare(b.tenVietTat, 'vi'));
  },

  async getById(id) {
    return db.companies.get(id);
  },

  async getByMst(mst) {
    return db.companies.where('mst').equals(mst.trim()).first();
  },

  async create(input) {
    const cleanMst = String(input.mst).trim();
    const existing = await db.companies.where('mst').equals(cleanMst).first();
    if (existing) {
      throw new Error(`Mã số thuế "${cleanMst}" đã tồn tại (${existing.tenVietTat}).`);
    }
    const now = new Date().toISOString();
    const company: Company = {
      id: generateId(),
      mst: cleanMst,
      tenCongTy: input.tenCongTy.trim(),
      tenVietTat: input.tenVietTat.trim().toUpperCase(),
      cheDoKeToan: input.cheDoKeToan,
      createdAt: now,
      updatedAt: now,
    };
    await db.companies.add(company);
    recordLocalMutation(2);
    return company;
  },

  async update(id, patch) {
    const current = await db.companies.get(id);
    if (!current) throw new Error('Không tìm thấy hồ sơ công ty.');
    const nextMst = patch.mst !== undefined ? String(patch.mst).trim() : current.mst;
    if (nextMst !== current.mst) {
      const dup = await db.companies.where('mst').equals(nextMst).first();
      if (dup && dup.id !== id) {
        throw new Error(`Mã số thuế "${nextMst}" đã được sử dụng cho công ty khác.`);
      }
    }
    const updated: Company = {
      ...current,
      mst: nextMst,
      tenCongTy: patch.tenCongTy !== undefined ? patch.tenCongTy.trim() : current.tenCongTy,
      tenVietTat:
        patch.tenVietTat !== undefined
          ? patch.tenVietTat.trim().toUpperCase()
          : current.tenVietTat,
      cheDoKeToan: patch.cheDoKeToan ?? current.cheDoKeToan,
      updatedAt: new Date().toISOString(),
    };
    await db.companies.put(updated);
    recordLocalMutation(1);
    return updated;
  },

  async removeCascade(id) {
    await db.transaction(
      'rw',
      [db.companies, db.bankAccounts, db.partners, db.mappingRules, db.reconciliationLogs],
      async () => {
        await db.bankAccounts.where('companyId').equals(id).delete();
        await db.partners.where('companyId').equals(id).delete();
        await db.mappingRules.where('companyId').equals(id).delete();
        await db.reconciliationLogs.where('companyId').equals(id).delete();
        await db.companies.delete(id);
      }
    );
    recordLocalMutation(3);
  },
};
