import type { StandardStatementField } from './utils/bankStatementDetector';

export type AccountingRegime = 'TT99' | 'TT200' | 'TT133';
export type AccountingSoftwareTarget = 'MISA_AMIS' | 'MISA_SME' | 'SMART_PRO';
export type PartnerType = 'KH' | 'NCC' | 'KH_NCC';
export type RuleMatchType = 'KEYWORD' | 'COUNTERPARTY_STK';
export type InvoiceDirection = 'BAN_RA' | 'MUA_VAO';

export interface ColumnMappingConfig {
  headerRowIndex: number;
  columnMap: Partial<Record<StandardStatementField, number>>;
  detectedBankCode?: string;
  detectedBankName?: string;
}

export interface Company {
  id: string;
  mst: string;
  tenCongTy: string;
  tenVietTat: string;
  cheDoKeToan: AccountingRegime;
  createdBy?: string;
  createdByName?: string;
  sharedWith?: string[];
  createdAt: string;
  updatedAt: string;
}

export type StorageMode = 'LOCAL' | 'CLOUD';
export type AllowedUserRole = 'admin' | 'member';

export interface AllowedUser {
  email: string;
  displayName: string;
  role: AllowedUserRole;
  active: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankAccount {
  id: string;
  companyId: string;
  soTaiKhoan: string;
  tenNganHang: string;
  loaiTien: string;
  tyGiaMacDinh: number;
  tienToBaoCo: string;
  soTiepTheoBaoCo: number;
  tienToBaoNo: string;
  soTiepTheoBaoNo: number;
  soTiepTheoPhieuThu?: number;
  soTiepTheoPhieuChi?: number;
  soTiepTheoChuyenNoiBo?: number;
  phuongThucThanhToanMacDinh: string;
  columnMappingConfig?: ColumnMappingConfig;
  createdAt: string;
  updatedAt: string;
}

export interface Partner {
  id: string;
  companyId: string;
  maDoiTuong: string;
  mst: string;
  tenDoiTuong: string;
  loai: PartnerType;
  diaChi: string;
  dienThoai?: string;
  nhomKhNcc?: string;
  updatedAt: string;
}

export interface MappingRule {
  id: string;
  companyId: string;
  pattern: string;
  matchType: RuleMatchType;
  maDoiTuong: string;
  tkNoGoiY?: string;
  tkCoGoiY?: string;
  updatedAt: string;
}

export interface ReconciliationLog {
  id: string;
  companyId: string;
  bankAccountId: string;
  kyDoiChieu: string;
  soDuDauKy: number;
  soDuCuoiKy: number;
  tongDong: number;
  tyLeKhop: number;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  mst: string;
  tenDoiTuong: string;
  soHoaDon: string;
  kyHieu?: string;
  ngayHoaDon: string; // dd/mm/yyyy
  ngayTimestamp: number;
  tongTien: number;
  loai: InvoiceDirection;
}

export interface InvoiceSessionStats {
  buyCount: number;
  sellCount: number;
  excludedCancelledCount: number;
}

export interface ParsedStatementRow {
  rowIndex: number;
  transactionDate: string; // dd/mm/yyyy
  dateTimestamp: number;
  refNo: string;
  description: string;
  debit: number;
  credit: number;
  balance?: number;
  counterpartyAccount: string;
  counterpartyName: string;
  counterpartyBank: string;
}

export type NonInvoiceCategory =
  | 'PHI'
  | 'LAI'
  | 'THUE'
  | 'TRA_NO_VAY'
  | 'BHXH'
  | 'LUONG'
  | 'NOP_TIEN'
  | 'CHUYEN_NOI_BO'
  | 'RUT_TIEN';

export type MatchTier =
  | 'TIER1_NON_INVOICE'
  | 'TIER2_EXACT_1_1'
  | 'TIER2_AMBIGUOUS_AMOUNT'
  | 'TIER2_VARIANCE_SUGGESTED'
  | 'TIER3_BATCH_CONFIRMED'
  | 'TIER3_BATCH_SUGGESTED'
  | 'UNMATCHED';

export type VarianceKind =
  | 'FEE_OR_ROUNDING'
  | 'PARTIAL_PAYMENT'
  | 'INCOMPLETE_INVOICE_LIST';

export type PartnerMatchSource =
  | 'MST_INVOICE'     // Priority 1: Green - High
  | 'RULE_COMPANY'    // Priority 2: Blue - High
  | 'HINT_NAME_AUTO'  // Priority 3A: Light Blue - Unique name match >= 4 chars
  | 'FUZZY_NAME'      // Priority 3B: Amber - Needs review
  | 'MANUAL'          // User selected or created
  | 'NONE';

export interface ReconciledRow {
  id: string;
  rowIndex: number;
  transactionDate: string;
  dateTimestamp: number;
  refNo: string;
  description: string;
  debit: number;
  credit: number;
  balance?: number;
  counterpartyAccount: string;
  counterpartyName: string;
  counterpartyBank: string;

  // Tier matching
  matchTier: MatchTier;
  nonInvoiceCategory?: NonInvoiceCategory;
  matchedInvoices: InvoiceRecord[];
  suggestedBatchInvoices?: InvoiceRecord[];
  suggestedBatchVariance?: number;
  suggestedVarianceInvoices?: InvoiceRecord[];
  varianceKind?: VarianceKind;
  varianceAmount?: number;
  missingInvoiceNumbers?: string[];
  ambiguousInvoiceCandidates?: InvoiceRecord[];
  unmatchedReason?: string;
  matchNote: string;

  // Extracted statement metadata (Feature 1 & 2)
  counterpartyHint?: string;
  extractedMst?: string;
  extractedInvoiceNumbers?: string[];
  isContractNotInvoice?: boolean;
  isInstallmentHint?: boolean;
  installmentLabel?: string;

  // Partner mapping
  maDoiTuong: string;
  tenDoiTuong: string;
  mstDoiTuong: string;
  diaChiDoiTuong: string;
  partnerSource: PartnerMatchSource;
  partnerConfidence?: number; // 0-100 for fuzzy
  needsPartnerReview: boolean;
  partnerCandidates?: Partner[];

  // Accounting entries
  tkNo: string;
  tkCo: string;
  khoanMucCp: string;

  // Tax deduction risk warning
  taxRiskWarning?: string;
}

export interface ValidationIssue {
  rowId: string;
  rowIndex: number;
  type: 'MISSING_PARTNER_CODE' | 'TAX_DEDUCTION_RISK';
  message: string;
}

export interface ValidationSummary {
  openingBalance: number;
  expectedClosingBalance: number | null;
  computedClosingBalance: number;
  totalDebit: number;
  totalCredit: number;
  balanceVariance: number;
  hasBalanceError: boolean;
  missingPartnerRows: string[];
  taxRiskRows: string[];
  totalBlockingErrors: number;
  issues: ValidationIssue[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  scope: 'ALL' | 'SINGLE_COMPANY' | 'SELECTED_COMPANIES';
  companies: Company[];
  bankAccounts: BankAccount[];
  partners: Partner[];
  mappingRules: MappingRule[];
  reconciliationLogs: ReconciliationLog[];
}

export interface KeywordCategoryConfig {
  category: NonInvoiceCategory;
  label: string;
  keywords: string[];
  tkNoDefault?: string;
  tkCoDefault?: string;
}

export interface MisaExportConfig {
  softwareTarget: AccountingSoftwareTarget;
  soTaiKhoan: string;
  tenNganHang: string;
  loaiTien: string;
  tyGia: number;
  tienToBaoCo: string;
  soBatDauBaoCo: number;
  tienToBaoNo: string;
  soBatDauBaoNo: number;
  splitCashVouchers?: boolean;
  tienToPhieuThu?: string;
  soBatDauPhieuThu?: number;
  tienToPhieuChi?: string;
  soBatDauPhieuChi?: number;
  splitInternalTransfers?: boolean;
  tienToChuyenNoiBo?: string;
  soBatDauChuyenNoiBo?: number;
  phuongThucThanhToan: string;
  kyDoiChieu: string;
  exportMode: 'COMBINED' | 'SEPARATE';
  smartProLoaiCtBaoCo?: string;
  smartProLoaiCtBaoNo?: string;
  smartProLoaiCtPhieuThu?: string;
  smartProLoaiCtPhieuChi?: string;
  smartProLoaiCtChuyenNoiBo?: string;
  misaSmeSoSach?: 'Sổ tài chính' | 'Sổ quản trị';
}

export type FilterTab =
  | 'ALL'
  | 'MATCHED'
  | 'NEEDS_REVIEW'
  | 'ERRORS'
  | 'NON_INVOICE'
  | 'UNMATCHED';
