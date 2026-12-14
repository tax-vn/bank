import type { Partner, PartnerType } from '../../types';
import { db, generateId, recordLocalMutation } from './db';

export interface PartnerInput {
  companyId: string;
  maDoiTuong: string;
  mst: string;
  tenDoiTuong: string;
  loai: PartnerType;
  diaChi: string;
  dienThoai?: string;
  nhomKhNcc?: string;
}

export interface IPartnerRepo {
  listByCompany(companyId: string): Promise<Partner[]>;
  countByCompany(companyId: string): Promise<number>;
  upsertPartner(input: PartnerInput): Promise<Partner>;
  bulkUpsert(companyId: string, items: Omit<PartnerInput, 'companyId'>[]): Promise<number>;
  replaceAll(companyId: string, items: Omit<PartnerInput, 'companyId'>[]): Promise<number>;
  deleteById(id: string): Promise<void>;
}

export const partnerRepo: IPartnerRepo = {
  async listByCompany(companyId) {
    const list = await db.partners.where('companyId').equals(companyId).toArray();
    return list.sort((a, b) => a.maDoiTuong.localeCompare(b.maDoiTuong, 'vi'));
  },

  async countByCompany(companyId) {
    return db.partners.where('companyId').equals(companyId).count();
  },

  async upsertPartner(input) {
    const cleanCode = String(input.maDoiTuong).trim();
    const cleanMst = String(input.mst || '').trim();
    const existing = await db.partners
      .where('[companyId+maDoiTuong]')
      .equals([input.companyId, cleanCode])
      .first();

    const now = new Date().toISOString();
    const record: Partner = {
      id: existing?.id ?? generateId(),
      companyId: input.companyId,
      maDoiTuong: cleanCode,
      mst: cleanMst,
      tenDoiTuong: input.tenDoiTuong.trim(),
      loai: input.loai,
      diaChi: (input.diaChi || '').trim(),
      dienThoai: (input.dienThoai || '').trim(),
      nhomKhNcc: (input.nhomKhNcc || '').trim(),
      updatedAt: now,
    };
    await db.partners.put(record);
    recordLocalMutation(1);
    return record;
  },

  async bulkUpsert(companyId, items) {
    const now = new Date().toISOString();
    let count = 0;

    await db.transaction('rw', db.partners, async () => {
      const existingList = await db.partners.where('companyId').equals(companyId).toArray();
      const existingByCode = new Map<string, Partner>();
      for (const p of existingList) {
        existingByCode.set(p.maDoiTuong.toUpperCase(), p);
      }

      const deduped = new Map<string, Partner>();
      for (const item of items) {
        const cleanCode = String(item.maDoiTuong || '').trim();
        if (!cleanCode) continue;
        const key = cleanCode.toUpperCase();
        const prev = deduped.get(key) ?? existingByCode.get(key);
        deduped.set(key, {
          id: prev?.id ?? generateId(),
          companyId,
          maDoiTuong: cleanCode,
          mst: String(item.mst || '').trim(),
          tenDoiTuong: String(item.tenDoiTuong || '').trim(),
          loai: item.loai || 'KH_NCC',
          diaChi: String(item.diaChi || '').trim(),
          dienThoai: String(item.dienThoai || '').trim(),
          nhomKhNcc: String(item.nhomKhNcc || '').trim(),
          updatedAt: now,
        });
      }

      const toPut = Array.from(deduped.values());
      if (toPut.length > 0) {
        await db.partners.bulkPut(toPut);
      }
      count = toPut.length;
    });

    if (count > 0) recordLocalMutation(2);
    return count;
  },

  async replaceAll(companyId, items) {
    const now = new Date().toISOString();
    let count = 0;

    await db.transaction('rw', db.partners, async () => {
      await db.partners.where('companyId').equals(companyId).delete();
      const deduped = new Map<string, Partner>();
      for (const item of items) {
        const cleanCode = String(item.maDoiTuong || '').trim();
        if (!cleanCode) continue;
        deduped.set(cleanCode.toUpperCase(), {
          id: generateId(),
          companyId,
          maDoiTuong: cleanCode,
          mst: String(item.mst || '').trim(),
          tenDoiTuong: String(item.tenDoiTuong || '').trim(),
          loai: item.loai || 'KH_NCC',
          diaChi: String(item.diaChi || '').trim(),
          dienThoai: String(item.dienThoai || '').trim(),
          nhomKhNcc: String(item.nhomKhNcc || '').trim(),
          updatedAt: now,
        });
      }
      const toPut = Array.from(deduped.values());
      if (toPut.length > 0) {
        await db.partners.bulkPut(toPut);
      }
      count = toPut.length;
    });

    recordLocalMutation(3);
    return count;
  },

  async deleteById(id) {
    await db.partners.delete(id);
    recordLocalMutation(1);
  },
};
