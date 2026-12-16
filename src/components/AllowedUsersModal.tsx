import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Info,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type { AllowedUser, AllowedUserRole, Company } from '../types';
import {
  deleteAllowedUser,
  isValidEmailAddress,
  listAllowedUsers,
  normalizeEmail,
  toggleAllowedUserActive,
  upsertAllowedUser,
} from '../services/firebase/allowedUsersRepo';
import {
  clearFirebaseStatsSessionCache,
  cloudCompanyRepo,
  updateCompaniesAccessControlBatch,
  type CompanyAccessControlPatch,
} from '../services/storage/cloud';
import { useStorage } from '../contexts/StorageContext';
import { removeDiacritics } from '../utils/normalizeVN';

interface AllowedUsersModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after Admin saves company access/ownership updates so App refreshes companies list */
  onPermissionsSaved?: () => Promise<void> | void;
}

type ModalTab = 'USERS' | 'DATA_ACCESS';

interface CompanyDraftAccess {
  createdBy: string; // '' means legacy unassigned
  sharedWith: string[];
}

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function AllowedUsersModal({
  isOpen,
  onClose,
  onPermissionsSaved,
}: AllowedUsersModalProps) {
  const { allowedUser, isAdmin, workspaceName, projectId } = useStorage();

  const [activeTab, setActiveTab] = useState<ModalTab>('USERS');
  const [users, setUsers] = useState<AllowedUser[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [busy, setBusy] = useState(false);

  // Tab 1 form state
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [roleInput, setRoleInput] = useState<AllowedUserRole>('member');
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);

  // Tab 2 Data Access Matrix state
  const [selectedEmployeeEmail, setSelectedEmployeeEmail] = useState<string>('');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [companySearch, setCompanySearch] = useState('');
  const [draftAccess, setDraftAccess] = useState<Record<string, CompanyDraftAccess>>({});
  const [savingMatrix, setSavingMatrix] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const currentEmail = normalizeEmail(allowedUser?.email || '');

  const buildDraftFromCompanies = useCallback((list: Company[]): Record<string, CompanyDraftAccess> => {
    const next: Record<string, CompanyDraftAccess> = {};
    for (const c of list) {
      const owner = normalizeEmail(c.createdBy || '');
      const shared = Array.from(
        new Set((c.sharedWith || []).map((e) => normalizeEmail(e)).filter((e) => e && e !== owner))
      ).sort();
      next[c.id] = {
        createdBy: owner,
        sharedWith: shared,
      };
    }
    return next;
  }, []);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const list = await listAllowedUsers();
      setUsers(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể tải danh sách Gmail được cấp quyền từ Firestore.'
      );
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const loadCompanies = useCallback(async () => {
    setLoadingCompanies(true);
    try {
      const list = await cloudCompanyRepo.list();
      setCompanies(list);
      setDraftAccess(buildDraftFromCompanies(list));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể tải danh sách công ty để cấu hình phân quyền.'
      );
    } finally {
      setLoadingCompanies(false);
    }
  }, [buildDraftFromCompanies]);

  const reloadAll = useCallback(async () => {
    setError('');
    await Promise.all([loadUsers(), loadCompanies()]);
  }, [loadUsers, loadCompanies]);

  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    setError('');
    setNotice('');
    setConfirmDeleteEmail(null);
    setSelectedEmployeeEmail('');
    setOwnerFilter('ALL');
    setCompanySearch('');
    void reloadAll();
  }, [isOpen, isAdmin, reloadAll]);

  const userByEmail = useMemo(() => {
    const map = new Map<string, AllowedUser>();
    for (const u of users) {
      map.set(normalizeEmail(u.email), u);
    }
    return map;
  }, [users]);

  const activeMembers = useMemo(
    () => users.filter((u) => u.role === 'member' && u.active),
    [users]
  );

  const allMembers = useMemo(() => users.filter((u) => u.role === 'member'), [users]);

  const activeUsersForOwnerSelect = useMemo(
    () => users.filter((u) => u.active),
    [users]
  );

  // Per-user company counts (owned + shared) for quick visibility in Tab 1
  const companyCountByEmail = useMemo(() => {
    const map = new Map<string, { owned: number; shared: number }>();
    for (const c of companies) {
      const owner = normalizeEmail(c.createdBy || '');
      if (owner) {
        const entry = map.get(owner) ?? { owned: 0, shared: 0 };
        entry.owned += 1;
        map.set(owner, entry);
      }
      for (const s of c.sharedWith || []) {
        const email = normalizeEmail(s);
        if (!email || email === owner) continue;
        const entry = map.get(email) ?? { owned: 0, shared: 0 };
        entry.shared += 1;
        map.set(email, entry);
      }
    }
    return map;
  }, [companies]);

  // Distinct owners for Tab 2 filter dropdown
  const distinctOwners = useMemo(() => {
    const set = new Set<string>();
    let hasUnassigned = false;
    for (const c of companies) {
      const owner = normalizeEmail(draftAccess[c.id]?.createdBy ?? c.createdBy ?? '');
      if (owner) set.add(owner);
      else hasUnassigned = true;
    }
    return {
      emails: Array.from(set).sort(),
      hasUnassigned,
    };
  }, [companies, draftAccess]);

  // Filtered companies in Tab 2
  const filteredCompanies = useMemo(() => {
    const q = removeDiacritics(companySearch).toLowerCase().trim();
    return companies.filter((c) => {
      const draft = draftAccess[c.id];
      const owner = normalizeEmail(draft?.createdBy ?? c.createdBy ?? '');

      if (ownerFilter === '__UNASSIGNED__') {
        if (owner) return false;
      } else if (ownerFilter !== 'ALL') {
        if (owner !== ownerFilter) return false;
      }

      if (!q) return true;
      const hay = removeDiacritics(
        `${c.tenVietTat} ${c.tenCongTy} ${c.mst} ${owner} ${c.createdByName || ''}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [companies, draftAccess, ownerFilter, companySearch]);

  // Compute dirty patches comparing draftAccess vs saved companies
  const dirtyPatches = useMemo<CompanyAccessControlPatch[]>(() => {
    const patches: CompanyAccessControlPatch[] = [];
    for (const c of companies) {
      const draft = draftAccess[c.id];
      if (!draft) continue;

      const origOwner = normalizeEmail(c.createdBy || '');
      const origShared = Array.from(
        new Set(
          (c.sharedWith || []).map((e) => normalizeEmail(e)).filter((e) => e && e !== origOwner)
        )
      ).sort();

      const nextOwner = normalizeEmail(draft.createdBy || '');
      const nextShared = Array.from(
        new Set(draft.sharedWith.map((e) => normalizeEmail(e)).filter((e) => e && e !== nextOwner))
      ).sort();

      const ownerChanged = nextOwner !== origOwner && Boolean(nextOwner);
      const sharedChanged = !sameStringSet(origShared, nextShared);

      if (ownerChanged || sharedChanged) {
        const ownerProfile = nextOwner ? userByEmail.get(nextOwner) : undefined;
        patches.push({
          companyId: c.id,
          sharedWith: nextShared,
          ...(ownerChanged
            ? {
                createdBy: nextOwner,
                createdByName: ownerProfile?.displayName || nextOwner,
              }
            : {}),
        });
      }
    }
    return patches;
  }, [companies, draftAccess, userByEmail]);

  const dirtyCompanyIds = useMemo(
    () => new Set(dirtyPatches.map((p) => p.companyId)),
    [dirtyPatches]
  );

  // Summary for selected employee quick-filter mode in Tab 2
  const selectedEmployeeStats = useMemo(() => {
    if (!selectedEmployeeEmail) return null;
    const email = normalizeEmail(selectedEmployeeEmail);
    let owned = 0;
    let shared = 0;
    for (const c of companies) {
      const draft = draftAccess[c.id];
      const owner = normalizeEmail(draft?.createdBy ?? c.createdBy ?? '');
      const sharedList = draft?.sharedWith ?? c.sharedWith ?? [];
      if (owner === email) {
        owned += 1;
      } else if (sharedList.includes(email)) {
        shared += 1;
      }
    }
    return {
      email,
      displayName: userByEmail.get(email)?.displayName || email,
      owned,
      shared,
      totalAccessible: owned + shared,
      totalCompanies: companies.length,
    };
  }, [selectedEmployeeEmail, companies, draftAccess, userByEmail]);

  if (!isOpen || !isAdmin) return null;

  // --- Tab 1 Handlers ---
  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const normalized = normalizeEmail(emailInput);
    if (!isValidEmailAddress(normalized)) {
      setError('Vui lòng nhập địa chỉ Gmail hợp lệ (VD: ketoan1@gmail.com).');
      return;
    }

    setBusy(true);
    try {
      await upsertAllowedUser({
        email: normalized,
        displayName: nameInput.trim() || normalized.split('@')[0],
        role: roleInput,
        active: true,
        addedBy: currentEmail || 'admin',
      });
      setEmailInput('');
      setNameInput('');
      setRoleInput('member');
      setNotice(
        `Đã cấp quyền truy cập Online cho ${normalized} (${
          roleInput === 'admin' ? 'Quản trị viên chính' : 'Nhân viên'
        }).`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thêm Gmail vào danh sách.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (target: AllowedUser) => {
    if (target.email === currentEmail) {
      setError('Bạn không thể tự tạm khóa tài khoản quản trị viên đang đăng nhập.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await toggleAllowedUserActive(target.email, !target.active);
      setNotice(
        !target.active
          ? `Đã mở lại quyền Online cho ${target.email}.`
          : `Đã tạm khóa quyền Online của ${target.email}.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái tài khoản.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeRole = async (target: AllowedUser, nextRole: AllowedUserRole) => {
    if (target.email === currentEmail && nextRole !== 'admin') {
      setError('Bạn không thể tự hạ quyền quản trị viên của chính mình.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await upsertAllowedUser({
        email: target.email,
        displayName: target.displayName,
        role: nextRole,
        active: target.active,
        addedBy: target.addedBy || currentEmail,
      });
      setNotice(
        `Đã đổi vai trò của ${target.email} thành ${
          nextRole === 'admin' ? 'Quản trị viên chính (Admin)' : 'Nhân viên (Member)'
        }.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đổi vai trò.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (email: string) => {
    if (email === currentEmail) {
      setError('Bạn không thể tự xóa quyền của tài khoản đang đăng nhập.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteAllowedUser(email);
      setConfirmDeleteEmail(null);
      setNotice(`Đã thu hồi quyền truy cập Online của ${email}.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa Gmail khỏi danh sách.');
    } finally {
      setBusy(false);
    }
  };

  // --- Tab 2 Data Access Matrix Handlers ---
  const toggleShareMember = (companyId: string, memberEmail: string) => {
    const email = normalizeEmail(memberEmail);
    setDraftAccess((prev) => {
      const cur = prev[companyId] ?? { createdBy: '', sharedWith: [] };
      if (cur.createdBy === email) return prev; // Owner is locked
      const exists = cur.sharedWith.includes(email);
      const nextShared = exists
        ? cur.sharedWith.filter((e) => e !== email)
        : [...cur.sharedWith, email].sort();
      return {
        ...prev,
        [companyId]: { ...cur, sharedWith: nextShared },
      };
    });
  };

  const handleChangeCompanyOwner = (companyId: string, nextOwnerEmail: string) => {
    const cleanOwner = normalizeEmail(nextOwnerEmail);
    setDraftAccess((prev) => {
      const cur = prev[companyId] ?? { createdBy: '', sharedWith: [] };
      const nextShared = cur.sharedWith.filter((e) => e !== cleanOwner);
      return {
        ...prev,
        [companyId]: {
          createdBy: cleanOwner,
          sharedWith: nextShared,
        },
      };
    });
  };

  const handleBulkToggleForSelectedEmployee = (grant: boolean) => {
    if (!selectedEmployeeEmail) return;
    const email = normalizeEmail(selectedEmployeeEmail);
    setDraftAccess((prev) => {
      const next = { ...prev };
      for (const comp of filteredCompanies) {
        const cur = next[comp.id] ?? {
          createdBy: normalizeEmail(comp.createdBy || ''),
          sharedWith: (comp.sharedWith || []).map(normalizeEmail),
        };
        if (cur.createdBy === email) continue; // Keep owner untouched
        const filtered = cur.sharedWith.filter((e) => e !== email);
        next[comp.id] = {
          ...cur,
          sharedWith: grant ? [...filtered, email].sort() : filtered,
        };
      }
      return next;
    });
  };

  const handleResetMatrixDraft = () => {
    setDraftAccess(buildDraftFromCompanies(companies));
    setNotice('');
    setError('');
  };

  const handleSaveAccessMatrix = async () => {
    if (dirtyPatches.length === 0) return;
    setSavingMatrix(true);
    setError('');
    setNotice('');
    try {
      const count = await updateCompaniesAccessControlBatch(dirtyPatches);
      clearFirebaseStatsSessionCache();
      await loadCompanies();
      await onPermissionsSaved?.();
      setNotice(
        `Đã lưu cấu hình phân quyền dữ liệu thành công cho ${count} công ty trên Firebase Firestore.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu cấu hình phân quyền dữ liệu lên Firestore.'
      );
    } finally {
      setSavingMatrix(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Quản lý Tài khoản Gmail &amp; Phân quyền Dữ liệu — {workspaceName}
              </h2>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                Cô lập dữ liệu theo người tạo &amp; phân quyền tập trung bởi Quản trị viên chính
                {projectId ? ` · Project: ${projectId}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingUsers || loadingCompanies || savingMatrix || busy}
              onClick={() => void reloadAll()}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  loadingUsers || loadingCompanies ? 'animate-spin' : ''
                }`}
              />
              Tải lại
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2-Tab Navigation */}
        <div className="px-6 border-b border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('USERS');
                setError('');
                setNotice('');
              }}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'USERS'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4" />
              Tab 1: Danh sách Tài khoản Gmail ({users.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('DATA_ACCESS');
                setError('');
                setNotice('');
              }}
              className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'DATA_ACCESS'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-4 h-4" />
              Tab 2: Phân quyền xem Dữ liệu theo Công ty ({companies.length})
              {dirtyPatches.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded">
                  {dirtyPatches.length} chưa lưu
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Feedback Banners */}
        {(error || notice) && (
          <div className="px-6 pt-3.5 space-y-2">
            {error && (
              <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError('')}
                  className="text-red-500 hover:text-red-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {notice && (
              <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNotice('')}
                  className="text-emerald-600 hover:text-emerald-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 1: ALLOWED USERS ==================== */}
        {activeTab === 'USERS' && (
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            {/* Access-Control Policy Summary */}
            <div className="flex items-start gap-2.5 p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg text-xs text-blue-950">
              <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-semibold text-blue-900">
                  Nguyên tắc cô lập dữ liệu &amp; phân quyền trên hệ thống Online:
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-blue-900/90">
                  <li>
                    <strong>Quản trị viên chính (Admin):</strong> Nhìn thấy toàn bộ công ty của tất
                    cả tài khoản, biết rõ Gmail nào tạo công ty nào, và cấp/thu hồi quyền xem dữ
                    liệu tại <strong>Tab 2</strong>.
                  </li>
                  <li>
                    <strong>Nhân viên (Member):</strong> Khi đăng nhập chỉ nhìn thấy{' '}
                    <strong>công ty do chính Gmail đó tạo ra</strong> và{' '}
                    <strong>các công ty được Quản trị viên chia sẻ</strong>. Tuyệt đối không thấy dữ
                    liệu của tài khoản Gmail khác.
                  </li>
                </ul>
              </div>
            </div>

            {/* Add Gmail form */}
            <form
              onSubmit={handleAddUser}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-4 bg-slate-50 border border-slate-200 rounded-lg items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Địa chỉ Gmail *
                </label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="ketoan1@gmail.com"
                  className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Vai trò phân quyền
                </label>
                <select
                  value={roleInput}
                  onChange={(e) => setRoleInput(e.target.value as AllowedUserRole)}
                  className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
                >
                  <option value="member">Nhân viên (Member)</option>
                  <option value="admin">Quản trị viên chính (Admin)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-8 flex items-center justify-center gap-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cấp quyền
                </button>
              </div>
            </form>

            {/* Allowed users table */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3.5 font-semibold">Gmail &amp; Họ tên</th>
                    <th className="py-2.5 px-3 font-semibold">Vai trò</th>
                    <th className="py-2.5 px-3 font-semibold">Phạm vi dữ liệu</th>
                    <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                    <th className="py-2.5 px-3.5 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingUsers && users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Đang tải danh sách Gmail từ Firestore...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Chưa có Gmail nào trong danh sách cấp quyền.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const isSelf = u.email === currentEmail;
                      const counts = companyCountByEmail.get(u.email) ?? { owned: 0, shared: 0 };
                      return (
                        <tr key={u.email} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3.5">
                            <div className="font-mono font-medium text-slate-900">
                              {u.email}
                              {isSelf && (
                                <span className="ml-2 text-[10px] font-sans font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                                  Bạn
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {u.displayName} · Thêm bởi {u.addedBy}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              disabled={busy || isSelf}
                              value={u.role}
                              onChange={(e) =>
                                void handleChangeRole(u, e.target.value as AllowedUserRole)
                              }
                              className="h-7 px-2 text-xs border border-slate-200 rounded bg-white disabled:opacity-60"
                            >
                              <option value="member">Nhân viên (Member)</option>
                              <option value="admin">Quản trị viên chính (Admin)</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            {u.role === 'admin' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded">
                                Toàn bộ ({companies.length} công ty)
                              </span>
                            ) : (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] text-slate-700">
                                  Tự tạo: <strong className="tabular-nums">{counts.owned}</strong> ·
                                  Được chia sẻ:{' '}
                                  <strong className="tabular-nums text-blue-700">
                                    {counts.shared}
                                  </strong>
                                </span>
                                {u.active && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedEmployeeEmail(u.email);
                                      setActiveTab('DATA_ACCESS');
                                    }}
                                    className="text-[11px] font-medium text-blue-700 hover:underline"
                                  >
                                    Phân quyền →
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {u.active ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <UserCheck className="w-3.5 h-3.5" />
                                Đang hoạt động
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <UserX className="w-3.5 h-3.5" />
                                Đã tạm khóa
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {!isSelf && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleActive(u)}
                                  className="h-7 px-2.5 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded"
                                >
                                  {u.active ? 'Tạm khóa' : 'Mở khóa'}
                                </button>
                              )}
                              {!isSelf &&
                                (confirmDeleteEmail === u.email ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDelete(u.email)}
                                    className="h-7 px-2.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                                  >
                                    Xác nhận xóa
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteEmail(u.email)}
                                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                                    title="Thu hồi quyền"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: DATA ACCESS MATRIX ==================== */}
        {activeTab === 'DATA_ACCESS' && (
          <>
            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Top Quick Filter Bar */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                {/* Filter 1: Quick configure by Employee Gmail */}
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Lọc / Cấu hình nhanh theo Nhân viên (Gmail)
                  </label>
                  <select
                    value={selectedEmployeeEmail}
                    onChange={(e) => setSelectedEmployeeEmail(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="">-- Hiển thị tất cả nhân viên ({activeMembers.length}) --</option>
                    {allMembers.map((m) => (
                      <option key={m.email} value={m.email}>
                        {m.email} ({m.displayName})
                        {!m.active ? ' [Đã khóa]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Filter 2: Filter by Creator / Owner */}
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Lọc theo Tài khoản tạo (Chủ sở hữu)
                  </label>
                  <select
                    value={ownerFilter}
                    onChange={(e) => setOwnerFilter(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="ALL">Tất cả người tạo ({companies.length} công ty)</option>
                    {distinctOwners.hasUnassigned && (
                      <option value="__UNASSIGNED__">Chưa gán chủ sở hữu (Dữ liệu cũ)</option>
                    )}
                    {distinctOwners.emails.map((email) => (
                      <option key={email} value={email}>
                        {email}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Filter 3: Search by Company / MST */}
                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Tìm kiếm Công ty / MST / Gmail
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Nhập tên viết tắt, MST hoặc Gmail..."
                      className="w-full h-8 pl-8 pr-7 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                    />
                    {companySearch && (
                      <button
                        type="button"
                        onClick={() => setCompanySearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Selected Employee Quick Bulk Action Bar */}
              {selectedEmployeeStats && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs">
                  <div className="flex items-center gap-2 text-blue-950">
                    <UserCog className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>
                      Đang cấu hình cho{' '}
                      <strong className="font-mono">{selectedEmployeeStats.email}</strong> (
                      {selectedEmployeeStats.displayName}): được xem{' '}
                      <strong className="tabular-nums">
                        {selectedEmployeeStats.totalAccessible}/{selectedEmployeeStats.totalCompanies}
                      </strong>{' '}
                      công ty ({selectedEmployeeStats.owned} tự tạo ·{' '}
                      {selectedEmployeeStats.shared} được chia sẻ).
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleBulkToggleForSelectedEmployee(true)}
                      className="h-7 px-2.5 text-[11px] font-semibold text-blue-800 bg-white border border-blue-300 hover:bg-blue-100 rounded"
                    >
                      Chọn tất cả ({filteredCompanies.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkToggleForSelectedEmployee(false)}
                      className="h-7 px-2.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                    >
                      Bỏ chia sẻ tất cả
                    </button>
                  </div>
                </div>
              )}

              {activeMembers.length === 0 && (
                <div className="flex items-center gap-2 px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Chưa có tài khoản <strong>Nhân viên (Member)</strong> nào đang hoạt động. Bạn
                    có thể thêm Gmail nhân viên tại <strong>Tab 1</strong> rồi quay lại đây để chia
                    sẻ công ty. Các tài khoản <strong>Admin</strong> mặc định xem được toàn bộ dữ
                    liệu.
                  </span>
                </div>
              )}

              {/* Data Access Matrix Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3.5 font-semibold min-w-[210px]">
                          Công ty &amp; MST
                        </th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">
                          Tài khoản tạo (Chủ sở hữu)
                        </th>
                        <th className="py-2.5 px-3 font-semibold min-w-[280px]">
                          Các Gmail được cấp quyền xem &amp; làm việc
                        </th>
                        <th className="py-2.5 px-3 font-semibold min-w-[185px]">
                          Chuyển chủ sở hữu
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {loadingCompanies && companies.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-10 text-center text-slate-500">
                            Đang tải danh sách công ty từ Firebase Firestore...
                          </td>
                        </tr>
                      ) : filteredCompanies.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-10 text-center text-slate-500">
                            Không có công ty nào khớp bộ lọc hiện tại.
                          </td>
                        </tr>
                      ) : (
                        filteredCompanies.map((comp) => {
                          const draft = draftAccess[comp.id] ?? {
                            createdBy: normalizeEmail(comp.createdBy || ''),
                            sharedWith: (comp.sharedWith || []).map(normalizeEmail),
                          };
                          const ownerEmail = draft.createdBy;
                          const isDirty = dirtyCompanyIds.has(comp.id);
                          const membersToRender = selectedEmployeeEmail
                            ? allMembers.filter((m) => m.email === selectedEmployeeEmail)
                            : activeMembers;

                          // Include any inactive/removed email still stored in sharedWith so Admin can untick it
                          const extraSharedEmails = selectedEmployeeEmail
                            ? []
                            : draft.sharedWith.filter(
                                (email) =>
                                  email !== ownerEmail &&
                                  !membersToRender.some((m) => m.email === email)
                              );

                          return (
                            <tr
                              key={comp.id}
                              className={`align-top transition-colors ${
                                isDirty ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              {/* Column 1: Company & MST */}
                              <td className="py-3 px-3.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900">
                                    {comp.tenVietTat}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                    {comp.mst}
                                  </span>
                                  <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded">
                                    {comp.cheDoKeToan}
                                  </span>
                                  {isDirty && (
                                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 rounded">
                                      Đã sửa
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 whitespace-normal break-words leading-snug">
                                  {comp.tenCongTy}
                                </div>
                              </td>

                              {/* Column 2: Creator (Owner) */}
                              <td className="py-3 px-3">
                                {ownerEmail ? (
                                  <div className="space-y-0.5">
                                    <div className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                                      {ownerEmail}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {userByEmail.get(ownerEmail)?.displayName ||
                                        comp.createdByName ||
                                        ''}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                    Chưa gán (Dữ liệu cũ)
                                  </span>
                                )}
                              </td>

                              {/* Column 3: Shared Gmail Checkboxes */}
                              <td className="py-3 px-3">
                                {membersToRender.length === 0 && extraSharedEmails.length === 0 ? (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Chưa có tài khoản nhân viên
                                  </span>
                                ) : (
                                  <div className="flex flex-wrap gap-1.5">
                                    {membersToRender.map((m) => {
                                      const isOwner = ownerEmail === m.email;
                                      const isShared = draft.sharedWith.includes(m.email);
                                      const checked = isOwner || isShared;

                                      return (
                                        <label
                                          key={m.email}
                                          title={
                                            isOwner
                                              ? `${m.email} là chủ sở hữu công ty này nên luôn có quyền truy cập`
                                              : `Bấm để ${
                                                  checked ? 'thu hồi' : 'cấp'
                                                } quyền xem & làm việc cho ${m.email}`
                                          }
                                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors select-none ${
                                            isOwner
                                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 cursor-not-allowed'
                                              : checked
                                              ? 'bg-blue-50 border-blue-300 text-blue-900 cursor-pointer hover:bg-blue-100'
                                              : 'bg-white border-slate-200 text-slate-600 cursor-pointer hover:bg-slate-50'
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            disabled={isOwner || savingMatrix}
                                            onChange={() => toggleShareMember(comp.id, m.email)}
                                            className="rounded border-slate-300 text-blue-700 disabled:opacity-70"
                                          />
                                          <span className="font-mono">{m.email}</span>
                                          {isOwner && (
                                            <span className="inline-flex items-center gap-0.5 text-[10px] font-sans font-semibold text-emerald-700">
                                              <Lock className="w-2.5 h-2.5" />
                                              Chủ sở hữu
                                            </span>
                                          )}
                                        </label>
                                      );
                                    })}

                                    {extraSharedEmails.map((email) => (
                                      <label
                                        key={email}
                                        title="Gmail này đã tạm khóa hoặc bị xóa khỏi danh sách. Bỏ tick để dọn sạch."
                                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border bg-amber-50 border-amber-200 text-amber-900 text-[11px] cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked
                                          disabled={savingMatrix}
                                          onChange={() => toggleShareMember(comp.id, email)}
                                          className="rounded border-amber-300 text-amber-700"
                                        />
                                        <span className="font-mono">{email}</span>
                                        <span className="text-[10px] font-sans">(Đã khóa)</span>
                                      </label>
                                    ))}
                                  </div>
                                )}
                              </td>

                              {/* Column 4: Transfer Ownership */}
                              <td className="py-3 px-3">
                                <select
                                  disabled={savingMatrix}
                                  value={ownerEmail}
                                  onChange={(e) =>
                                    handleChangeCompanyOwner(comp.id, e.target.value)
                                  }
                                  className="w-full h-7 px-2 text-[11px] font-mono border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-600"
                                >
                                  {!ownerEmail && (
                                    <option value="">-- Chọn chủ sở hữu --</option>
                                  )}
                                  {ownerEmail &&
                                    !activeUsersForOwnerSelect.some(
                                      (u) => u.email === ownerEmail
                                    ) && <option value={ownerEmail}>{ownerEmail}</option>}
                                  {activeUsersForOwnerSelect.map((u) => (
                                    <option key={u.email} value={u.email}>
                                      {u.email} {u.role === 'admin' ? '(Admin)' : ''}
                                    </option>
                                  ))}
                                </select>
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

            {/* Sticky Save Footer for Tab 2 */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                {dirtyPatches.length > 0 ? (
                  <span className="font-semibold text-amber-800">
                    Có {dirtyPatches.length} công ty thay đổi phân quyền chưa lưu lên Firebase.
                  </span>
                ) : (
                  <span>
                    Tất cả phân quyền đã được đồng bộ · Quản trị viên chính luôn xem được toàn bộ
                    công ty.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {dirtyPatches.length > 0 && (
                  <button
                    type="button"
                    disabled={savingMatrix}
                    onClick={handleResetMatrixDraft}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Hoàn tác
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingMatrix || dirtyPatches.length === 0}
                  onClick={() => void handleSaveAccessMatrix()}
                  className="inline-flex items-center gap-1.5 h-8 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-45 rounded-lg transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingMatrix
                    ? 'Đang lưu lên Firebase...'
                    : `Lưu cấu hình phân quyền${
                        dirtyPatches.length > 0 ? ` (${dirtyPatches.length})` : ''
                      }`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
