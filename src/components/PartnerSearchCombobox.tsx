import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, Sparkles, X } from 'lucide-react';
import type { Partner, PartnerType } from '../types';
import { removeDiacritics } from '../utils/normalizeVN';

interface PartnerSearchComboboxProps {
  partners: Partner[];
  /** Optional priority candidates suggested by the reconciliation engine */
  candidates?: Partner[];
  /** Currently assigned partner code (if any) */
  selectedCode: string;
  selectedName: string;
  selectedMst?: string;
  /** Visual state styling for the trigger button */
  variant?: 'default' | 'review' | 'error' | 'empty';
  placeholder?: string;
  /** Optional controlled open state (e.g., so an external "Đổi mã" button can open the same combobox) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pre-fill search hint when opening on an unassigned/review row */
  initialSearchHint?: string;
  /** Show compact "Lưu quy tắc cho kỳ sau" toggle inside dropdown */
  showSaveRuleToggle?: boolean;
  defaultSaveRule?: boolean;
  onSelectPartner: (partner: Partner, saveAsRule: boolean) => void;
  onCreateNewPartner: () => void;
}

function getPartnerTypeMeta(loai: PartnerType): { label: string; badgeClass: string } {
  if (loai === 'KH') {
    return {
      label: 'KH',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    };
  }
  if (loai === 'NCC') {
    return {
      label: 'NCC',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'KH & NCC',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };
}

interface PopoverCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxListHeight: number;
}

export function PartnerSearchCombobox({
  partners,
  candidates,
  selectedCode,
  selectedName,
  selectedMst,
  variant = 'default',
  placeholder = 'Chọn đối tượng từ danh mục...',
  open: controlledOpen,
  onOpenChange,
  initialSearchHint,
  showSaveRuleToggle = true,
  defaultSaveRule = true,
  onSelectPartner,
  onCreateNewPartner,
}: PartnerSearchComboboxProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const [query, setQuery] = useState('');
  const [saveAsRule, setSaveAsRule] = useState(defaultSaveRule);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Reset search & focus input whenever dropdown opens
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSaveAsRule(defaultSaveRule);
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, defaultSaveRule]);

  // Compute smart viewport-safe fixed position for the portal dropdown
  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const desiredWidth = Math.min(440, Math.max(320, Math.floor(vw * 0.9)));
    const width = Math.min(desiredWidth, vw - margin * 2);

    // Align left by default; shift right-aligned if overflowing right edge
    let left = rect.left;
    if (left + width > vw - margin) {
      left = Math.max(margin, rect.right - width);
    }
    if (left < margin) {
      left = margin;
    }

    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const chromeHeight = showSaveRuleToggle ? 155 : 120;
    const openBelow = spaceBelow >= 300 || spaceBelow >= spaceAbove;

    if (openBelow) {
      const maxListHeight = Math.max(150, Math.min(280, spaceBelow - chromeHeight));
      setCoords({
        top: rect.bottom + 4,
        left,
        width,
        maxListHeight,
      });
    } else {
      const maxListHeight = Math.max(150, Math.min(280, spaceAbove - chromeHeight));
      setCoords({
        bottom: vh - rect.top + 4,
        left,
        width,
        maxListHeight,
      });
    }
  };

  useLayoutEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }
    updatePosition();

    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, showSaveRuleToggle]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const normalizedSelectedCode = selectedCode.trim().toUpperCase();

  // Deduplicated candidate list (shown at top when search box is empty)
  const priorityCandidates = useMemo(() => {
    if (!candidates || candidates.length === 0) return [];
    const seen = new Set<string>();
    const out: Partner[] = [];
    for (const c of candidates) {
      const k = c.maDoiTuong.trim().toUpperCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(c);
      }
    }
    return out;
  }, [candidates]);

  const candidateCodeSet = useMemo(
    () => new Set(priorityCandidates.map((c) => c.maDoiTuong.trim().toUpperCase())),
    [priorityCandidates]
  );

  // Instant search across maDoiTuong, tenDoiTuong (diacritic-insensitive), and mst
  const filteredPartners = useMemo(() => {
    const q = removeDiacritics(query).toLowerCase().trim();
    if (!q) {
      // Exclude candidates already shown in the top priority section
      return partners
        .filter((p) => !candidateCodeSet.has(p.maDoiTuong.trim().toUpperCase()))
        .slice(0, 80);
    }
    return partners
      .filter((p) => {
        const hay = removeDiacritics(`${p.maDoiTuong} ${p.tenDoiTuong} ${p.mst}`).toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 80);
  }, [partners, query, candidateCodeSet]);

  const hasSearch = query.trim().length > 0;
  const totalMatches = hasSearch
    ? filteredPartners.length
    : priorityCandidates.length + filteredPartners.length;

  const triggerClassByVariant = {
    default:
      'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 text-slate-900',
    review:
      'border-amber-300 bg-amber-50/70 hover:border-amber-400 hover:bg-amber-50 text-slate-900',
    error:
      'border-red-300 bg-red-50/60 hover:border-red-400 hover:bg-red-50 text-slate-900',
    empty:
      'border-dashed border-slate-300 bg-white hover:border-blue-400 hover:bg-blue-50/30 text-slate-500',
  }[variant];

  const renderPartnerOption = (p: Partner) => {
    const isSelected = p.maDoiTuong.trim().toUpperCase() === normalizedSelectedCode;
    const typeMeta = getPartnerTypeMeta(p.loai);

    return (
      <button
        key={p.id}
        type="button"
        onClick={() => {
          onSelectPartner(p, saveAsRule);
          setOpen(false);
        }}
        className={`w-full text-left px-3.5 py-2.5 transition-colors border-b border-slate-100 last:border-b-0 ${
          isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
        }`}
      >
        {/* Line 1: Bold Partner Code • MST • Type Badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="font-mono font-bold text-blue-800">{p.maDoiTuong}</span>
            <span className="text-slate-300">•</span>
            <span className="font-mono text-[11px] text-slate-600">
              MST: {p.mst || 'Chưa có'}
            </span>
            <span className="text-slate-300">•</span>
            <span
              className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border leading-none ${typeMeta.badgeClass}`}
            >
              {typeMeta.label}
            </span>
          </div>
          {isSelected && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
        </div>

        {/* Line 2: Full Partner Name — natural wrapping, zero truncation */}
        <div className="mt-1 text-xs text-slate-800 font-medium whitespace-normal break-words leading-snug">
          {p.tenDoiTuong}
        </div>
      </button>
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!isOpen)}
        title={selectedName || placeholder}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 ${triggerClassByVariant}`}
      >
        {selectedCode ? (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              {/* Line 1: Bold Code + MST */}
              <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                <span className="font-mono font-bold text-xs text-slate-900">
                  {selectedCode}
                </span>
                {selectedMst && (
                  <span className="font-mono text-[11px] text-slate-500">
                    · MST {selectedMst}
                  </span>
                )}
                {priorityCandidates.length > 1 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 rounded">
                    {priorityCandidates.length} gợi ý
                  </span>
                )}
              </div>
              {/* Line 2: Full Partner Name — natural wrapping, NEVER truncated */}
              {selectedName && (
                <div
                  className="text-[11px] text-slate-700 whitespace-normal break-words leading-snug"
                  title={selectedName}
                >
                  {selectedName}
                </div>
              )}
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5 transition-transform ${
                isOpen ? 'rotate-180 text-blue-700' : ''
              }`}
            />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] whitespace-normal leading-snug">{placeholder}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                isOpen ? 'rotate-180 text-blue-700' : ''
              }`}
            />
          </div>
        )}
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
            }}
            className="z-50 bg-white border border-slate-300 rounded-xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Sticky Search Bar */}
            <div className="p-2.5 border-b border-slate-200 bg-slate-50/80 space-y-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm nhanh theo Mã ĐT, Tên đối tượng hoặc MST..."
                  className="w-full h-8 pl-8 pr-7 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Xóa từ khóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {initialSearchHint && !query && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 px-0.5">
                  <span className="whitespace-normal break-words">
                    Từ khóa sao kê:{' '}
                    <span className="font-mono font-medium text-slate-700">
                      &ldquo;{initialSearchHint}&rdquo;
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuery(initialSearchHint)}
                    className="text-blue-700 hover:underline font-medium whitespace-nowrap shrink-0"
                  >
                    Lọc theo từ khóa này
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable 2-Tier Partner List */}
            <div
              className="overflow-y-auto bg-white"
              style={{ maxHeight: `${coords.maxListHeight}px` }}
            >
              {!hasSearch && priorityCandidates.length > 0 && (
                <div>
                  <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-amber-50 border-b border-amber-200/80 flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                    <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                    <span>Gợi ý gần khớp từ sao kê ({priorityCandidates.length})</span>
                  </div>
                  {priorityCandidates.map(renderPartnerOption)}
                </div>
              )}

              {!hasSearch && filteredPartners.length > 0 && (
                <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  Danh mục đối tượng ({partners.length})
                </div>
              )}

              {totalMatches === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Không tìm thấy đối tượng nào khớp &ldquo;{query}&rdquo;. Bạn có thể bấm nút tạo nhanh bên dưới.
                </div>
              ) : (
                filteredPartners.map(renderPartnerOption)
              )}
            </div>

            {/* Footer: Optional Save Rule Toggle + Quick Create Button */}
            <div className="p-2.5 border-t border-slate-200 bg-slate-50 space-y-2">
              {showSaveRuleToggle && (
                <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer px-1">
                  <input
                    type="checkbox"
                    checked={saveAsRule}
                    onChange={(e) => setSaveAsRule(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Tự động lưu làm quy tắc ánh xạ cho các kỳ sau</span>
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCreateNewPartner();
                }}
                className="w-full flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-semibold text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Tạo nhanh đối tượng mới
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
