import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Company,
  KeywordCategoryConfig,
  MappingRule,
  Partner,
  RuleMatchType,
} from '../types';
import { useStorage } from '../contexts/StorageContext';
import type { MappingRuleInput } from '../services/storage/interfaces';
import { removeDiacritics } from '../utils/normalizeVN';
import { DEFAULT_KEYWORD_CONFIGS } from '../utils/reconciliationEngine';
import { validateKeywordRulePattern } from '../utils/invoiceExtractor';
import { buildAutoPartnerKeywordRules } from '../utils/partnerKeywordGenerator';
import { RulesExcelActions, type RulesImportMode } from './RulesExcelActions';

interface MappingRulesModalProps {
  isOpen: boolean;
  company: Company | null;
  rules: MappingRule[];
  partners: Partner[];
  keywordConfigs: KeywordCategoryConfig[];
  onKeywordConfigsChange: (next: KeywordCategoryConfig[]) => void;
  onClose: () => void;
  onRulesChanged: () => Promise<void>;
}

export function MappingRulesModal({
  isOpen,
  company,
  rules,
  partners,
  keywordConfigs,
  onKeywordConfigsChange,
  onClose,
  onRulesChanged,
}: MappingRulesModalProps) {
  const {
    repos: { ruleRepo },
  } = useStorage();
  const [activeTab, setActiveTab] = useState<'PARTNER_RULES' | 'TIER1_RULES'>('PARTNER_RULES');
  const [query, setQuery] = useState('');
  const [pattern, setPattern] = useState('');
  const [matchType, setMatchType] = useState<RuleMatchType>('KEYWORD');
  const [maDoiTuong, setMaDoiTuong] = useState('');
  const [tkNoGoiY, setTkNoGoiY] = useState('');
  const [tkCoGoiY, setTkCoGoiY] = useState('');
  const [error, setError] = useState('');
  const [cleanupNotice, setCleanupNotice] = useState('');
  const [cleaningInvalid, setCleaningInvalid] = useState(false);
  const [generatingAutoRules, setGeneratingAutoRules] = useState(false);
  const [tier1SavedNotice, setTier1SavedNotice] = useState('');

  const partnerMap = useMemo(() => {
    const m = new Map<string, Partner>();
    for (const p of partners) m.set(p.maDoiTuong.toUpperCase(), p);
    return m;
  }, [partners]);

  const invalidRuleReasons = useMemo(() => {
    const map = new Map<string, string>();
    if (!company) return map;
    for (const r of rules) {
      if (r.matchType === 'KEYWORD') {
        const check = validateKeywordRulePattern(r.pattern, company.tenVietTat, company.tenCongTy);
        if (!check.valid) {
          map.set(r.id, check.reason || 'Từ khóa không hợp lệ');
        }
      }
    }
    return map;
  }, [rules, company]);

  const filtered = useMemo(() => {
    const q = removeDiacritics(query).toLowerCase().trim();
    if (!q) return rules;
    return rules.filter((r) => {
      const p = partnerMap.get(r.maDoiTuong.toUpperCase());
      const hay = removeDiacritics(
        `${r.pattern} ${r.maDoiTuong} ${p?.tenDoiTuong ?? ''} ${r.matchType}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [rules, query, partnerMap]);

  if (!isOpen || !company) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCleanupNotice('');
    if (!pattern.trim() || !maDoiTuong.trim()) {
      setError('Vui lòng nhập Chuỗi nhận diện (Từ khóa / STK đối ứng) và chọn Mã đối tượng.');
      return;
    }
    if (matchType === 'KEYWORD') {
      const check = validateKeywordRulePattern(pattern, company.tenVietTat, company.tenCongTy);
      if (!check.valid) {
        setError(`Không thể lưu từ khóa "${pattern.trim()}": ${check.reason}`);
        return;
      }
    }
    await ruleRepo.upsertRule({
      companyId: company.id,
      pattern,
      matchType,
      maDoiTuong,
      tkNoGoiY,
      tkCoGoiY,
    });
    setPattern('');
    setMaDoiTuong('');
    setTkNoGoiY('');
    setTkCoGoiY('');
    await onRulesChanged();
  };

  const handleDelete = async (id: string) => {
    await ruleRepo.deleteById(id, company.id);
    await onRulesChanged();
  };

  const handleCleanupInvalidRules = async () => {
    const ids = Array.from(invalidRuleReasons.keys());
    if (ids.length === 0) return;
    setCleaningInvalid(true);
    setError('');
    setCleanupNotice('');
    try {
      for (const id of ids) {
        await ruleRepo.deleteById(id, company.id);
      }
      await onRulesChanged();
      setCleanupNotice(
        `Đã xóa sạch ${ids.length} quy tắc lỗi (chứa tên công ty mình hoặc mã GD ngân hàng).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa hàng loạt quy tắc lỗi.');
    } finally {
      setCleaningInvalid(false);
    }
  };

  const handleImportRulesFromExcel = async (
    items: Omit<MappingRuleInput, 'companyId'>[],
    mode: RulesImportMode
  ) => {
    setError('');
    setCleanupNotice('');
    let deletedOldCount = 0;
    if (mode === 'REPLACE') {
      const incomingPatterns = new Set(items.map((it) => it.pattern.trim().toUpperCase()));
      const toDelete = rules.filter((r) => !incomingPatterns.has(r.pattern.trim().toUpperCase()));
      for (const oldRule of toDelete) {
        await ruleRepo.deleteById(oldRule.id, company.id);
        deletedOldCount++;
      }
    }
    const savedCount = await ruleRepo.bulkUpsertRules(company.id, items);
    await onRulesChanged();
    setCleanupNotice(
      mode === 'REPLACE'
        ? `Đã thay thế quy tắc tự học từ Excel: lưu ${savedCount} quy tắc${
            deletedOldCount > 0 ? ` và xóa ${deletedOldCount} quy tắc cũ` : ''
          }.`
        : `Đã nhập khẩu thành công ${savedCount} quy tắc tự học từ file Excel.`
    );
  };

  const handleAutoGenerateFromPartners = async () => {
    if (partners.length === 0) {
      setError('Chưa có đối tượng KH/NCC nào trong danh mục công ty để tạo từ khóa.');
      return;
    }
    setGeneratingAutoRules(true);
    setError('');
    setCleanupNotice('');
    try {
      const generated = buildAutoPartnerKeywordRules({
        allPartners: partners,
        existingRules: rules,
        company,
      });
      if (generated.newRules.length === 0) {
        setCleanupNotice(
          `Kho quy tắc đã có đủ từ khóa cho danh mục hiện tại (${generated.skippedExistingCount} từ khóa đã tồn tại${
            generated.skippedAmbiguousCount > 0
              ? `, bỏ qua ${generated.skippedAmbiguousCount} từ khóa trùng giữa nhiều đối tượng`
              : ''
          }).`
        );
        return;
      }
      const saved = await ruleRepo.bulkUpsertRules(company.id, generated.newRules);
      await onRulesChanged();
      setCleanupNotice(
        `Đã tự động tạo ${saved} từ khóa mới cho ${generated.partnersCoveredCount} đối tượng KH/NCC${
          generated.skippedExistingCount > 0
            ? ` (giữ nguyên ${generated.skippedExistingCount} từ khóa đã có)`
            : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tự tạo từ khóa từ danh mục đối tượng.');
    } finally {
      setGeneratingAutoRules(false);
    }
  };

  const updateTier1Item = (index: number, patch: Partial<KeywordCategoryConfig>) => {
    const next = keywordConfigs.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item
    );
    onKeywordConfigsChange(next);
    setTier1SavedNotice('Đã lưu cấu hình từ khóa & tài khoản mặc định cho công ty này.');
  };

  const handleResetTier1Defaults = () => {
    onKeywordConfigsChange(
      DEFAULT_KEYWORD_CONFIGS.map((c) => ({ ...c, keywords: [...c.keywords] }))
    );
    setTier1SavedNotice('Đã khôi phục bộ quy tắc Tầng 1 mặc định (Thuế NSNN, Trả nợ vay, CK nội bộ...).');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <BookMarked className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Cấu hình Quy tắc Ánh xạ &amp; Nghiệp vụ — {company.tenVietTat}
              </h2>
              <p className="text-xs text-slate-500">
                Quản lý quy tắc ánh xạ đối tượng riêng và từ khóa + cặp TK định khoản tự động Tầng 1.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-1 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setActiveTab('PARTNER_RULES')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'PARTNER_RULES'
                ? 'border-blue-700 text-blue-800 bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5" />
            Quy tắc Ánh xạ Đối tượng ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('TIER1_RULES')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'TIER1_RULES'
                ? 'border-blue-700 text-blue-800 bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Nghiệp vụ Tầng 1: Thuế / Vay / Nội bộ ({keywordConfigs.length})
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {activeTab === 'PARTNER_RULES' ? (
            <>
              {error && (
                <div className="px-3.5 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {error}
                </div>
              )}

              {cleanupNotice && (
                <div className="px-3.5 py-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                  {cleanupNotice}
                </div>
              )}

              {invalidRuleReasons.size > 0 && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2.5 text-red-800 max-w-2xl">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        Phát hiện {invalidRuleReasons.size} quy tắc lỗi (chứa tên công ty {company.tenVietTat} hoặc mã giao dịch ngân hàng)
                      </div>
                      <div className="text-[11px] text-red-700 mt-0.5 leading-snug">
                        Hệ thống đã tự động vô hiệu hóa các quy tắc này khi đối chiếu để tránh gán sai hàng loạt. Bạn nên bấm dọn sạch ngay để kho quy tắc gọn gàng.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cleaningInvalid}
                    onClick={() => void handleCleanupInvalidRules()}
                    className="flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {cleaningInvalid
                      ? 'Đang dọn dẹp...'
                      : `Xóa tất cả ${invalidRuleReasons.size} quy tắc lỗi`}
                  </button>
                </div>
              )}

              {/* Add Rule Form */}
              <form
                onSubmit={handleAdd}
                className="grid grid-cols-1 md:grid-cols-12 gap-2.5 p-4 bg-slate-50 border border-slate-200 rounded-lg items-end"
              >
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Loại khớp</label>
                  <select
                    value={matchType}
                    onChange={(e) => setMatchType(e.target.value as RuleMatchType)}
                    className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="KEYWORD">Từ khóa diễn giải</option>
                    <option value="COUNTERPARTY_STK">STK đối ứng</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    {matchType === 'COUNTERPARTY_STK' ? 'Số TK đối ứng *' : 'Từ khóa không dấu *'}
                  </label>
                  <input
                    type="text"
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder={matchType === 'COUNTERPARTY_STK' ? '19033445566011' : 'QING CAO'}
                    className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded bg-white"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Mã đối tượng *</label>
                  <select
                    value={maDoiTuong}
                    onChange={(e) => setMaDoiTuong(e.target.value)}
                    className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="">-- Chọn đối tượng --</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.maDoiTuong}>
                        {p.maDoiTuong} — {p.tenDoiTuong}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">TK Nợ</label>
                  <input
                    type="text"
                    value={tkNoGoiY}
                    onChange={(e) => setTkNoGoiY(e.target.value)}
                    placeholder="1121"
                    className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                  />
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">TK Có</label>
                  <input
                    type="text"
                    value={tkCoGoiY}
                    onChange={(e) => setTkCoGoiY(e.target.value)}
                    placeholder="131"
                    className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    className="w-full h-8 flex items-center justify-center gap-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Lưu quy tắc
                  </button>
                </div>
              </form>

              {/* Search & Excel Actions */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Tìm quy tắc theo từ khóa, STK hoặc mã đối tượng..."
                      className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingAutoRules || cleaningInvalid || partners.length === 0}
                      onClick={() => void handleAutoGenerateFromPartners()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 border border-indigo-200 rounded-md whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {generatingAutoRules
                        ? 'Đang tạo từ khóa...'
                        : `Tự tạo từ DM (${partners.length} ĐT)`}
                    </button>

                    <RulesExcelActions
                      company={company}
                      rules={rules}
                      partners={partners}
                      disabled={cleaningInvalid || generatingAutoRules}
                      onConfirmImport={handleImportRulesFromExcel}
                      onExportSuccess={(msg) => {
                        setError('');
                        setCleanupNotice(msg);
                      }}
                      onError={(err, fallback) => {
                        setCleanupNotice('');
                        setError(err instanceof Error ? err.message : fallback);
                      }}
                    />
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-medium">Loại</th>
                        <th className="py-2 px-3 font-medium">Mẫu nhận diện (Pattern)</th>
                        <th className="py-2 px-3 font-medium">Mã đối tượng</th>
                        <th className="py-2 px-3 font-medium">Tên đối tượng</th>
                        <th className="py-2 px-3 font-medium">TK Nợ / Có gợi ý</th>
                        <th className="py-2 px-3 font-medium w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filtered.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            Chưa có quy tắc nào. Hãy dùng nút &ldquo;Học quy tắc hàng loạt&rdquo; hoặc thêm quy tắc ở trên.
                          </td>
                        </tr>
                      ) : (
                        filtered.map((r) => {
                          const p = partnerMap.get(r.maDoiTuong.toUpperCase());
                          const invalidReason = invalidRuleReasons.get(r.id);
                          return (
                            <tr
                              key={r.id}
                              className={invalidReason ? 'bg-red-50/70 hover:bg-red-50' : 'hover:bg-slate-50'}
                            >
                              <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                                {r.matchType === 'COUNTERPARTY_STK' ? 'STK đối ứng' : 'Từ khóa'}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-mono font-medium text-slate-900">
                                  {r.pattern}
                                </div>
                                {invalidReason && (
                                  <div className="text-[11px] text-red-700 mt-0.5 flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    <span>{invalidReason} (Đã bỏ qua khi đối chiếu)</span>
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono font-semibold text-blue-700">
                                {r.maDoiTuong}
                              </td>
                              <td className="py-2 px-3 text-slate-700">
                                {p ? p.tenDoiTuong : '(Mã chưa có trong danh mục)'}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600">
                                {r.tkNoGoiY || r.tkCoGoiY
                                  ? `${r.tkNoGoiY || '—'} / ${r.tkCoGoiY || '—'}`
                                  : 'Mặc định'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(r.id)}
                                  className="text-slate-400 hover:text-red-600"
                                  title="Xóa quy tắc"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <div className="text-slate-600 max-w-2xl">
                  Các nghiệp vụ Tầng 1 được nhận diện <strong>trước khi tìm hóa đơn</strong> và không bị bắt buộc mã công nợ 131/331. Để trống ô TK Nợ/Có để dùng mặc định theo chế độ kế toán ({company.cheDoKeToan}).
                </div>
                <button
                  type="button"
                  onClick={handleResetTier1Defaults}
                  className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Khôi phục mặc định
                </button>
              </div>

              {tier1SavedNotice && (
                <div className="px-3.5 py-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                  {tier1SavedNotice}
                </div>
              )}

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-medium w-44">Nghiệp vụ</th>
                      <th className="py-2.5 px-3 font-medium">Từ khóa nhận diện (phân cách bằng dấu phẩy)</th>
                      <th className="py-2.5 px-3 font-medium w-24 text-center">TK Nợ</th>
                      <th className="py-2.5 px-3 font-medium w-24 text-center">TK Có</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {keywordConfigs.map((cfg, idx) => (
                      <tr key={cfg.category} className="align-middle hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800">{cfg.label}</div>
                          <div className="text-[10px] font-mono text-slate-400">{cfg.category}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={cfg.keywords.join(', ')}
                            onChange={(e) =>
                              updateTier1Item(idx, {
                                keywords: e.target.value
                                  .split(',')
                                  .map((s) => s.trim().toUpperCase())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full h-8 px-2.5 font-mono text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                          />
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <input
                            type="text"
                            value={cfg.tkNoDefault ?? ''}
                            placeholder={
                              cfg.category === 'PHI'
                                ? company.cheDoKeToan === 'TT133'
                                  ? '6422'
                                  : '6427'
                                : cfg.category === 'LUONG'
                                ? company.cheDoKeToan === 'TT200'
                                  ? '3341'
                                  : '334'
                                : 'Tự động'
                            }
                            onChange={(e) =>
                              updateTier1Item(idx, { tkNoDefault: e.target.value.trim() })
                            }
                            className="w-20 h-8 px-2 text-center font-mono text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                          />
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <input
                            type="text"
                            value={cfg.tkCoDefault ?? ''}
                            placeholder="1121"
                            onChange={(e) =>
                              updateTier1Item(idx, { tkCoDefault: e.target.value.trim() })
                            }
                            className="w-20 h-8 px-2 text-center font-mono text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

