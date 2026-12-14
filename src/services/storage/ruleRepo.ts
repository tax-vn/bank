import type { MappingRule, RuleMatchType } from '../../types';
import { db, generateId, recordLocalMutation } from './db';

export interface MappingRuleInput {
  companyId: string;
  pattern: string;
  matchType: RuleMatchType;
  maDoiTuong: string;
  tkNoGoiY?: string;
  tkCoGoiY?: string;
}

export interface IRuleRepo {
  listByCompany(companyId: string): Promise<MappingRule[]>;
  upsertRule(input: MappingRuleInput): Promise<MappingRule>;
  bulkUpsertRules(
    companyId: string,
    items: Omit<MappingRuleInput, 'companyId'>[]
  ): Promise<number>;
  deleteById(id: string): Promise<void>;
}

export const ruleRepo: IRuleRepo = {
  async listByCompany(companyId) {
    const items = await db.mappingRules.where('companyId').equals(companyId).toArray();
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async upsertRule(input) {
    const cleanPattern = input.pattern.trim().toUpperCase();
    const existing = await db.mappingRules
      .where('[companyId+pattern]')
      .equals([input.companyId, cleanPattern])
      .first();

    const record: MappingRule = {
      id: existing?.id ?? generateId(),
      companyId: input.companyId,
      pattern: cleanPattern,
      matchType: input.matchType,
      maDoiTuong: input.maDoiTuong.trim(),
      tkNoGoiY: input.tkNoGoiY?.trim() || '',
      tkCoGoiY: input.tkCoGoiY?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    await db.mappingRules.put(record);
    recordLocalMutation(1);
    return record;
  },

  async bulkUpsertRules(companyId, items) {
    const now = new Date().toISOString();
    let saved = 0;

    await db.transaction('rw', db.mappingRules, async () => {
      const existing = await db.mappingRules.where('companyId').equals(companyId).toArray();
      const mapByPattern = new Map<string, MappingRule>();
      for (const r of existing) {
        mapByPattern.set(r.pattern.toUpperCase(), r);
      }

      const batch = new Map<string, MappingRule>();
      for (const item of items) {
        const pat = item.pattern.trim().toUpperCase();
        if (!pat || !item.maDoiTuong.trim()) continue;
        const prev = batch.get(pat) ?? mapByPattern.get(pat);
        batch.set(pat, {
          id: prev?.id ?? generateId(),
          companyId,
          pattern: pat,
          matchType: item.matchType,
          maDoiTuong: item.maDoiTuong.trim(),
          tkNoGoiY: item.tkNoGoiY?.trim() || prev?.tkNoGoiY || '',
          tkCoGoiY: item.tkCoGoiY?.trim() || prev?.tkCoGoiY || '',
          updatedAt: now,
        });
      }

      const records = Array.from(batch.values());
      if (records.length > 0) {
        await db.mappingRules.bulkPut(records);
      }
      saved = records.length;
    });

    if (saved > 0) recordLocalMutation(2);
    return saved;
  },

  async deleteById(id) {
    await db.mappingRules.delete(id);
    recordLocalMutation(1);
  },
};
