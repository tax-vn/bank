import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type { AllowedUser, AllowedUserRole } from '../types';
import {
  deleteAllowedUser,
  isValidEmailAddress,
  listAllowedUsers,
  normalizeEmail,
  toggleAllowedUserActive,
  upsertAllowedUser,
} from '../services/firebase/allowedUsersRepo';
import { useStorage } from '../contexts/StorageContext';

interface AllowedUsersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AllowedUsersModal({ isOpen, onClose }: AllowedUsersModalProps) {
  const { allowedUser, isAdmin, workspaceName, projectId } = useStorage();
  const [users, setUsers] = useState<AllowedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [roleInput, setRoleInput] = useState<AllowedUserRole>('member');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);

  const currentEmail = normalizeEmail(allowedUser?.email || '');

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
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
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    setError('');
    setNotice('');
    setConfirmDeleteEmail(null);
    void loadList();
  }, [isOpen, isAdmin, loadList]);

  if (!isOpen || !isAdmin) return null;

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
      setNotice(`Đã cấp quyền truy cập Online cho ${normalized}.`);
      await loadList();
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
      await loadList();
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
          nextRole === 'admin' ? 'Quản trị viên' : 'Thành viên'
        }.`
      );
      await loadList();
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
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa Gmail khỏi danh sách.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Quản lý Gmail truy cập Online — {workspaceName}
              </h2>
              <p className="text-xs text-slate-500">
                Chỉ những Gmail đang hoạt động trong danh sách này mới có thể đăng nhập dữ liệu dùng chung
                {projectId ? ` (Project: ${projectId})` : ''}.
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

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {error && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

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
                Vai trò
              </label>
              <select
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value as AllowedUserRole)}
                className="w-full h-8 px-2 text-xs border border-slate-200 rounded bg-white"
              >
                <option value="member">Thành viên kế toán</option>
                <option value="admin">Quản trị viên (Admin)</option>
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

          {/* List header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Users className="w-4 h-4 text-slate-500" />
              <span>Danh sách Gmail trong hệ thống ({users.length})</span>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadList()}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Tải lại
            </button>
          </div>

          {/* Allowed users table */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Gmail &amp; Họ tên</th>
                  <th className="py-2.5 px-3 font-medium">Vai trò</th>
                  <th className="py-2.5 px-3 font-medium">Trạng thái</th>
                  <th className="py-2.5 px-3 font-medium text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Đang tải danh sách Gmail từ Firestore...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Chưa có Gmail nào trong danh sách cấp quyền.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelf = u.email === currentEmail;
                    return (
                      <tr key={u.email} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-medium text-slate-900">
                            {u.email}
                            {isSelf && (
                              <span className="ml-2 text-[10px] font-sans font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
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
                            <option value="member">Thành viên</option>
                            <option value="admin">Quản trị viên</option>
                          </select>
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
                        <td className="py-2.5 px-3 text-right">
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
      </div>
    </div>
  );
}
