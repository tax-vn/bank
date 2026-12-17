import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CreditCard,
  History,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AccountingRegime,
  BankAccount,
  Company,
  Partner,
  PartnerType,
  ReconciliationLog,
} from '../types';
import { useStorage } from '../contexts/StorageContext';
import { normalizeEmail } from '../services/firebase/allowedUsersRepo';
import { parsePartnerListFromRows, readExcelOrCsvFile } from '../utils/excelParsers';
import { formatCurrencyVN, removeDiacritics } from '../utils/normalizeVN';
import { buildAutoPartnerKeywordRules } from '../utils/partnerKeywordGenerator';

export type ManagerTab = 'COMPANIES' | 'BANK_ACCOUNTS' | 'PARTNERS' | 'LOGS';

interface CompanyManagerModalProps {
  isOpen: boolean;
  initialTab?: ManagerTab;
  startCreatingCompany?: boolean;
  companies: Company[];
  activeCompany: Company | null;
  onClose: () => void;
  onDataChanged: (selectCompanyId?: string) => Promise<void>;
}

export function CompanyManagerModal({
  isOpen,
  initialTab = 'COMPANIES',
  startCreatingCompany = false,
  companies,
  activeCompany,
  onClose,
  onDataChanged,
}: CompanyManagerModalProps) {
  const {
    storageMode,
    isAdmin,
    allowedUser,
    workspaceName,
    repos: { companyRepo, bankAccountRepo, partnerRepo, ruleRepo, logRepo },
  } = useStorage();
  const isCloud = storageMode === 'CLOUD';
  const currentEmail = normalizeEmail(allowedUser?.email || '');
  const [tab, setTab] = useState<ManagerTab>(initialTab);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Company form state
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [mst, setMst] = useState('');
  const [tenCongTy, setTenCongTy] = useState('');
  const [tenVietTat, setTenVietTat] = useState('');
  const [cheDoKeToan, setCheDoKeToan] = useState<AccountingRegime>('TT99');
  const [confirmDeleteCompId, setConfirmDeleteCompId] = useState<string | null>(null);

  // Bank account state
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [soTaiKhoan, setSoTaiKhoan] = useState('');
  const [tenNganHang, setTenNganHang] = useState('');
  const [loaiTien, setLoaiTien] = useState('VND');
  const [tyGiaMacDinh, setTyGiaMacDinh] = useState('1');
  const [tienToBaoCo, setTienToBaoCo] = useState('NTT');
  const [soTiepTheoBaoCo, setSoTiepTheoBaoCo] = useState('1');
  const [tienToBaoNo, setTienToBaoNo] = useState('UNC');
  const [soTiepTheoBaoNo, setSoTiepTheoBaoNo] = useState('1');
  const [phuongThucThanhToanMacDinh, setPhuongThucThanhToanMacDinh] = useState('Ủy nhiệm chi');

  // Partners state
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [importMode, setImportMode] = useState<'UPSERT' | 'REPLACE'>('UPSERT');
  const [autoGenKeywords, setAutoGenKeywords] = useState(true);
  const [generatingKeywords, setGeneratingKeywords] = useState(false);
  const [newPartnerCode, setNewPartnerCode] = useState('');
  const [newPartnerMst, setNewPartnerMst] = useState('');
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerType, setNewPartnerType] = useState<PartnerType>('KH');
  const [newPartnerAddress, setNewPartnerAddress] = useState('');
  const partnerFileRef = useRef<HTMLInputElement>(null);

  // Logs state
  const [logs, setLogs] = useState<ReconciliationLog[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setTab(startCreatingCompany ? 'COMPANIES' : initialTab);
    setError('');
    setNotice('');
    setConfirmDeleteCompId(null);
    const canEditActive =
      !activeCompany ||
      !isCloud ||
      isAdmin ||
      !activeCompany.createdBy ||
      activeCompany.createdBy === currentEmail;
    if (startCreatingCompany || !canEditActive) {
      resetCompanyForm();
    } else if (activeCompany) {
      loadCompanyForm(activeCompany);
    }
  }, [isOpen, initialTab, startCreatingCompany, activeCompany, isCloud, isAdmin, currentEmail]);

  useEffect(() => {
    if (!isOpen || !activeCompany) return;
    void refreshActiveCompanySubdata(activeCompany.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeCompany, storageMode]);

  const refreshActiveCompanySubdata = async (companyId: string) => {
    const [bks, pts, lgs] = await Promise.all([
      bankAccountRepo.listByCompany(companyId),
      partnerRepo.listByCompany(companyId),
      logRepo.listByCompany(companyId),
    ]);
    setBankAccounts(bks);
    setPartners(pts);
    setLogs(lgs);
  };

  const resetCompanyForm = () => {
    setEditingCompanyId(null);
    setMst('');
    setTenCongTy('');
    setTenVietTat('');
    setCheDoKeToan('TT99');
  };

  const loadCompanyForm = (c: Company) => {
    setEditingCompanyId(c.id);
    setMst(c.mst);
    setTenCongTy(c.tenCongTy);
    setTenVietTat(c.tenVietTat);
    setCheDoKeToan(c.cheDoKeToan);
  };

  const resetBankForm = () => {
    setEditingBankId(null);
    setSoTaiKhoan('');
    setTenNganHang('');
    setLoaiTien('VND');
    setTyGiaMacDinh('1');
    setTienToBaoCo('NTT');
    setSoTiepTheoBaoCo('1');
    setTienToBaoNo('UNC');
    setSoTiepTheoBaoNo('1');
    setPhuongThucThanhToanMacDinh('Ủy nhiệm chi');
  };

  const loadBankForm = (b: BankAccount) => {
    setEditingBankId(b.id);
    setSoTaiKhoan(b.soTaiKhoan);
    setTenNganHang(b.tenNganHang);
    setLoaiTien(b.loaiTien);
    setTyGiaMacDinh(String(b.tyGiaMacDinh));
    setTienToBaoCo(b.tienToBaoCo);
    setSoTiepTheoBaoCo(String(b.soTiepTheoBaoCo));
    setTienToBaoNo(b.tienToBaoNo);
    setSoTiepTheoBaoNo(String(b.soTiepTheoBaoNo));
    setPhuongThucThanhToanMacDinh(b.phuongThucThanhToanMacDinh);
  };

  const filteredPartners = useMemo(() => {
    const q = removeDiacritics(partnerQuery).toLowerCase().trim();
    if (!q) return partners;
    return partners.filter((p) =>
      removeDiacritics(`${p.maDoiTuong} ${p.mst} ${p.tenDoiTuong} ${p.diaChi}`)
        .toLowerCase()
        .includes(q)
    );
  }, [partners, partnerQuery]);

  if (!isOpen) return null;

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!mst.trim() || !tenCongTy.trim() || !tenVietTat.trim()) {
      setError('Vui lòng nhập đầy đủ MST, Tên viết tắt và Tên công ty.');
      return;
    }
    try {
      if (editingCompanyId) {
        await companyRepo.update(editingCompanyId, {
          mst,
          tenCongTy,
          tenVietTat,
          cheDoKeToan,
        });
        setNotice('Đã cập nhật hồ sơ công ty.');
        await onDataChanged(editingCompanyId);
      } else {
        const created = await companyRepo.create({
          mst,
          tenCongTy,
          tenVietTat,
          cheDoKeToan,
        });
        setNotice(`Đã thêm công ty ${created.tenVietTat} (${created.mst}).`);
        loadCompanyForm(created);
        await onDataChanged(created.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi lưu công ty.');
    }
  };

  const handleDeleteCompany = async (id: string) => {
    setError('');
    setNotice('');
    try {
      await companyRepo.removeCascade(id);
      setConfirmDeleteCompId(null);
      resetCompanyForm();
      setNotice(
        isCloud
          ? `Đã xóa công ty và toàn bộ dữ liệu liên quan khỏi ${workspaceName}.`
          : 'Đã xóa công ty và toàn bộ dữ liệu liên quan khỏi máy.'
      );
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xóa công ty.');
    }
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany) return;
    setError('');
    setNotice('');
    if (!soTaiKhoan.trim() || !tenNganHang.trim()) {
      setError('Vui lòng nhập Số tài khoản và Tên ngân hàng.');
      return;
    }
    try {
      const payload = {
        companyId: activeCompany.id,
        soTaiKhoan,
        tenNganHang,
        loaiTien,
        tyGiaMacDinh: Number(tyGiaMacDinh) || 1,
        tienToBaoCo,
        soTiepTheoBaoCo: Number(soTiepTheoBaoCo) || 1,
        tienToBaoNo,
        soTiepTheoBaoNo: Number(soTiepTheoBaoNo) || 1,
        phuongThucThanhToanMacDinh,
      };
      if (editingBankId) {
        await bankAccountRepo.update(editingBankId, payload, activeCompany.id);
        setNotice('Đã cập nhật tài khoản ngân hàng.');
      } else {
        await bankAccountRepo.create(payload);
        setNotice('Đã thêm tài khoản ngân hàng mới.');
      }
      resetBankForm();
      await refreshActiveCompanySubdata(activeCompany.id);
      await onDataChanged(activeCompany.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi lưu tài khoản ngân hàng.');
    }
  };

  const handleDeleteBankAccount = async (id: string) => {
    if (!activeCompany) return;
    await bankAccountRepo.remove(id, activeCompany.id);
    if (editingBankId === id) resetBankForm();
    await refreshActiveCompanySubdata(activeCompany.id);
    await onDataChanged(activeCompany.id);
    setNotice('Đã xóa tài khoản ngân hàng.');
  };

  const runAutoGeneratePartnerKeywords = async (
    company: Company,
    targetPartnerCodes?: string[]
  ): Promise<{ saved: number; partnersCovered: number; skippedExisting: number; skippedAmbiguous: number }> => {
    const [allPts, existingRules] = await Promise.all([
      partnerRepo.listByCompany(company.id),
      ruleRepo.listByCompany(company.id),
    ]);
    const generated = buildAutoPartnerKeywordRules({
      allPartners: allPts,
      targetPartnerCodes,
      existingRules,
      company,
    });
    let saved = 0;
    if (generated.newRules.length > 0) {
      saved = await ruleRepo.bulkUpsertRules(company.id, generated.newRules);
    }
    return {
      saved,
      partnersCovered: generated.partnersCoveredCount,
      skippedExisting: generated.skippedExistingCount,
      skippedAmbiguous: generated.skippedAmbiguousCount,
    };
  };

  const handleImportPartnerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeCompany) return;
    setError('');
    setNotice('');
    try {
      const raw = await readExcelOrCsvFile(file);
      const parsed = parsePartnerListFromRows(raw.rows);
      if (parsed.length === 0) {
        setError('Không tìm thấy dòng đối tượng hợp lệ trong file Excel.');
        return;
      }
      const count =
        importMode === 'REPLACE'
          ? await partnerRepo.replaceAll(activeCompany.id, parsed)
          : await partnerRepo.bulkUpsert(activeCompany.id, parsed);

      let keywordSummary = '';
      if (autoGenKeywords) {
        const kwRes = await runAutoGeneratePartnerKeywords(
          activeCompany,
          importMode === 'REPLACE' ? undefined : parsed.map((p) => p.maDoiTuong)
        );
        if (kwRes.saved > 0) {
          keywordSummary = ` Tự động tạo ${kwRes.saved} từ khóa nhận diện cho ${kwRes.partnersCovered} đối tượng${
            kwRes.skippedExisting > 0 ? ` (giữ nguyên ${kwRes.skippedExisting} từ khóa đã có)` : ''
          }.`;
        } else {
          keywordSummary = ' Bộ từ khóa đối chiếu của các đối tượng này đã đầy đủ.';
        }
      }

      await refreshActiveCompanySubdata(activeCompany.id);
      await onDataChanged(activeCompany.id);
      setNotice(
        (importMode === 'REPLACE'
          ? `Đã thay thế toàn bộ danh mục với ${count} đối tượng.`
          : `Đã cập nhật bổ sung (Upsert) ${count} đối tượng vào ${
              isCloud ? workspaceName : 'IndexedDB cục bộ'
            }.`) + keywordSummary
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi đọc file danh mục đối tượng.');
    } finally {
      if (partnerFileRef.current) partnerFileRef.current.value = '';
    }
  };

  const handleGenerateKeywordsForExistingPartners = async () => {
    if (!activeCompany || partners.length === 0) return;
    setGeneratingKeywords(true);
    setError('');
    setNotice('');
    try {
      const kwRes = await runAutoGeneratePartnerKeywords(activeCompany);
      await onDataChanged(activeCompany.id);
      if (kwRes.saved > 0) {
        setNotice(
          `Đã tự động tạo ${kwRes.saved} từ khóa nhận diện mới cho ${kwRes.partnersCovered} đối tượng KH/NCC${
            kwRes.skippedExisting > 0 ? ` (giữ nguyên ${kwRes.skippedExisting} từ khóa đã có` : ''
          }${
            kwRes.skippedAmbiguous > 0
              ? `${kwRes.skippedExisting > 0 ? ', ' : ' ('}bỏ qua ${kwRes.skippedAmbiguous} từ khóa trùng tên)`
              : kwRes.skippedExisting > 0
              ? ')'
              : ''
          }.`
        );
      } else {
        setNotice(
          `Không có từ khóa mới cần tạo thêm (${kwRes.skippedExisting} từ khóa đã tồn tại trong kho quy tắc).`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tự động tạo từ khóa cho danh mục.');
    } finally {
      setGeneratingKeywords(false);
    }
  };

  const handleAddSinglePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany) return;
    setError('');
    setNotice('');
    if (!newPartnerCode.trim() || !newPartnerName.trim()) {
      setError('Vui lòng nhập Mã đối tượng và Tên đối tượng.');
      return;
    }
    const savedPartner = await partnerRepo.upsertPartner({
      companyId: activeCompany.id,
      maDoiTuong: newPartnerCode,
      mst: newPartnerMst,
      tenDoiTuong: newPartnerName,
      loai: newPartnerType,
      diaChi: newPartnerAddress,
    });
    let kwNote = '';
    if (autoGenKeywords) {
      const kwRes = await runAutoGeneratePartnerKeywords(activeCompany, [savedPartner.maDoiTuong]);
      if (kwRes.saved > 0) {
        kwNote = ` và tự động tạo ${kwRes.saved} từ khóa đối chiếu`;
      }
    }
    setNewPartnerCode('');
    setNewPartnerMst('');
    setNewPartnerName('');
    setNewPartnerAddress('');
    await refreshActiveCompanySubdata(activeCompany.id);
    await onDataChanged(activeCompany.id);
    setNotice(`Đã lưu đối tượng vào danh mục công ty${kwNote}.`);
  };

  const handleDeletePartner = async (id: string) => {
    if (!activeCompany) return;
    await partnerRepo.deleteById(id, activeCompany.id);
    await refreshActiveCompanySubdata(activeCompany.id);
    await onDataChanged(activeCompany.id);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Quản trị Doanh nghiệp &amp; Danh mục ({isCloud ? `Online: ${workspaceName}` : 'Lưu tại máy'})
            </h2>
            {activeCompany && (
              <p className="text-xs text-slate-500 mt-0.5">
                Đang làm việc: <span className="font-medium text-slate-800">{activeCompany.tenVietTat}</span>
                {' · '}
                <span className="font-mono tabular-nums">{activeCompany.mst}</span>
                {' · '}
                Chế độ {activeCompany.cheDoKeToan}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-1 bg-slate-50/70">
          {[
            { id: 'COMPANIES' as const, label: `Hồ sơ Công ty (${companies.length})`, icon: Building2 },
            {
              id: 'BANK_ACCOUNTS' as const,
              label: `Tài khoản Ngân hàng (${bankAccounts.length})`,
              icon: CreditCard,
              disabled: !activeCompany,
            },
            {
              id: 'PARTNERS' as const,
              label: `Danh mục Đối tượng (${partners.length})`,
              icon: Users,
              disabled: !activeCompany,
            },
            {
              id: 'LOGS' as const,
              label: `Nhật ký Đối chiếu (${logs.length})`,
              icon: History,
              disabled: !activeCompany,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  setTab(item.id);
                  setError('');
                  setNotice('');
                }}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-700 text-blue-800 bg-white'
                    : item.disabled
                    ? 'border-transparent text-slate-300 cursor-not-allowed'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Alerts */}
        {(error || notice) && (
          <div className="px-6 pt-3">
            {error && (
              <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {error}
              </div>
            )}
            {notice && (
              <div className="px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                {notice}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'COMPANIES' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {editingCompanyId ? 'Cập nhật hồ sơ công ty' : 'Thêm công ty mới'}
                  </h3>
                  {editingCompanyId && (
                    <button
                      type="button"
                      onClick={resetCompanyForm}
                      className="text-xs text-blue-700 hover:underline flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tạo mới
                    </button>
                  )}
                </div>

                <form onSubmit={handleSaveCompany} className="space-y-3.5 border border-slate-200 rounded-lg p-4 bg-slate-50/40">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mã số thuế (duy nhất) *
                    </label>
                    <input
                      type="text"
                      value={mst}
                      onChange={(e) => setMst(e.target.value)}
                      placeholder="VD: 0109283746"
                      className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tên viết tắt *
                    </label>
                    <input
                      type="text"
                      value={tenVietTat}
                      onChange={(e) => setTenVietTat(e.target.value)}
                      placeholder="VD: VIETHUNG"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tên đầy đủ công ty *
                    </label>
                    <input
                      type="text"
                      value={tenCongTy}
                      onChange={(e) => setTenCongTy(e.target.value)}
                      placeholder="VD: Công ty TNHH Thiết Bị & Giải Pháp Việt Hưng"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Chế độ kế toán áp dụng
                    </label>
                    <div className="grid grid-cols-1 gap-1.5">
                      {(
                        [
                          {
                            id: 'TT99' as const,
                            title: 'Thông tư 99/2025/TT-BTC (Mới nhất)',
                            desc: 'TK 112 tiền gửi KKH · Phí 6427 · Lương 334 · Phí/Lệ phí 3339',
                          },
                          {
                            id: 'TT200' as const,
                            title: 'Thông tư 200/2014/TT-BTC',
                            desc: 'Phí NH 6427 · Lương 3341 · Thuế/Phí khác 3338',
                          },
                          {
                            id: 'TT133' as const,
                            title: 'Thông tư 133/2016/TT-BTC (DNNVV)',
                            desc: 'Phí NH 6422 · Lương 334 · Thuế/Phí khác 3338',
                          },
                        ] as const
                      ).map((regime) => (
                        <button
                          key={regime.id}
                          type="button"
                          onClick={() => setCheDoKeToan(regime.id)}
                          className={`px-3 py-2 text-left rounded-md border transition-colors ${
                            cheDoKeToan === regime.id
                              ? 'border-blue-700 bg-blue-50 text-blue-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="text-xs font-semibold">{regime.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{regime.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full h-9 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
                  >
                    {editingCompanyId ? 'Lưu cập nhật công ty' : 'Tạo hồ sơ công ty'}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Danh sách doanh nghiệp ({isCloud ? workspaceName : 'trên máy'}) ({companies.length})
                </h3>
                {companies.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-xs text-slate-500">
                    Chưa có công ty nào trong {isCloud ? workspaceName : 'IndexedDB'}. Hãy thêm công ty ở khung bên trái.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
                    {companies.map((c) => {
                      const isCurrent = activeCompany?.id === c.id;
                      const isOwnerOrAdmin =
                        !isCloud || isAdmin || !c.createdBy || c.createdBy === currentEmail;
                      const sharedCount = (c.sharedWith || []).filter(
                        (e) => e && e !== c.createdBy
                      ).length;

                      return (
                        <div
                          key={c.id}
                          className={`px-4 py-3 flex items-center justify-between gap-3 ${
                            isCurrent ? 'bg-blue-50/50' : 'bg-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs flex-wrap">
                              <span className="font-semibold text-slate-900">{c.tenVietTat}</span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono text-slate-700 tabular-nums">{c.mst}</span>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-600">{c.cheDoKeToan}</span>
                              {isCurrent && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-blue-700 font-medium">Đang mở</span>
                                </>
                              )}
                              {isCloud && !isOwnerOrAdmin && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
                                  Được chia sẻ
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 truncate mt-0.5">{c.tenCongTy}</div>
                            {isCloud && isAdmin && (
                              <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[10px]">
                                <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-mono">
                                  Tạo bởi: {c.createdBy || 'Chưa gán (Cũ)'}
                                </span>
                                {sharedCount > 0 && (
                                  <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded font-medium">
                                    Chia sẻ: {sharedCount} Gmail
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isOwnerOrAdmin && (
                              <button
                                type="button"
                                onClick={() => loadCompanyForm(c)}
                                className="h-7 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50"
                              >
                                Sửa
                              </button>
                            )}
                            {!isCurrent && (
                              <button
                                type="button"
                                onClick={() => void onDataChanged(c.id)}
                                className="h-7 px-2.5 text-xs font-medium text-blue-700 border border-blue-200 rounded hover:bg-blue-50"
                              >
                                Chọn
                              </button>
                            )}
                            {isOwnerOrAdmin &&
                              (confirmDeleteCompId === c.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCompany(c.id)}
                                  className="h-7 px-2.5 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700"
                                >
                                  Xác nhận xóa
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCompId(c.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                                  title="Xóa công ty"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'BANK_ACCOUNTS' && activeCompany && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {editingBankId ? 'Sửa tài khoản ngân hàng' : 'Thêm tài khoản ngân hàng'}
                  </h3>
                  {editingBankId && (
                    <button
                      type="button"
                      onClick={resetBankForm}
                      className="text-xs text-blue-700 hover:underline"
                    >
                      + Thêm mới
                    </button>
                  )}
                </div>
                <form onSubmit={handleSaveBankAccount} className="space-y-3 border border-slate-200 rounded-lg p-4 bg-slate-50/40">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Số tài khoản (khớp MISA AMIS / MISA SME / Smart Pro) *
                    </label>
                    <input
                      type="text"
                      value={soTaiKhoan}
                      onChange={(e) => setSoTaiKhoan(e.target.value)}
                      placeholder="VD: 0011004589231"
                      className="w-full h-9 px-3 text-sm font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tên ngân hàng *
                    </label>
                    <input
                      type="text"
                      value={tenNganHang}
                      onChange={(e) => setTenNganHang(e.target.value)}
                      placeholder="VD: Vietcombank - CN Hà Nội"
                      className="w-full h-9 px-3 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Loại tiền</label>
                      <input
                        type="text"
                        value={loaiTien}
                        onChange={(e) => setLoaiTien(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Tỷ giá mặc định</label>
                      <input
                        type="number"
                        value={tyGiaMacDinh}
                        onChange={(e) => setTyGiaMacDinh(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Tiền tố Báo Có</label>
                      <input
                        type="text"
                        value={tienToBaoCo}
                        onChange={(e) => setTienToBaoCo(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Số tiếp theo Báo Có</label>
                      <input
                        type="number"
                        min={1}
                        value={soTiepTheoBaoCo}
                        onChange={(e) => setSoTiepTheoBaoCo(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Tiền tố Báo Nợ</label>
                      <input
                        type="text"
                        value={tienToBaoNo}
                        onChange={(e) => setTienToBaoNo(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Số tiếp theo Báo Nợ</label>
                      <input
                        type="number"
                        min={1}
                        value={soTiepTheoBaoNo}
                        onChange={(e) => setSoTiepTheoBaoNo(e.target.value)}
                        className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phương thức thanh toán mặc định
                    </label>
                    <input
                      type="text"
                      value={phuongThucThanhToanMacDinh}
                      onChange={(e) => setPhuongThucThanhToanMacDinh(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full h-9 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
                  >
                    {editingBankId ? 'Cập nhật tài khoản' : 'Thêm tài khoản ngân hàng'}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Tài khoản ngân hàng của {activeCompany.tenVietTat} ({bankAccounts.length})
                </h3>
                {bankAccounts.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-xs text-slate-500">
                    Chưa có tài khoản ngân hàng nào. Vui lòng thêm ít nhất 1 tài khoản.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
                    {bankAccounts.map((b) => (
                      <div key={b.id} className="p-3.5 flex items-start justify-between gap-3 bg-white">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {b.soTaiKhoan}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-700 font-medium">{b.loaiTien}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500">
                              Báo Có: <span className="font-mono">{b.tienToBaoCo}{String(b.soTiepTheoBaoCo).padStart(4, '0')}</span>
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500">
                              Báo Nợ: <span className="font-mono">{b.tienToBaoNo}{String(b.soTiepTheoBaoNo).padStart(4, '0')}</span>
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 mt-1">{b.tenNganHang}</div>
                          {b.columnMappingConfig && (
                            <div className="text-[11px] text-emerald-700 mt-1">
                              Đã lưu cấu hình ghép cột sao kê ({b.columnMappingConfig.detectedBankName || 'Tùy chỉnh'})
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => loadBankForm(b)}
                            className="h-7 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteBankAccount(b.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                            title="Xóa tài khoản"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'PARTNERS' && activeCompany && (
            <div className="space-y-5">
              {/* Sync Bar */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Đồng bộ Danh mục Đối tượng (MISA AMIS / MISA SME / Smart Pro DMDT)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tự nhận diện cột danh mục xuất từ MISA AMIS, MISA SME và Smart Pro (MA_DT, TEN_DT, MA_SO_THUE, TK_CONG_NO). Chỉ cần nạp 1 lần cho mỗi công ty.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md text-xs">
                      <button
                        type="button"
                        onClick={() => setImportMode('UPSERT')}
                        className={`px-2.5 py-1 rounded font-medium transition-colors ${
                          importMode === 'UPSERT'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Cập nhật bổ sung (Upsert)
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('REPLACE')}
                        className={`px-2.5 py-1 rounded font-medium transition-colors ${
                          importMode === 'REPLACE'
                            ? 'bg-white text-red-700 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Thay thế toàn bộ
                      </button>
                    </div>
                    <input
                      ref={partnerFileRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleImportPartnerFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => partnerFileRef.current?.click()}
                      className="flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Nạp file Excel đối tượng
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200/80">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoGenKeywords}
                      onChange={(e) => setAutoGenKeywords(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>
                      Tự động tạo bộ từ khóa nhận diện cho từng KH / NCC khi nạp hoặc thêm đối tượng (lọc trùng toàn danh mục, không ghi đè quy tắc đã có)
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={generatingKeywords || partners.length === 0}
                    onClick={() => void handleGenerateKeywordsForExistingPartners()}
                    className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 border border-indigo-200 rounded-md whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {generatingKeywords ? 'Đang tạo từ khóa...' : 'Tự tạo từ khóa cho danh mục hiện tại'}
                  </button>
                </div>
              </div>

              {/* Quick add single partner */}
              <form
                onSubmit={handleAddSinglePartner}
                className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
              >
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Mã ĐT *</label>
                  <input
                    type="text"
                    value={newPartnerCode}
                    onChange={(e) => setNewPartnerCode(e.target.value)}
                    placeholder="KH005"
                    className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">MST</label>
                  <input
                    type="text"
                    value={newPartnerMst}
                    onChange={(e) => setNewPartnerMst(e.target.value)}
                    placeholder="0101234567"
                    className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Tên đối tượng *</label>
                  <input
                    type="text"
                    value={newPartnerName}
                    onChange={(e) => setNewPartnerName(e.target.value)}
                    placeholder="Công ty TNHH..."
                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Loại</label>
                  <select
                    value={newPartnerType}
                    onChange={(e) => setNewPartnerType(e.target.value as PartnerType)}
                    className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="KH">Khách hàng (KH)</option>
                    <option value="NCC">Nhà cung cấp (NCC)</option>
                    <option value="KH_NCC">Cả KH &amp; NCC</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Địa chỉ</label>
                  <input
                    type="text"
                    value={newPartnerAddress}
                    onChange={(e) => setNewPartnerAddress(e.target.value)}
                    placeholder="Hà Nội..."
                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded"
                  />
                </div>
                <div className="md:col-span-1">
                  <button
                    type="submit"
                    className="w-full h-8 text-xs font-medium text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 rounded"
                  >
                    Thêm
                  </button>
                </div>
              </form>

              {/* Search & table */}
              <div>
                <div className="relative mb-2.5 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={partnerQuery}
                    onChange={(e) => setPartnerQuery(e.target.value)}
                    placeholder="Tìm theo Mã, MST, Tên đối tượng..."
                    className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-600">
                        <tr>
                          <th className="py-2 px-3 font-medium">Mã ĐT</th>
                          <th className="py-2 px-3 font-medium">MST</th>
                          <th className="py-2 px-3 font-medium">Tên đối tượng</th>
                          <th className="py-2 px-3 font-medium">Loại</th>
                          <th className="py-2 px-3 font-medium">Địa chỉ</th>
                          <th className="py-2 px-3 font-medium w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPartners.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">
                              Chưa có đối tượng nào trong danh mục.
                            </td>
                          </tr>
                        ) : (
                          filteredPartners.slice(0, 300).map((p) => (
                            <tr key={p.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-mono font-medium text-slate-900">
                                {p.maDoiTuong}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600 tabular-nums">
                                {p.mst || '—'}
                              </td>
                              <td className="py-2 px-3 text-slate-800">{p.tenDoiTuong}</td>
                              <td className="py-2 px-3 text-slate-600">{p.loai}</td>
                              <td className="py-2 px-3 text-slate-500 max-w-xs truncate">
                                {p.diaChi || '—'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePartner(p.id)}
                                  className="text-slate-400 hover:text-red-600"
                                  title="Xóa đối tượng"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {filteredPartners.length > 300 && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                      Đang hiển thị 300/{filteredPartners.length} đối tượng. Nhập từ khóa để lọc chính xác.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'LOGS' && activeCompany && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Kỳ đối chiếu</th>
                    <th className="py-2.5 px-3 font-medium">Tài khoản NH</th>
                    <th className="py-2.5 px-3 font-medium text-right">Số dư đầu kỳ</th>
                    <th className="py-2.5 px-3 font-medium text-right">Số dư cuối kỳ</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tổng dòng</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tỷ lệ khớp</th>
                    <th className="py-2.5 px-3 font-medium">Thời gian xuất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        Chưa có nhật ký đối chiếu nào được lưu cho công ty này.
                      </td>
                    </tr>
                  ) : (
                    logs.map((l) => {
                      const bank = bankAccounts.find((b) => b.id === l.bankAccountId);
                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-medium text-slate-900">{l.kyDoiChieu}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">
                            {bank ? bank.soTaiKhoan : l.bankAccountId}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatCurrencyVN(l.soDuDauKy)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatCurrencyVN(l.soDuCuoiKy)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {l.tongDong}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-medium">
                            {l.tyLeKhop}%
                          </td>
                          <td className="py-2.5 px-3 text-slate-500">
                            {new Date(l.createdAt).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
