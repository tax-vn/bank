import { useMemo, useState } from 'react';
import { BookMarked, Plus, Search, Trash2, X } from 'lucide-react';
import type { Company, MappingRule, Partner, RuleMatchType } from '../types';
import { ruleRepo } from '../services/storage/ruleRepo';
import { removeDiacritics } from '../utils/normalizeVN';

interface MappingRulesModalProps {
  isOpen: boolean;
  company: Company | null;
  rules: MappingRule[];
  partners: Partner[];
  onClose: () => void;
  onRulesChanged: () => Promise<void>;
}

export function MappingRulesModal({
  isOpen,
  company,
  rules,
  partners,
  onClose,
  onRulesChanged,
}: MappingRulesModalProps) {
  const [query, setQuery] = useState('');
  const [pattern, setPattern] = useState('');
  const [matchType, setMatchType] = useState<RuleMatchType>('KEYWORD');
  const [maDoiTuong, setMaDoiTuong] = useState('');
  const [tkNoGoiY, setTkNoGoiY] = useState('');
  const [tkCoGoiY, setTkCoGoiY] = useState('');
  const [error, setError] = useState('');

  const partnerMap = useMemo(() => {
    const m = new Map<string, Partner>();
    for (const p of partners) m.set(p.maDoiTuong.toUpperCase(), p);
    return m;
  }, [partners]);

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
    if (!pattern.trim() || !maDoiTuong.trim()) {
      setError('Vui lòng nhập Chuỗi nhận diện (Từ khóa / STK đối ứng) và chọn Mã đối tượng.');
      return;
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
    await ruleRepo.deleteById(id);
    await onRulesChanged();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <BookMarked className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Bảng Quy tắc Ánh xạ Riêng — {company.tenVietTat}
              </h2>
              <p className="text-xs text-slate-500">
                Áp dụng ở Ưu tiên 2 (Độ tin cậy Cao — Xanh dương) cho tất cả các kỳ sao kê sau của công ty này.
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

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {error && (
            <div className="px-3.5 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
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
                placeholder={matchType === 'COUNTERPARTY_STK' ? '19033445566011' : 'MINH ANH'}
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

          {/* Search & List */}
          <div className="space-y-2.5">
            <div className="relative max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm quy tắc theo từ khóa, STK hoặc mã đối tượng..."
                className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md"
              />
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
                      return (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {r.matchType === 'COUNTERPARTY_STK' ? 'STK đối ứng' : 'Từ khóa'}
                          </td>
                          <td className="py-2 px-3 font-mono font-medium text-slate-900">
                            {r.pattern}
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
        </div>
      </div>
    </div>
  );
}
