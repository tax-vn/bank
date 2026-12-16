import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Plus, Search } from 'lucide-react';
import type { Company } from '../types';
import { removeDiacritics } from '../utils/normalizeVN';
import { useStorage } from '../contexts/StorageContext';
import { normalizeEmail } from '../services/firebase/allowedUsersRepo';

interface CompanySwitcherProps {
  companies: Company[];
  activeCompany: Company | null;
  onSelectCompany: (company: Company) => void;
  onAddCompany: () => void;
}

export function CompanySwitcher({
  companies,
  activeCompany,
  onSelectCompany,
  onAddCompany,
}: CompanySwitcherProps) {
  const { storageMode, isAdmin, allowedUser } = useStorage();
  const isCloud = storageMode === 'CLOUD';
  const currentEmail = normalizeEmail(allowedUser?.email || '');

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = removeDiacritics(query).toLowerCase().trim();
    if (!q) return companies;
    return companies.filter((c) => {
      const hay = removeDiacritics(
        `${c.tenVietTat} ${c.mst} ${c.tenCongTy} ${isCloud && isAdmin ? c.createdBy || '' : ''}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [companies, query, isCloud, isAdmin]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 whitespace-nowrap shrink-0"
        title="Chuyển công ty đang làm việc"
      >
        <Building2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
        {activeCompany ? (
          <span className="flex items-center gap-1 max-w-[155px] xl:max-w-[200px] truncate">
            <span className="font-semibold text-slate-900 truncate">{activeCompany.tenVietTat}</span>
            <span className="hidden xl:inline text-slate-400">—</span>
            <span className="hidden xl:inline font-mono text-[11px] text-slate-600 tabular-nums">
              {activeCompany.mst}
            </span>
          </span>
        ) : (
          <span className="text-slate-500">Chọn công ty</span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 mt-1.5 w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden">
          <div className="p-2.5 border-b border-slate-100">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isCloud && isAdmin
                    ? 'Tìm theo MST, tên công ty hoặc Gmail người tạo...'
                    : 'Tìm nhanh theo MST hoặc tên công ty...'
                }
                autoFocus
                className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-600 bg-slate-50 focus:bg-white"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                Không tìm thấy công ty phù hợp.
              </div>
            ) : (
              filtered.map((comp) => {
                const isActive = activeCompany?.id === comp.id;
                const sharedCount = (comp.sharedWith || []).filter(
                  (e) => e && e !== comp.createdBy
                ).length;
                const isSharedToMe =
                  isCloud &&
                  !isAdmin &&
                  Boolean(comp.createdBy) &&
                  comp.createdBy !== currentEmail;

                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => {
                      onSelectCompany(comp);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2 transition-colors ${
                      isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs flex-wrap">
                        <span className="font-semibold text-slate-900">{comp.tenVietTat}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-600 tabular-nums">{comp.mst}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-500">{comp.cheDoKeToan}</span>
                        {isSharedToMe && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
                            Được chia sẻ
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {comp.tenCongTy}
                      </div>
                      {isCloud && isAdmin && (
                        <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-mono">
                            Tạo bởi: {comp.createdBy || 'Chưa gán (Cũ)'}
                          </span>
                          {sharedCount > 0 && (
                            <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded font-medium">
                              Chia sẻ: {sharedCount} Gmail
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {isActive && <Check className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="p-2 border-t border-slate-100 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onAddCompany();
              }}
              className="w-full flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm công ty mới
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
