import type { BackupPayload } from '../../types';
import { db, markBackupCompleted } from './db';

export interface RestoreResult {
  companies: number;
  bankAccounts: number;
  partners: number;
  mappingRules: number;
  reconciliationLogs: number;
}

export const backupService = {
  async exportBackup(companyId?: string): Promise<BackupPayload> {
    if (companyId) {
      const company = await db.companies.get(companyId);
      if (!company) throw new Error('Không tìm thấy công ty để sao lưu.');
      const [bankAccounts, partners, mappingRules, reconciliationLogs] = await Promise.all([
        db.bankAccounts.where('companyId').equals(companyId).toArray(),
        db.partners.where('companyId').equals(companyId).toArray(),
        db.mappingRules.where('companyId').equals(companyId).toArray(),
        db.reconciliationLogs.where('companyId').equals(companyId).toArray(),
      ]);

      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        scope: 'SINGLE_COMPANY',
        companies: [company],
        bankAccounts,
        partners,
        mappingRules,
        reconciliationLogs,
      };
    }

    const [companies, bankAccounts, partners, mappingRules, reconciliationLogs] = await Promise.all([
      db.companies.toArray(),
      db.bankAccounts.toArray(),
      db.partners.toArray(),
      db.mappingRules.toArray(),
      db.reconciliationLogs.toArray(),
    ]);

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      scope: 'ALL',
      companies,
      bankAccounts,
      partners,
      mappingRules,
      reconciliationLogs,
    };
  },

  downloadBackupJson(payload: BackupPayload, filePrefix = 'SaoLuu_SoNganHang'): void {
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
      d.getDate()
    ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(
      2,
      '0'
    )}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filePrefix}_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    markBackupCompleted();
  },

  validatePayload(raw: unknown): BackupPayload {
    if (!raw || typeof raw !== 'object') {
      throw new Error('File sao lưu JSON không hợp lệ.');
    }
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.companies)) {
      throw new Error('File sao lưu thiếu danh sách công ty (companies).');
    }
    return {
      version: Number(obj.version) || 1,
      exportedAt: String(obj.exportedAt || new Date().toISOString()),
      scope: obj.scope === 'SINGLE_COMPANY' ? 'SINGLE_COMPANY' : 'ALL',
      companies: obj.companies,
      bankAccounts: Array.isArray(obj.bankAccounts) ? obj.bankAccounts : [],
      partners: Array.isArray(obj.partners) ? obj.partners : [],
      mappingRules: Array.isArray(obj.mappingRules) ? obj.mappingRules : [],
      reconciliationLogs: Array.isArray(obj.reconciliationLogs) ? obj.reconciliationLogs : [],
    };
  },

  async restoreBackup(
    payload: BackupPayload,
    mode: 'MERGE' | 'OVERWRITE'
  ): Promise<RestoreResult> {
    await db.transaction(
      'rw',
      [db.companies, db.bankAccounts, db.partners, db.mappingRules, db.reconciliationLogs],
      async () => {
        if (mode === 'OVERWRITE') {
          if (payload.scope === 'SINGLE_COMPANY' && payload.companies.length === 1) {
            const targetId = payload.companies[0].id;
            const targetMst = payload.companies[0].mst;
            const byMst = await db.companies.where('mst').equals(targetMst).first();
            const idsToClean = new Set<string>([targetId]);
            if (byMst) idsToClean.add(byMst.id);

            for (const cid of idsToClean) {
              await db.bankAccounts.where('companyId').equals(cid).delete();
              await db.partners.where('companyId').equals(cid).delete();
              await db.mappingRules.where('companyId').equals(cid).delete();
              await db.reconciliationLogs.where('companyId').equals(cid).delete();
              await db.companies.delete(cid);
            }
          } else {
            await db.reconciliationLogs.clear();
            await db.mappingRules.clear();
            await db.partners.clear();
            await db.bankAccounts.clear();
            await db.companies.clear();
          }
        }

        // In MERGE mode, handle MST uniqueness cleanly by remapping existing company ID if same MST exists
        const companyIdRemap = new Map<string, string>();
        for (const comp of payload.companies) {
          const existingByMst = await db.companies.where('mst').equals(comp.mst).first();
          if (existingByMst && existingByMst.id !== comp.id) {
            companyIdRemap.set(comp.id, existingByMst.id);
            await db.companies.put({ ...comp, id: existingByMst.id });
          } else {
            await db.companies.put(comp);
          }
        }

        const remap = (cid: string) => companyIdRemap.get(cid) ?? cid;

        if (payload.bankAccounts.length > 0) {
          await db.bankAccounts.bulkPut(
            payload.bankAccounts.map((b) => ({ ...b, companyId: remap(b.companyId) }))
          );
        }
        if (payload.partners.length > 0) {
          await db.partners.bulkPut(
            payload.partners.map((p) => ({ ...p, companyId: remap(p.companyId) }))
          );
        }
        if (payload.mappingRules.length > 0) {
          await db.mappingRules.bulkPut(
            payload.mappingRules.map((r) => ({ ...r, companyId: remap(r.companyId) }))
          );
        }
        if (payload.reconciliationLogs.length > 0) {
          await db.reconciliationLogs.bulkPut(
            payload.reconciliationLogs.map((l) => ({ ...l, companyId: remap(l.companyId) }))
          );
        }
      }
    );

    markBackupCompleted();

    return {
      companies: payload.companies.length,
      bankAccounts: payload.bankAccounts.length,
      partners: payload.partners.length,
      mappingRules: payload.mappingRules.length,
      reconciliationLogs: payload.reconciliationLogs.length,
    };
  },

  async getStats() {
    const [companies, bankAccounts, partners, mappingRules, reconciliationLogs] = await Promise.all([
      db.companies.count(),
      db.bankAccounts.count(),
      db.partners.count(),
      db.mappingRules.count(),
      db.reconciliationLogs.count(),
    ]);
    return { companies, bankAccounts, partners, mappingRules, reconciliationLogs };
  },
};
