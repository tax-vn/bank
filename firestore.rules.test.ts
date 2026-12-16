/**
 * Payload-First Security TDD specification for firestore.rules (Dual-Mode Project Bank).
 * Verifies all 12 "Dirty Dozen" adversarial payloads must evaluate to PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: {
    uid: string;
    email?: string;
    email_verified?: boolean;
  } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified Email Spoof against admin check',
    actor: { uid: 'spoof-1', email: 'thongbao.khaithue@gmail.com', email_verified: false },
    operation: 'get',
    path: '/companies/comp-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unauthorized Gmail reading companies',
    actor: { uid: 'stranger-1', email: 'stranger@gmail.com', email_verified: true },
    operation: 'get',
    path: '/companies/comp-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Deactivated member (active: false) listing companies',
    actor: { uid: 'inactive-1', email: 'suspended@gmail.com', email_verified: true },
    operation: 'list',
    path: '/companies',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Member self-escalating role to admin in allowedUsers',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'update',
    path: '/allowedUsers/member@gmail.com',
    payload: { role: 'admin', active: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Non-admin PII read of another user in allowedUsers',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'get',
    path: '/allowedUsers/other@gmail.com',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-member read of another member company or subcollection',
    actor: { uid: 'member-2', email: 'member2@gmail.com', email_verified: true },
    operation: 'get',
    path: '/companies/comp-owned-by-member1/partners/p-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Member tampering with sharedWith or createdBy on company update',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'update',
    path: '/companies/comp-1',
    payload: {
      sharedWith: ['member2@gmail.com'],
      createdBy: 'member2@gmail.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shared non-owner member attempting to delete owner company',
    actor: { uid: 'member-2', email: 'member2@gmail.com', email_verified: true },
    operation: 'delete',
    path: '/companies/comp-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Shadow field injection on Company create',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'create',
    path: '/companies/comp-shadow',
    payload: {
      id: 'comp-shadow',
      mst: '0101234567',
      tenCongTy: 'Cong Ty A',
      tenVietTat: 'CTA',
      cheDoKeToan: 'TT99',
      createdBy: 'member@gmail.com',
      sharedWith: [],
      isSuperVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Cross-company companyId spoofing on partner create',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'create',
    path: '/companies/comp-1/partners/p-2',
    payload: {
      id: 'p-2',
      companyId: 'comp-2',
      maDoiTuong: 'KH002',
      mst: '0108888888',
      tenDoiTuong: 'Khach Hang 2',
      loai: 'KH',
      diaChi: '',
      dienThoai: '',
      nhomKhNcc: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value/size poisoning on partner update',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'update',
    path: '/companies/comp-1/partners/p-1',
    payload: {
      tenDoiTuong: 'A'.repeat(450),
      loai: 'INVALID_TYPE',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Enumeration attempt on companyMstRegistry or append-only log update',
    actor: { uid: 'member-1', email: 'member@gmail.com', email_verified: true },
    operation: 'list',
    path: '/companyMstRegistry',
    expected: 'PERMISSION_DENIED',
  },
];
