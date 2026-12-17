import type {
  AccountingRegime,
  BackupPayload,
  BankAccount,
  ColumnMappingConfig,
  Company,
  MappingRule,
  Partner,
  PartnerType,
  ReconciliationLog,
  RuleMatchType,
} from '../../types';

export interface CompanyInput {
  mst: string;
  tenCongTy: string;
  tenVietTat: string;
  cheDoKeToan: AccountingRegime;
}

export interface ICompanyRepo {
  list(): Promise<Company[]>;
  getById(id: string): Promise<Company | undefined>;
  getByMst(mst: string): Promise<Company | undefined>;
  create(input: CompanyInput): Promise<Company>;
  update(id: string, patch: Partial<CompanyInput>): Promise<Company>;
  removeCascade(id: string): Promise<void>;
}

export interface BankAccountInput {
  companyId: string;
  soTaiKhoan: string;
  tenNganHang: string;
  loaiTien?: string;
  tyGiaMacDinh?: number;
  tienToBaoCo?: string;
  soTiepTheoBaoCo?: number;
  tienToBaoNo?: string;
  soTiepTheoBaoNo?: number;
  soTiepTheoPhieuThu?: number;
  soTiepTheoPhieuChi?: number;
  soTiepTheoChuyenNoiBo?: number;
  phuongThucThanhToanMacDinh?: string;
  columnMappingConfig?: ColumnMappingConfig;
}

export interface IBankAccountRepo {
  listByCompany(companyId: string): Promise<BankAccount[]>;
  getById(id: string, companyId?: string): Promise<BankAccount | undefined>;
  create(input: BankAccountInput): Promise<BankAccount>;
  update(id: string, patch: Partial<BankAccountInput>, companyId?: string): Promise<BankAccount>;
  updateColumnMapping(
    id: string,
    config: ColumnMappingConfig,
    companyId?: string
  ): Promise<void>;
  updateVoucherCounters(
    id: string,
    soTiepTheoBaoCo: number,
    soTiepTheoBaoNo: number,
    companyId?: string,
    cashCounters?: {
      soTiepTheoPhieuThu?: number;
      soTiepTheoPhieuChi?: number;
      soTiepTheoChuyenNoiBo?: number;
    }
  ): Promise<void>;
  remove(id: string, companyId?: string): Promise<void>;
}

export interface PartnerInput {
  companyId: string;
  maDoiTuong: string;
  mst: string;
  tenDoiTuong: string;
  loai: PartnerType;
  diaChi: string;
  dienThoai?: string;
  nhomKhNcc?: string;
}

export interface IPartnerRepo {
  listByCompany(companyId: string): Promise<Partner[]>;
  countByCompany(companyId: string): Promise<number>;
  upsertPartner(input: PartnerInput): Promise<Partner>;
  bulkUpsert(companyId: string, items: Omit<PartnerInput, 'companyId'>[]): Promise<number>;
  replaceAll(companyId: string, items: Omit<PartnerInput, 'companyId'>[]): Promise<number>;
  deleteById(id: string, companyId?: string): Promise<void>;
}

export interface MappingRuleInput {
  companyId: string;
  pattern: string;
  matchType: RuleMatchType;
  maDoiTuong: string;
  tkNoGoiY?: string;
  tkCoGoiY?: string;
}

export interface IRuleRepo {
  listByCompany(companyId: string): Promise<MappingRule[]>;
  upsertRule(input: MappingRuleInput): Promise<MappingRule>;
  bulkUpsertRules(
    companyId: string,
    items: Omit<MappingRuleInput, 'companyId'>[]
  ): Promise<number>;
  deleteById(id: string, companyId?: string): Promise<void>;
}

export interface ReconciliationLogInput {
  companyId: string;
  bankAccountId: string;
  kyDoiChieu: string;
  soDuDauKy: number;
  soDuCuoiKy: number;
  tongDong: number;
  tyLeKhop: number;
}

export interface ILogRepo {
  listByCompany(companyId: string): Promise<ReconciliationLog[]>;
  addLog(input: ReconciliationLogInput): Promise<ReconciliationLog>;
  deleteById(id: string, companyId?: string): Promise<void>;
}

export interface RestoreResult {
  companies: number;
  bankAccounts: number;
  partners: number;
  mappingRules: number;
  reconciliationLogs: number;
}

export interface IBackupService {
  exportBackup(companyIds?: string | string[]): Promise<BackupPayload>;
  downloadBackupJson(payload: BackupPayload, filePrefix?: string): void;
  validatePayload(raw: unknown): BackupPayload;
  restoreBackup(payload: BackupPayload, mode: 'MERGE' | 'OVERWRITE'): Promise<RestoreResult>;
  getStats(): Promise<RestoreResult>;
}

export interface IStorageRepositories {
  companyRepo: ICompanyRepo;
  bankAccountRepo: IBankAccountRepo;
  partnerRepo: IPartnerRepo;
  ruleRepo: IRuleRepo;
  logRepo: ILogRepo;
  backupService: IBackupService;
}
