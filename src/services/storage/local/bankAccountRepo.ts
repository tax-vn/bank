import type { BankAccount } from '../../../types';
import type { IBankAccountRepo } from '../interfaces';
import { db, generateId, recordLocalMutation } from './db';

export const localBankAccountRepo: IBankAccountRepo = {
  async listByCompany(companyId) {
    const items = await db.bankAccounts.where('companyId').equals(companyId).toArray();
    return items.sort((a, b) => a.soTaiKhoan.localeCompare(b.soTaiKhoan));
  },

  async getById(id) {
    return db.bankAccounts.get(id);
  },

  async create(input) {
    const cleanStk = String(input.soTaiKhoan).trim();
    const existing = await db.bankAccounts
      .where('[companyId+soTaiKhoan]')
      .equals([input.companyId, cleanStk])
      .first();
    if (existing) {
      throw new Error(`Số tài khoản "${cleanStk}" đã tồn tại trong công ty này.`);
    }
    const now = new Date().toISOString();
    const account: BankAccount = {
      id: generateId(),
      companyId: input.companyId,
      soTaiKhoan: cleanStk,
      tenNganHang: input.tenNganHang.trim(),
      loaiTien: (input.loaiTien || 'VND').trim().toUpperCase(),
      tyGiaMacDinh: Number(input.tyGiaMacDinh) || 1,
      tienToBaoCo: (input.tienToBaoCo || 'NTT').trim().toUpperCase(),
      soTiepTheoBaoCo: Math.max(1, Number(input.soTiepTheoBaoCo) || 1),
      tienToBaoNo: (input.tienToBaoNo || 'UNC').trim().toUpperCase(),
      soTiepTheoBaoNo: Math.max(1, Number(input.soTiepTheoBaoNo) || 1),
      ...(input.soTiepTheoPhieuThu !== undefined
        ? { soTiepTheoPhieuThu: Math.max(1, Number(input.soTiepTheoPhieuThu) || 1) }
        : {}),
      ...(input.soTiepTheoPhieuChi !== undefined
        ? { soTiepTheoPhieuChi: Math.max(1, Number(input.soTiepTheoPhieuChi) || 1) }
        : {}),
      ...(input.soTiepTheoChuyenNoiBo !== undefined
        ? { soTiepTheoChuyenNoiBo: Math.max(1, Number(input.soTiepTheoChuyenNoiBo) || 1) }
        : {}),
      phuongThucThanhToanMacDinh:
        (input.phuongThucThanhToanMacDinh || 'Ủy nhiệm chi').trim(),
      columnMappingConfig: input.columnMappingConfig,
      createdAt: now,
      updatedAt: now,
    };
    await db.bankAccounts.add(account);
    recordLocalMutation(1);
    return account;
  },

  async update(id, patch) {
    const current = await db.bankAccounts.get(id);
    if (!current) throw new Error('Không tìm thấy tài khoản ngân hàng.');
    const nextStk =
      patch.soTaiKhoan !== undefined ? String(patch.soTaiKhoan).trim() : current.soTaiKhoan;
    if (nextStk !== current.soTaiKhoan) {
      const dup = await db.bankAccounts
        .where('[companyId+soTaiKhoan]')
        .equals([current.companyId, nextStk])
        .first();
      if (dup && dup.id !== id) {
        throw new Error(`Số tài khoản "${nextStk}" đã tồn tại trong công ty này.`);
      }
    }
    const updated: BankAccount = {
      ...current,
      soTaiKhoan: nextStk,
      tenNganHang: patch.tenNganHang !== undefined ? patch.tenNganHang.trim() : current.tenNganHang,
      loaiTien:
        patch.loaiTien !== undefined ? patch.loaiTien.trim().toUpperCase() : current.loaiTien,
      tyGiaMacDinh:
        patch.tyGiaMacDinh !== undefined ? Number(patch.tyGiaMacDinh) || 1 : current.tyGiaMacDinh,
      tienToBaoCo:
        patch.tienToBaoCo !== undefined
          ? patch.tienToBaoCo.trim().toUpperCase()
          : current.tienToBaoCo,
      soTiepTheoBaoCo:
        patch.soTiepTheoBaoCo !== undefined
          ? Math.max(1, Number(patch.soTiepTheoBaoCo) || 1)
          : current.soTiepTheoBaoCo,
      tienToBaoNo:
        patch.tienToBaoNo !== undefined
          ? patch.tienToBaoNo.trim().toUpperCase()
          : current.tienToBaoNo,
      soTiepTheoBaoNo:
        patch.soTiepTheoBaoNo !== undefined
          ? Math.max(1, Number(patch.soTiepTheoBaoNo) || 1)
          : current.soTiepTheoBaoNo,
      ...(patch.soTiepTheoPhieuThu !== undefined
        ? { soTiepTheoPhieuThu: Math.max(1, Number(patch.soTiepTheoPhieuThu) || 1) }
        : current.soTiepTheoPhieuThu !== undefined
        ? { soTiepTheoPhieuThu: current.soTiepTheoPhieuThu }
        : {}),
      ...(patch.soTiepTheoPhieuChi !== undefined
        ? { soTiepTheoPhieuChi: Math.max(1, Number(patch.soTiepTheoPhieuChi) || 1) }
        : current.soTiepTheoPhieuChi !== undefined
        ? { soTiepTheoPhieuChi: current.soTiepTheoPhieuChi }
        : {}),
      ...(patch.soTiepTheoChuyenNoiBo !== undefined
        ? { soTiepTheoChuyenNoiBo: Math.max(1, Number(patch.soTiepTheoChuyenNoiBo) || 1) }
        : current.soTiepTheoChuyenNoiBo !== undefined
        ? { soTiepTheoChuyenNoiBo: current.soTiepTheoChuyenNoiBo }
        : {}),
      phuongThucThanhToanMacDinh:
        patch.phuongThucThanhToanMacDinh !== undefined
          ? patch.phuongThucThanhToanMacDinh.trim()
          : current.phuongThucThanhToanMacDinh,
      columnMappingConfig:
        patch.columnMappingConfig !== undefined
          ? patch.columnMappingConfig
          : current.columnMappingConfig,
      updatedAt: new Date().toISOString(),
    };
    await db.bankAccounts.put(updated);
    recordLocalMutation(1);
    return updated;
  },

  async updateColumnMapping(id, config) {
    await db.bankAccounts.update(id, {
      columnMappingConfig: config,
      updatedAt: new Date().toISOString(),
    });
    recordLocalMutation(1);
  },

  async updateVoucherCounters(id, soTiepTheoBaoCo, soTiepTheoBaoNo, _companyId, cashCounters) {
    const patch: Partial<BankAccount> = {
      soTiepTheoBaoCo,
      soTiepTheoBaoNo,
      updatedAt: new Date().toISOString(),
    };
    if (cashCounters?.soTiepTheoPhieuThu !== undefined) {
      patch.soTiepTheoPhieuThu = cashCounters.soTiepTheoPhieuThu;
    }
    if (cashCounters?.soTiepTheoPhieuChi !== undefined) {
      patch.soTiepTheoPhieuChi = cashCounters.soTiepTheoPhieuChi;
    }
    if (cashCounters?.soTiepTheoChuyenNoiBo !== undefined) {
      patch.soTiepTheoChuyenNoiBo = cashCounters.soTiepTheoChuyenNoiBo;
    }
    await db.bankAccounts.update(id, patch);
    recordLocalMutation(1);
  },

  async remove(id) {
    await db.bankAccounts.delete(id);
    recordLocalMutation(1);
  },
};
