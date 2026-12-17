import type {
  AccountingRegime,
  BankAccount,
  InvoiceRecord,
  KeywordCategoryConfig,
  MappingRule,
  NonInvoiceCategory,
  ParsedStatementRow,
  Partner,
  ReconciledRow,
  ValidationIssue,
  ValidationSummary,
  VarianceKind,
} from '../types';
import {
  calculateCompanyMatchScore,
  calculateHintPartnerScore,
  formatCurrencyVN,
  normalizeCompanyName,
  normalizeTextUpper,
} from './normalizeVN';
import {
  extractStatementMetadata,
  normalizeInvoiceNo,
  validateKeywordRulePattern,
  type ExtractedStatementInfo,
} from './invoiceExtractor';
import { generateId } from '../services/storage/db';

export const DEFAULT_KEYWORD_CONFIGS: KeywordCategoryConfig[] = [
  {
    category: 'THUE',
    label: 'Nộp thuế NSNN',
    keywords: [
      'NTDT',
      'KBNN',
      'NSNN',
      'NOP THUE',
      'THUE GTGT',
      'THUE TNDN',
      'THUE TNCN',
      'MON BAI',
      'KHO BAC',
      'THUE',
    ],
    tkNoDefault: '33311',
    tkCoDefault: '1121',
  },
  {
    category: 'TRA_NO_VAY',
    label: 'Trả nợ vay',
    keywords: [
      'HD VAY',
      'VAY XE',
      'TRA NO VAY',
      'TRA GOC VAY',
      'LAI VAY',
      'GOC VAY',
      'NO VAY',
      'HOP DONG VAY',
      'HOP DONG TIN DUNG',
      'HD TD',
    ],
    tkNoDefault: '3411',
    tkCoDefault: '1121',
  },
  {
    category: 'CHUYEN_NOI_BO',
    label: 'Chuyển khoản nội bộ',
    keywords: [
      'CK NOI BO',
      'CHUYEN NOI BO',
      'CHUYEN TIEN NOI BO',
      'CHUYEN KHOAN NOI BO',
      'DIEU CHUYEN NOI BO',
    ],
    tkNoDefault: '1121',
    tkCoDefault: '1121',
  },
  {
    category: 'BHXH',
    label: 'Bảo hiểm xã hội',
    keywords: ['BHXH', 'BAO HIEM XA HOI', 'BHYT', 'BHTN'],
    tkNoDefault: '3383',
    tkCoDefault: '1121',
  },
  {
    category: 'LUONG',
    label: 'Chi lương nhân viên',
    keywords: ['LUONG', 'CHI LUONG', 'TRA LUONG', 'THANH TOAN LUONG', 'SALARY'],
    tkNoDefault: '',
    tkCoDefault: '1121',
  },
  {
    category: 'PHI',
    label: 'Phí ngân hàng',
    keywords: [
      'PHI',
      'PHI CHUYEN',
      'PHI GIAO DICH',
      'PHI QUAN LY',
      'PHI DICH VU',
      'PHI SMS',
      'PHI THUONG NIEN',
      'CHARGE',
      'FEE',
    ],
    tkNoDefault: '',
    tkCoDefault: '1121',
  },
  {
    category: 'LAI',
    label: 'Lãi tiền gửi',
    keywords: ['LAI', 'LAI TIEN GUI', 'TRA LAI', 'LAI NHAP GOC', 'INTEREST'],
    tkNoDefault: '1121',
    tkCoDefault: '515',
  },
  {
    category: 'NOP_TIEN',
    label: 'Nộp tiền mặt vào TK',
    keywords: ['NOP TIEN', 'NOP TIEN MAT', 'NOP TM'],
    tkNoDefault: '1121',
    tkCoDefault: '1111',
  },
  {
    category: 'RUT_TIEN',
    label: 'Rút tiền mặt',
    keywords: ['RUT TIEN', 'RUT TIEN MAT', 'RUT TM', 'SEC RUT TIEN'],
    tkNoDefault: '1111',
    tkCoDefault: '1121',
  },
];

const TIER1_STORAGE_PREFIX = 'snh_tier1_rules_';

export function loadTier1KeywordConfigs(companyId?: string): KeywordCategoryConfig[] {
  if (!companyId || typeof window === 'undefined') {
    return DEFAULT_KEYWORD_CONFIGS.map((c) => ({ ...c, keywords: [...c.keywords] }));
  }
  try {
    const raw = window.localStorage.getItem(`${TIER1_STORAGE_PREFIX}${companyId}`);
    if (!raw) {
      return DEFAULT_KEYWORD_CONFIGS.map((c) => ({ ...c, keywords: [...c.keywords] }));
    }
    const parsed = JSON.parse(raw) as KeywordCategoryConfig[];
    if (!Array.isArray(parsed)) {
      return DEFAULT_KEYWORD_CONFIGS.map((c) => ({ ...c, keywords: [...c.keywords] }));
    }
    // Merge with defaults to guarantee any newly introduced categories (like TRA_NO_VAY) always exist
    const byCat = new Map(parsed.map((item) => [item.category, item]));
    return DEFAULT_KEYWORD_CONFIGS.map((def) => {
      const saved = byCat.get(def.category);
      if (!saved) return { ...def, keywords: [...def.keywords] };
      return {
        ...def,
        ...saved,
        keywords:
          Array.isArray(saved.keywords) && saved.keywords.length > 0
            ? saved.keywords
            : [...def.keywords],
      };
    });
  } catch {
    return DEFAULT_KEYWORD_CONFIGS.map((c) => ({ ...c, keywords: [...c.keywords] }));
  }
}

export function saveTier1KeywordConfigs(
  companyId: string,
  configs: KeywordCategoryConfig[]
): void {
  if (!companyId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${TIER1_STORAGE_PREFIX}${companyId}`, JSON.stringify(configs));
  } catch {
    // Ignore storage quota errors
  }
}

export function suggestDefaultAccounts(
  regime: AccountingRegime,
  isCredit: boolean,
  category?: NonInvoiceCategory,
  descriptionUpper?: string,
  categoryConfig?: KeywordCategoryConfig
): { tkNo: string; tkCo: string } {
  const customNo = categoryConfig?.tkNoDefault?.trim();
  const customCo = categoryConfig?.tkCoDefault?.trim();
  const d = descriptionUpper || '';

  if (category === 'PHI') {
    // TT99 & TT200: 6427 (Chi phí dịch vụ mua ngoài); TT133: 6422 (Chi phí quản lý DN)
    return {
      tkNo: customNo || (regime === 'TT133' ? '6422' : '6427'),
      tkCo: customCo || '1121',
    };
  }
  if (category === 'LAI') {
    return {
      tkNo: customNo || '1121',
      tkCo: customCo || '515',
    };
  }
  if (category === 'THUE') {
    let tkNo = customNo || '33311';
    if (d.includes('TNDN')) tkNo = '3334';
    else if (d.includes('TNCN')) tkNo = '3335';
    else if (d.includes('MON BAI')) tkNo = regime === 'TT99' ? '3339' : '3338';
    else if (d.includes('LE PHI') || d.includes('PHI NHA NUOC')) tkNo = '3339';
    return { tkNo, tkCo: customCo || '1121' };
  }
  if (category === 'TRA_NO_VAY') {
    const isInterestOnly =
      d.includes('LAI VAY') && !d.includes('GOC VAY') && !d.includes('TRA GOC');
    return {
      tkNo: isInterestOnly ? '635' : customNo || '3411',
      tkCo: customCo || '1121',
    };
  }
  if (category === 'BHXH') {
    let tkNo = customNo || '3383';
    if (d.includes('BHYT') && !d.includes('BHXH')) tkNo = '3384';
    else if (d.includes('BHTN') && !d.includes('BHXH')) tkNo = '3386';
    else if (d.includes('CONG DOAN') || d.includes('KPCD')) tkNo = '3382';
    return { tkNo, tkCo: customCo || '1121' };
  }
  if (category === 'LUONG') {
    // TT99 & TT133 dùng TK cấp 1 linh hoạt 334; TT200 dùng chi tiết 3341
    return {
      tkNo: customNo || (regime === 'TT200' ? '3341' : '334'),
      tkCo: customCo || '1121',
    };
  }
  if (category === 'NOP_TIEN') {
    return { tkNo: customNo || '1121', tkCo: customCo || '1111' };
  }
  if (category === 'RUT_TIEN') {
    return { tkNo: customNo || '1111', tkCo: customCo || '1121' };
  }
  if (category === 'CHUYEN_NOI_BO') {
    return { tkNo: customNo || '1121', tkCo: customCo || '1121' };
  }

  return isCredit ? { tkNo: '1121', tkCo: '131' } : { tkNo: '331', tkCo: '1121' };
}

function hasWholeWordOrPhrase(haystack: string, keyword: string): boolean {
  const kw = normalizeTextUpper(keyword);
  if (!kw) return false;
  return ` ${haystack} `.includes(` ${kw} `);
}

const RENT_GUARD_RE =
  /\b(?:HD\s+THUE|HOP\s+DONG\s+THUE|THUE\s+NHA|THUE\s+XE|THUE\s+KHO|THUE\s+MAT\s+BANG|THUE\s+VAN\s+PHONG|THUE\s+VP|THUE\s+MAY|CHO\s+THUE)\b/;

function detectNonInvoiceCategory(
  row: ParsedStatementRow,
  extracted: ExtractedStatementInfo,
  keywordConfigs: KeywordCategoryConfig[]
): { category: NonInvoiceCategory; label: string; config: KeywordCategoryConfig } | null {
  const descUpper = normalizeTextUpper(extracted.cleanedWithoutTail || row.description);
  const isCredit = row.credit > 0;
  const isDebit = row.debit > 0;

  // Tránh nhận nhầm hóa đơn thương mại rõ ràng (nhưng KHÔNG chặn hợp đồng vay HD VAY)
  const mentionsCommercialInvoice =
    extracted.invoiceNumbers.length > 0 && !extracted.isContractNotInvoice;

  for (const cfg of keywordConfigs) {
    // Direction sanity guard
    if (cfg.category === 'LAI' && !isCredit) continue;
    if (cfg.category === 'NOP_TIEN' && !isCredit) continue;
    if (
      (cfg.category === 'PHI' ||
        cfg.category === 'THUE' ||
        cfg.category === 'TRA_NO_VAY' ||
        cfg.category === 'BHXH' ||
        cfg.category === 'LUONG' ||
        cfg.category === 'RUT_TIEN') &&
      !isDebit
    ) {
      continue;
    }

    for (const kw of cfg.keywords) {
      const kwNorm = normalizeTextUpper(kw);
      if (!kwNorm || !hasWholeWordOrPhrase(descUpper, kwNorm)) continue;

      // Bảo vệ: từ đơn "THUE" không được bắt nhầm tiền "THUÊ NHÀ / THUÊ XE / HD THUÊ"
      if (cfg.category === 'THUE' && kwNorm === 'THUE' && RENT_GUARD_RE.test(descUpper)) {
        continue;
      }

      // Bảo vệ: từ đơn "PHI" hoặc "LAI" khi đã có số hóa đơn thương mại rõ ràng
      if (mentionsCommercialInvoice && (kwNorm === 'PHI' || kwNorm === 'LAI')) continue;

      // Bảo vệ: từ đơn "PHI" với giao dịch lớn > 5 triệu không có ngữ cảnh phí ngân hàng
      if (
        cfg.category === 'PHI' &&
        kwNorm === 'PHI' &&
        row.debit > 5_000_000 &&
        !descUpper.includes('NGAN HANG') &&
        !descUpper.includes('CHUYEN') &&
        !descUpper.includes('GIAO DICH') &&
        !descUpper.includes('QUAN LY') &&
        !descUpper.includes('DICH VU')
      ) {
        continue;
      }

      return { category: cfg.category, label: cfg.label, config: cfg };
    }
  }
  return null;
}

function descriptionContainsInvoiceNo(
  descUpper: string,
  extractedInvoiceNumbers: string[],
  invoiceNo: string
): boolean {
  const normInv = normalizeInvoiceNo(invoiceNo);
  if (!normInv) return false;
  // Nếu sao kê đã tách rõ danh sách số HĐ sau cụm HD/HOA DON/INVOICE,
  // chỉ đối chiếu trong đúng danh sách đó để tránh khớp nhầm ngày/tháng/năm trong diễn giải.
  if (extractedInvoiceNumbers.length > 0) {
    return extractedInvoiceNumbers.includes(normInv);
  }

  // Trường hợp sao kê ghi số HĐ trần không kèm tiền tố HD: yêu cầu >= 4 ký tự và không phải năm (2020-2035)
  if (/^20[2-3]\d$/.test(normInv)) return false;
  const cleanInv = invoiceNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleanInv.length >= 4 && descUpper.includes(cleanInv)) return true;
  if (normInv.length >= 4) {
    const re = new RegExp(`(^|[^0-9])0*${normInv}([^0-9]|$)`);
    if (re.test(descUpper)) return true;
  }
  return false;
}

/**
 * Tìm tổ hợp khớp tổng tiền đúng bằng targetAmount khi một MST có danh sách số HĐ cụ thể
 * (VD: CAC HD 1907, 1942, 1943 -> lấy đúng mỗi số HĐ 1 bản ghi cộng lại bằng targetAmount).
 */
function pickExactInvoicesForExtractedList(
  groupInvoices: InvoiceRecord[],
  extractedNums: string[],
  targetAmount: number
): InvoiceRecord[] | null {
  // Gom theo số hóa đơn chuẩn hóa trong cùng MST
  const byNo = new Map<string, InvoiceRecord[]>();
  for (const inv of groupInvoices) {
    const norm = normalizeInvoiceNo(inv.soHoaDon);
    const arr = byNo.get(norm) || [];
    arr.push(inv);
    byNo.set(norm, arr);
  }

  // Chỉ xét các số HĐ thực sự tồn tại trong nhóm MST này
  const presentBuckets: InvoiceRecord[][] = [];
  for (const num of extractedNums) {
    const list = byNo.get(num);
    if (list && list.length > 0) {
      presentBuckets.push(list);
    }
  }

  if (presentBuckets.length === 0) return null;

  // Trường hợp phổ biến nhất: mỗi số HĐ có đúng 1 hóa đơn trong nhóm MST
  if (presentBuckets.every((b) => b.length === 1)) {
    const all = presentBuckets.map((b) => b[0]);
    const total = all.reduce((s, inv) => s + inv.tongTien, 0);
    if (Math.abs(total - targetAmount) < 1) {
      return all;
    }
  }

  // Trường hợp có hóa đơn trùng số trong nhóm (hoặc sao kê liệt kê thừa/thiếu 1 số): DFS có giới hạn
  if (presentBuckets.length === extractedNums.length && presentBuckets.length <= 10) {
    let found: InvoiceRecord[] | null = null;
    const chosen: InvoiceRecord[] = [];
    let visits = 0;

    const dfs = (idx: number, sum: number) => {
      if (found || visits > 5000) return;
      visits++;
      if (idx === presentBuckets.length) {
        if (Math.abs(sum - targetAmount) < 1) {
          found = [...chosen];
        }
        return;
      }
      if (sum > targetAmount + 1) return;
      for (const inv of presentBuckets[idx]) {
        chosen.push(inv);
        dfs(idx + 1, sum + inv.tongTien);
        chosen.pop();
        if (found) return;
      }
    };
    dfs(0, 0);
    if (found) return found;
  }

  return null;
}

interface SubsetSumResult {
  invoices: InvoiceRecord[];
  /** statementAmount - sum(invoices) */
  variance: number;
}

/**
 * Thuật toán Subset Sum có giới hạn an toàn (tránh treo trình duyệt) để gợi ý khớp thanh toán gộp (1-nhiều).
 * Mở rộng lên 40 hóa đơn ưu tiên gần ngày giao dịch nhất; hỗ trợ lượt dự phòng cho lệch phí/làm tròn nhỏ.
 */
function findSubsetSumSafe(
  candidates: InvoiceRecord[],
  targetAmount: number,
  options?: {
    rowTimestamp?: number;
    maxItems?: number;
    maxVisitedNodes?: number;
    tolerance?: number;
  }
): SubsetSumResult | null {
  const maxItems = options?.maxItems ?? 8;
  const maxVisitedNodes = options?.maxVisitedNodes ?? 25000;
  const tolerance = options?.tolerance ?? 0;
  const rowTs = options?.rowTimestamp ?? 0;

  // Mở rộng rổ ứng viên lên 40 hóa đơn gần ngày giao dịch nhất
  const pool = candidates
    .filter((inv) => inv.tongTien > 0 && inv.tongTien < targetAmount + tolerance)
    .sort((a, b) => {
      if (rowTs > 0 && a.ngayTimestamp > 0 && b.ngayTimestamp > 0) {
        const diffA = Math.abs(rowTs - a.ngayTimestamp);
        const diffB = Math.abs(rowTs - b.ngayTimestamp);
        if (diffA !== diffB) return diffA - diffB;
      }
      return b.ngayTimestamp - a.ngayTimestamp;
    })
    .slice(0, 40);

  if (pool.length < 2) return null;

  const totalAvailable = pool.reduce((sum, inv) => sum + inv.tongTien, 0);
  if (totalAvailable < targetAmount - Math.max(1, tolerance)) return null;

  const suffixSums = new Array<number>(pool.length + 1).fill(0);
  for (let i = pool.length - 1; i >= 0; i--) {
    suffixSums[i] = suffixSums[i + 1] + pool[i].tongTien;
  }

  const runDfs = (tol: number): SubsetSumResult | null => {
    let visited = 0;
    let bestSolution: SubsetSumResult | null = null;
    const chosen: InvoiceRecord[] = [];
    const effectiveTol = Math.max(0.99, tol);

    function dfs(index: number, remaining: number) {
      if (visited >= maxVisitedNodes) return;
      if (bestSolution && bestSolution.variance === 0) return;
      visited++;

      if (Math.abs(remaining) <= effectiveTol && chosen.length >= 2) {
        const variance = Math.round(remaining);
        if (
          !bestSolution ||
          Math.abs(variance) < Math.abs(bestSolution.variance) ||
          (Math.abs(variance) === Math.abs(bestSolution.variance) &&
            chosen.length < bestSolution.invoices.length)
        ) {
          bestSolution = { invoices: [...chosen], variance };
        }
        if (variance === 0) return;
      }

      if (remaining < -effectiveTol || index >= pool.length || chosen.length >= maxItems) return;
      if (suffixSums[index] < remaining - effectiveTol) return;

      const inv = pool[index];
      if (inv.tongTien <= remaining + effectiveTol) {
        chosen.push(inv);
        dfs(index + 1, remaining - inv.tongTien);
        chosen.pop();
      }

      if (visited >= maxVisitedNodes) return;
      if (bestSolution && bestSolution.variance === 0) return;

      dfs(index + 1, remaining);
    }

    dfs(0, targetAmount);
    return bestSolution;
  };

  // Lượt 1: Khớp tuyệt đối (< 1 đồng)
  const exact = runDfs(0);
  if (exact) return exact;

  // Lượt 2: Nếu bật tolerance (lệch phí/làm tròn <= 50.000đ) thì tìm tổ hợp lệch nhỏ nhất
  if (tolerance > 0) {
    return runDfs(tolerance);
  }
  return null;
}

/**
 * Tìm tổ hợp 2 hoặc 3 dòng sao kê cộng lại bằng 1 hóa đơn (Many-to-1: Đặt cọc + Phần còn lại).
 * Ưu tiên các dòng có chung số hóa đơn tách được hoặc có từ khóa đặt cọc / đợt.
 */
function findManyToOneRowCombination(
  groupRows: ReconciledRow[],
  targetInvoiceAmount: number,
  targetInvoiceNo?: string,
  tolerance = 0
): { rows: ReconciledRow[]; variance: number } | null {
  const pool = groupRows.slice(0, 22);
  const getAmt = (r: ReconciledRow) => (r.credit > 0 ? r.credit : r.debit);
  const normInvNo = targetInvoiceNo ? normalizeInvoiceNo(targetInvoiceNo) : '';
  const effectiveTol = Math.max(0.99, tolerance);

  let bestCombo: { rows: ReconciledRow[]; variance: number } | null = null;
  let bestPriority = -1;

  const consider = (combo: ReconciledRow[], diff: number) => {
    const absDiff = Math.abs(diff);
    const matchingInvCount = normInvNo
      ? combo.filter((r) => r.extractedInvoiceNumbers?.includes(normInvNo)).length
      : 0;
    const hasInstallment = combo.some((r) => r.isInstallmentHint);
    // Nếu có chênh lệch (> 1đ), yêu cầu có ít nhất 1 tín hiệu chung số HĐ hoặc từ khóa đặt cọc/đợt
    if (absDiff >= 1 && matchingInvCount === 0 && !hasInstallment) return;

    const priority =
      (absDiff < 1 ? 100 : Math.max(0, 40 - Math.round(absDiff / 500))) +
      matchingInvCount * 25 +
      (hasInstallment ? 12 : 0) +
      (combo.length === 2 ? 3 : 1);

    if (priority > bestPriority) {
      bestPriority = priority;
      bestCombo = { rows: combo, variance: Math.round(diff) };
    }
  };

  // Kiểm tra tổ hợp 2 dòng
  for (let i = 0; i < pool.length; i++) {
    const a = getAmt(pool[i]);
    if (a <= 0 || a >= targetInvoiceAmount + effectiveTol) continue;
    for (let j = i + 1; j < pool.length; j++) {
      const b = getAmt(pool[j]);
      if (b <= 0) continue;
      const diff = a + b - targetInvoiceAmount;
      if (Math.abs(diff) <= effectiveTol) {
        consider([pool[i], pool[j]], diff);
      }
    }
  }

  // Kiểm tra tổ hợp 3 dòng nếu chưa tìm được cặp 2 dòng khớp tuyệt đối có số HĐ/đặt cọc
  if (bestPriority < 115 && pool.length >= 3) {
    for (let i = 0; i < pool.length; i++) {
      const a = getAmt(pool[i]);
      if (a <= 0 || a >= targetInvoiceAmount + effectiveTol) continue;
      for (let j = i + 1; j < pool.length; j++) {
        const ab = a + getAmt(pool[j]);
        if (ab >= targetInvoiceAmount + effectiveTol) continue;
        for (let k = j + 1; k < pool.length; k++) {
          const c = getAmt(pool[k]);
          if (c <= 0) continue;
          const diff = ab + c - targetInvoiceAmount;
          if (Math.abs(diff) <= effectiveTol) {
            consider([pool[i], pool[j], pool[k]], diff);
          }
        }
      }
    }
  }

  return bestCombo;
}

function checkTaxRiskForRow(
  debit: number,
  counterpartyName: string,
  description: string,
  matchedInvoices: InvoiceRecord[]
): string | undefined {
  if (debit <= 0 || matchedInvoices.length === 0) return undefined;
  const purchaseInv = matchedInvoices.find((inv) => inv.loai === 'MUA_VAO');
  if (!purchaseInv || !purchaseInv.tenDoiTuong) return undefined;

  const sellerCore = normalizeCompanyName(purchaseInv.tenDoiTuong);
  if (!sellerCore || sellerCore.length < 3) return undefined;

  const benText = counterpartyName.trim();
  if (benText) {
    const score = calculateCompanyMatchScore(benText, purchaseInv.tenDoiTuong);
    const descScore = calculateCompanyMatchScore(description, purchaseInv.tenDoiTuong);
    if (score < 35 && descScore < 45) {
      return `Tên thụ hưởng sao kê ("${benText}") lệch hoàn toàn với người bán trên HĐ "${purchaseInv.tenDoiTuong}" — Rủi ro không được khấu trừ thuế GTGT!`;
    }
  } else {
    const descUpper = normalizeTextUpper(description);
    const hasPersonalHint =
      /\b(CA NHAN|NGUYEN|TRAN|LE|PHAM|HOANG|PHAN|VU|VO|DANG|BUI|DO|HO|NGO|DUONG|LY)\b/.test(
        descUpper
      ) &&
      !descUpper.includes('CONG TY') &&
      !descUpper.includes('CTY');
    const descScore = calculateCompanyMatchScore(description, purchaseInv.tenDoiTuong);
    if (hasPersonalHint && descScore < 30) {
      return `Diễn giải chi tiền có dấu hiệu chuyển cho cá nhân/bên thứ 3, không khớp người bán "${purchaseInv.tenDoiTuong}" — Kiểm tra rủi ro khấu trừ thuế!`;
    }
  }

  return undefined;
}

export interface RunReconciliationParams {
  statementRows: ParsedStatementRow[];
  invoices: InvoiceRecord[];
  partners: Partner[];
  rules: MappingRule[];
  regime: AccountingRegime;
  keywordConfigs?: KeywordCategoryConfig[];
  companyShortName?: string;
  companyFullName?: string;
  companyMst?: string;
  companyBankAccounts?: BankAccount[];
  currentBankAccountNumber?: string;
}

type PrePartnerConfidence = 'HIGH' | 'MEDIUM' | 'NONE';

interface PreIdentifyPartnerResult {
  confidence: PrePartnerConfidence;
  prePartner?: Partner;
  rule?: MappingRule;
  score?: number;
  source: 'RULE_COMPANY' | 'HINT_NAME_AUTO' | 'FUZZY_NAME' | 'NONE';
  needsReview: boolean;
  candidates: Partner[];
}

function normalizeBankAccountKey(raw?: string): string {
  return (raw || '').replace(/[^0-9A-Za-z]/g, '').trim().toUpperCase();
}

/**
 * Bảo vệ chiều tài khoản (chống lệch Nợ/Có cho đối tượng KH_NCC):
 * - Dòng Thu tiền (isCredit): chỉ chấp nhận cặp TK gợi ý có TK Nợ bắt đầu bằng 112 (không nhận cặp Chi có TK Có là 112).
 * - Dòng Chi tiền (!isCredit): chỉ chấp nhận cặp TK gợi ý có TK Có bắt đầu bằng 112 (không nhận cặp Thu có TK Nợ là 112).
 */
function applyDirectionSafeRuleAccounts(
  isCredit: boolean,
  baseAccounts: { tkNo: string; tkCo: string },
  rule?: MappingRule
): { tkNo: string; tkCo: string } {
  if (!rule) return { ...baseAccounts };
  const ruleNo = (rule.tkNoGoiY || '').trim();
  const ruleCo = (rule.tkCoGoiY || '').trim();
  if (!ruleNo && !ruleCo) return { ...baseAccounts };

  const both112 = ruleNo.startsWith('112') && ruleCo.startsWith('112');
  if (both112) {
    return { tkNo: ruleNo, tkCo: ruleCo };
  }

  if (isCredit) {
    // Dòng Thu tiền: chặn cặp TK lưu từ dòng Chi (VD: Nợ 331 / Có 1121)
    if (ruleCo.startsWith('112')) return { ...baseAccounts };
    if (ruleNo && !ruleNo.startsWith('112')) return { ...baseAccounts };
    return {
      tkNo: ruleNo || baseAccounts.tkNo,
      tkCo: ruleCo || baseAccounts.tkCo,
    };
  } else {
    // Dòng Chi tiền: chặn cặp TK lưu từ dòng Thu (VD: Nợ 1121 / Có 131)
    if (ruleNo.startsWith('112')) return { ...baseAccounts };
    if (ruleCo && !ruleCo.startsWith('112')) return { ...baseAccounts };
    return {
      tkNo: ruleNo || baseAccounts.tkNo,
      tkCo: ruleCo || baseAccounts.tkCo,
    };
  }
}

function normalizeMstKey(raw?: string): string {
  return (raw || '').replace(/[^0-9A-Za-z-]/g, '').trim().toUpperCase();
}

function getInvoiceEntityKey(inv: InvoiceRecord): string {
  const mst = normalizeMstKey(inv.mst);
  if (mst) return `MST:${mst}`;
  const core = normalizeCompanyName(inv.tenDoiTuong) || normalizeTextUpper(inv.tenDoiTuong);
  return core ? `NAME:${core}` : `INV:${inv.id}`;
}

/**
 * Kiểm tra xem hóa đơn có thuộc về đúng đối tượng (Partner) hay không.
 * - Nếu cả 2 bên đều có MST: BẮT BUỘC trùng MST tuyệt đối (khác MST = chắc chắn khác đối tượng).
 * - Nếu đối tượng chỉ lưu MST ở trường `maDoiTuong`: đối chiếu theo `maDoiTuong`.
 * - Nếu thiếu MST ở một trong hai bên: đối chiếu theo tên lõi (>= 80%).
 */
export function invoiceMatchesPartner(inv: InvoiceRecord, partner: Partner): boolean {
  const invMst = normalizeMstKey(inv.mst);
  const partnerMst = normalizeMstKey(partner.mst);
  const partnerCode = normalizeMstKey(partner.maDoiTuong);

  if (invMst && partnerMst) {
    return invMst === partnerMst;
  }
  if (invMst && !partnerMst && partnerCode && invMst === partnerCode) {
    return true;
  }

  const invCore = normalizeCompanyName(inv.tenDoiTuong);
  const partnerCore = normalizeCompanyName(partner.tenDoiTuong);
  if (!invCore || !partnerCore) return false;
  if (invCore === partnerCore) return true;

  return (
    calculateCompanyMatchScore(inv.tenDoiTuong, partner.tenDoiTuong) >= 80 ||
    calculateCompanyMatchScore(partner.tenDoiTuong, inv.tenDoiTuong) >= 80
  );
}

function findCatalogPartnerForInvoice(
  inv: InvoiceRecord,
  partnerByMst: Map<string, Partner>,
  partnerByCode: Map<string, Partner>
): Partner | undefined {
  const mst = normalizeMstKey(inv.mst);
  if (!mst) return undefined;
  return partnerByMst.get(mst) ?? partnerByCode.get(mst);
}

function scoreInvoiceDateProximity(invTimestamp: number, rowTimestamp: number): number {
  if (invTimestamp <= 0 || rowTimestamp <= 0) return 0;
  const diffDays = (rowTimestamp - invTimestamp) / 86400000;
  if (diffDays >= 0) {
    return Math.max(0, 20 - diffDays * 0.4);
  }
  return -15;
}

export function runReconciliationEngine(params: RunReconciliationParams): ReconciledRow[] {
  const {
    statementRows,
    invoices,
    partners,
    rules,
    regime,
    keywordConfigs = DEFAULT_KEYWORD_CONFIGS,
    companyShortName,
    companyFullName,
    companyMst,
    companyBankAccounts = [],
    currentBankAccountNumber,
  } = params;

  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    const mstKey = normalizeMstKey(p.mst);
    if (mstKey) partnerByMst.set(mstKey, p);
    const codeKey = normalizeMstKey(p.maDoiTuong);
    if (codeKey) partnerByCode.set(codeKey, p);
  }

  // Chuẩn bị danh sách các TK ngân hàng KHÁC thuộc chính công ty để tự động bắt Chuyển tiền nội bộ ở Tầng 1
  const currentBankKey = normalizeBankAccountKey(currentBankAccountNumber);
  const otherCompanyBankAccounts = companyBankAccounts
    .map((acc) => ({
      account: acc,
      cleanStk: normalizeBankAccountKey(acc.soTaiKhoan),
    }))
    .filter((item) => item.cleanStk.length >= 6 && item.cleanStk !== currentBankKey);

  const detectInternalTransferByCompanyBank = (
    row: ParsedStatementRow,
    descUpper: string
  ): BankAccount | null => {
    if (otherCompanyBankAccounts.length === 0) return null;
    const cpStkKey = normalizeBankAccountKey(row.counterpartyAccount);
    const rawDescUpper = row.description.toUpperCase();
    for (const item of otherCompanyBankAccounts) {
      if (cpStkKey && cpStkKey === item.cleanStk) {
        return item.account;
      }
      // Kiểm tra sự xuất hiện số TK nguyên vẹn (không dính thêm chữ số trước/sau) trong diễn giải
      const stkRe = new RegExp(`(?<![0-9A-Z])${item.cleanStk}(?![0-9A-Z])`, 'i');
      if (stkRe.test(descUpper) || stkRe.test(rawDescUpper)) {
        return item.account;
      }
    }
    return null;
  };

  // Pre-normalize invoice numbers
  const invoiceNormNoMap = new Map<string, string>();
  for (const inv of invoices) {
    invoiceNormNoMap.set(inv.id, normalizeInvoiceNo(inv.soHoaDon));
  }

  const usedInvoiceIds = new Set<string>();

  // Pre-build normalized partner pool
  const partnerSearchPool = partners.map((p) => ({
    partner: p,
    coreName: normalizeCompanyName(p.tenDoiTuong),
  }));

  const findPartnerByRules = (
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo
  ): { partner: Partner; rule: MappingRule } | null => {
    const stk = row.counterpartyAccount.trim();
    // Priority 1A: Exact counterparty STK rule
    if (stk) {
      for (const r of rules) {
        if (r.matchType === 'COUNTERPARTY_STK' && r.pattern.trim() === stk) {
          const p = partnerByCode.get(normalizeMstKey(r.maDoiTuong));
          if (p) return { partner: p, rule: r };
        }
      }
    }

    // Priority 1B: Validated keyword rule với so khớp RANH GIỚI TỪ NGUYÊN VẸN (chặn SON ăn vào EPSON)
    const combinedUpper = normalizeTextUpper(
      `${extracted.cleanedDescription} ${extracted.counterpartyHint} ${row.counterpartyName}`
    );
    const compactCombined = combinedUpper.replace(/\s+/g, '');
    const hintUpper = normalizeTextUpper(extracted.counterpartyHint);
    const kwRules = rules
      .filter(
        (r) =>
          r.matchType === 'KEYWORD' &&
          validateKeywordRulePattern(r.pattern, companyShortName, companyFullName).valid
      )
      .sort((a, b) => b.pattern.length - a.pattern.length);

    for (const r of kwRules) {
      const patUpper = normalizeTextUpper(r.pattern);
      if (!patUpper) continue;
      const compactPat = patUpper.replace(/\s+/g, '');
      const matched =
        (hintUpper && (hintUpper === patUpper || ` ${hintUpper} `.includes(` ${patUpper} `))) ||
        ` ${combinedUpper} `.includes(` ${patUpper} `) ||
        (compactPat.length >= 5 && compactCombined.includes(compactPat));
      if (matched) {
        const p = partnerByCode.get(normalizeMstKey(r.maDoiTuong));
        if (p) return { partner: p, rule: r };
      }
    }
    return null;
  };

  /**
   * PHA 1 — Tiền nhận diện đối tượng (`preIdentifyPartner`) từ dữ liệu Sao kê TRƯỚC khi khớp Hóa đơn:
   * (0) Khớp trực tiếp qua MST 10/13 số ghi trong diễn giải -> độ tin cậy HIGH
   * (a) Khớp chính xác qua `mappingRules` (STK / Từ khóa ranh giới từ nguyên vẹn) -> độ tin cậy HIGH
   * (b) Khớp tên đối tác rõ ràng trên diễn giải (`counterpartyHint` / `counterpartyName` / diễn giải sạch) so với tên lõi trong `partners`:
   *     - Duy nhất 1 đối tượng đạt độ tương đồng >= 80% -> gắn `prePartner` (độ tin cậy HIGH)
   *     - >= 2 đối tượng tương tự hoặc độ tương đồng 65%–79% -> lưu `candidates` (độ tin cậy MEDIUM)
   */
  const preIdentifyPartner = (
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo
  ): PreIdentifyPartnerResult => {
    // (0) Ưu tiên 0: MST tách trực tiếp trong diễn giải (đã loại trừ MST công ty mình)
    if (extracted.extractedMst) {
      const mstKey = normalizeMstKey(extracted.extractedMst);
      const byDirectMst = partnerByMst.get(mstKey) ?? partnerByCode.get(mstKey);
      if (byDirectMst) {
        return {
          confidence: 'HIGH',
          prePartner: byDirectMst,
          score: 100,
          source: 'HINT_NAME_AUTO',
          needsReview: false,
          candidates: [byDirectMst],
        };
      }
    }

    // (a) Khớp chính xác qua mappingRules
    const byRule = findPartnerByRules(row, extracted);
    if (byRule) {
      return {
        confidence: 'HIGH',
        prePartner: byRule.partner,
        rule: byRule.rule,
        score: 100,
        source: 'RULE_COMPANY',
        needsReview: false,
        candidates: [byRule.partner],
      };
    }

    // (b1) Khớp cụm tên đối tác tách được (counterpartyHint)
    const hint = extracted.counterpartyHint.trim();
    if (hint) {
      const scored: { partner: Partner; score: number }[] = [];
      for (const item of partnerSearchPool) {
        if (!item.coreName && !item.partner.tenDoiTuong) continue;
        const score = calculateHintPartnerScore(hint, item.coreName || item.partner.tenDoiTuong);
        if (score >= 65) {
          scored.push({ partner: item.partner, score });
        }
      }

      if (scored.length > 0) {
        scored.sort((a, b) => b.score - a.score);
        const topScore = scored[0].score;
        const strongMatches =
          topScore >= 96
            ? scored.filter((s) => s.score >= 95)
            : scored.filter((s) => s.score >= 80);
        const compactHintLen = hint.replace(/\s+/g, '').length;

        if (strongMatches.length === 1 && strongMatches[0].score >= 80) {
          const isLongEnoughForAuto = compactHintLen >= 4;
          return {
            confidence: 'HIGH',
            prePartner: strongMatches[0].partner,
            score: strongMatches[0].score,
            source: isLongEnoughForAuto ? 'HINT_NAME_AUTO' : 'FUZZY_NAME',
            needsReview: !isLongEnoughForAuto,
            candidates: scored.slice(0, 8).map((s) => s.partner),
          };
        }

        return {
          confidence: 'MEDIUM',
          prePartner: scored[0].partner,
          score: topScore,
          source: 'FUZZY_NAME',
          needsReview: true,
          candidates: scored.slice(0, 8).map((s) => s.partner),
        };
      }
    }

    // (b2) Khớp tên đối ứng từ cột riêng của ngân hàng (`counterpartyName`) hoặc diễn giải đã làm sạch
    const searchTarget = `${row.counterpartyName} ${extracted.cleanedDescription}`.trim();
    if (searchTarget) {
      const fallbackScored: { partner: Partner; score: number }[] = [];
      for (const item of partnerSearchPool) {
        if (!item.coreName) continue;
        const score = calculateCompanyMatchScore(searchTarget, item.coreName);
        if (score >= 65) {
          fallbackScored.push({ partner: item.partner, score });
        }
      }

      if (fallbackScored.length > 0) {
        fallbackScored.sort((a, b) => b.score - a.score);
        const highMatches = fallbackScored.filter((s) => s.score >= 80);

        if (highMatches.length === 1 && row.counterpartyName.trim().length >= 4) {
          return {
            confidence: 'HIGH',
            prePartner: highMatches[0].partner,
            score: highMatches[0].score,
            source: 'HINT_NAME_AUTO',
            needsReview: false,
            candidates: fallbackScored.slice(0, 8).map((s) => s.partner),
          };
        }

        return {
          confidence: 'MEDIUM',
          prePartner: fallbackScored[0].partner,
          score: fallbackScored[0].score,
          source: 'FUZZY_NAME',
          needsReview: true,
          candidates: fallbackScored.slice(0, 8).map((s) => s.partner),
        };
      }
    }

    return {
      confidence: 'NONE',
      source: 'NONE',
      needsReview: false,
      candidates: [],
    };
  };

  /**
   * PHA 3 — Chốt `Mã đối tượng` cuối cùng:
   * - Nếu Pha 2 đã khớp chuẩn hóa đơn -> lấy Mã đối tượng theo MST của hóa đơn đó (đã được đảm bảo không mâu thuẫn sao kê),
   *   vẫn giữ TK Nợ/Có gợi ý nếu quy tắc khớp cùng đối tượng.
   * - Nếu Pha 2 không tìm thấy hóa đơn khớp (đặt cọc, thanh toán trước, trả nợ kỳ trước...) nhưng Pha 1 đã xác định được
   *   `prePartner` -> giữ nguyên Mã đối tượng của `prePartner`.
   */
  const finalizePartnerForRow = (
    row: ParsedStatementRow,
    preId: PreIdentifyPartnerResult,
    baseAccounts: { tkNo: string; tkCo: string },
    matchedInvoices: InvoiceRecord[]
  ) => {
    const isCredit = row.credit > 0;
    let tkNo = baseAccounts.tkNo;
    let tkCo = baseAccounts.tkCo;

    if (matchedInvoices.length > 0) {
      const primaryInv = matchedInvoices[0];
      const byMst = findCatalogPartnerForInvoice(primaryInv, partnerByMst, partnerByCode);

      if (byMst) {
        if (
          preId.rule &&
          normalizeMstKey(preId.prePartner?.maDoiTuong) === normalizeMstKey(byMst.maDoiTuong)
        ) {
          const safeAcc = applyDirectionSafeRuleAccounts(isCredit, baseAccounts, preId.rule);
          tkNo = safeAcc.tkNo;
          tkCo = safeAcc.tkCo;
        }
        return {
          maDoiTuong: byMst.maDoiTuong,
          tenDoiTuong: byMst.tenDoiTuong,
          mstDoiTuong: byMst.mst || primaryInv.mst,
          diaChiDoiTuong: byMst.diaChi,
          partnerSource: 'MST_INVOICE' as const,
          partnerConfidence: undefined,
          needsPartnerReview: false,
          partnerCandidates: undefined,
          tkNo,
          tkCo,
        };
      }

      // Nếu MST trên hóa đơn chưa có trong danh mục nhưng khớp với prePartner qua tên lõi -> giữ prePartner
      if (preId.prePartner && invoiceMatchesPartner(primaryInv, preId.prePartner)) {
        const safeAcc = applyDirectionSafeRuleAccounts(isCredit, baseAccounts, preId.rule);
        tkNo = safeAcc.tkNo;
        tkCo = safeAcc.tkCo;
        return {
          maDoiTuong: preId.prePartner.maDoiTuong,
          tenDoiTuong: preId.prePartner.tenDoiTuong,
          mstDoiTuong: preId.prePartner.mst || primaryInv.mst,
          diaChiDoiTuong: preId.prePartner.diaChi,
          partnerSource: preId.source,
          partnerConfidence: preId.score,
          needsPartnerReview: false,
          partnerCandidates: preId.candidates.length > 1 ? preId.candidates : undefined,
          tkNo,
          tkCo,
        };
      }

      // Hóa đơn khớp nhưng đối tượng chưa tạo trong danh mục -> hiển thị MST & Tên từ hóa đơn để tạo nhanh
      return {
        maDoiTuong: '',
        tenDoiTuong: primaryInv.tenDoiTuong || row.counterpartyName || '',
        mstDoiTuong: primaryInv.mst || '',
        diaChiDoiTuong: '',
        partnerSource: 'NONE' as const,
        partnerConfidence: undefined,
        needsPartnerReview: false,
        partnerCandidates: preId.candidates.length > 0 ? preId.candidates : undefined,
        tkNo,
        tkCo,
      };
    }

    // Không có hóa đơn khớp -> giữ nguyên kết quả tiền nhận diện từ Pha 1 (có bảo vệ chiều TK cho KH_NCC)
    if (preId.prePartner && preId.confidence !== 'NONE') {
      const safeAcc = applyDirectionSafeRuleAccounts(isCredit, baseAccounts, preId.rule);
      tkNo = safeAcc.tkNo;
      tkCo = safeAcc.tkCo;
      return {
        maDoiTuong: preId.prePartner.maDoiTuong,
        tenDoiTuong: preId.prePartner.tenDoiTuong,
        mstDoiTuong: preId.prePartner.mst,
        diaChiDoiTuong: preId.prePartner.diaChi,
        partnerSource: preId.source,
        partnerConfidence: preId.score,
        needsPartnerReview: preId.needsReview,
        partnerCandidates: preId.candidates.length > 0 ? preId.candidates : undefined,
        tkNo,
        tkCo,
      };
    }

    return {
      maDoiTuong: '',
      tenDoiTuong: row.counterpartyName || '',
      mstDoiTuong: '',
      diaChiDoiTuong: '',
      partnerSource: 'NONE' as const,
      partnerConfidence: undefined,
      needsPartnerReview: false,
      partnerCandidates: preId.candidates.length > 0 ? preId.candidates : undefined,
      tkNo,
      tkCo,
    };
  };

  /**
   * Kiểm tra xem một hóa đơn có mâu thuẫn với tín hiệu đối tác rõ ràng trên sao kê hay không
   * (áp dụng kể cả khi đối tác đó chưa được tạo trong danh mục `partners`).
   */
  const hasPartnerContradiction = (
    inv: InvoiceRecord,
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo,
    preId: PreIdentifyPartnerResult
  ): {
    contradicts: boolean;
    matchesPrePartner: boolean;
    matchesAnyCandidate: boolean;
    bestDirectNameScore: number;
  } => {
    const matchesPrePartner = Boolean(
      preId.prePartner && invoiceMatchesPartner(inv, preId.prePartner)
    );
    const matchesAnyCandidate =
      matchesPrePartner || preId.candidates.some((c) => invoiceMatchesPartner(inv, c));

    // 0. Nếu diễn giải ghi rõ MST đối tác trực tiếp -> kiểm tra đối chiếu MST hóa đơn ngay
    if (extracted.extractedMst) {
      const stmtMstKey = normalizeMstKey(extracted.extractedMst);
      const invMstKey = normalizeMstKey(inv.mst);
      if (stmtMstKey && invMstKey) {
        if (stmtMstKey === invMstKey) {
          return {
            contradicts: false,
            matchesPrePartner: true,
            matchesAnyCandidate: true,
            bestDirectNameScore: 100,
          };
        }
        return {
          contradicts: true,
          matchesPrePartner: false,
          matchesAnyCandidate: false,
          bestDirectNameScore: 0,
        };
      }
    }

    const hintTrim = extracted.counterpartyHint.trim();
    const bankNameTrim = row.counterpartyName.trim();

    const directHintScore = hintTrim ? calculateHintPartnerScore(hintTrim, inv.tenDoiTuong) : 0;
    const directBankNameScore = bankNameTrim
      ? Math.max(
          calculateCompanyMatchScore(bankNameTrim, inv.tenDoiTuong),
          calculateHintPartnerScore(bankNameTrim, inv.tenDoiTuong)
        )
      : 0;
    const directDescScore = calculateCompanyMatchScore(
      `${bankNameTrim} ${extracted.cleanedDescription}`,
      inv.tenDoiTuong
    );
    const bestDirectNameScore = Math.max(directHintScore, directBankNameScore, directDescScore);

    // 1. Nếu Pha 1 đã khóa cứng prePartner mức HIGH -> bắt buộc khớp đúng đối tượng đó
    if (preId.confidence === 'HIGH' && preId.prePartner) {
      return {
        contradicts: !matchesPrePartner,
        matchesPrePartner,
        matchesAnyCandidate,
        bestDirectNameScore,
      };
    }

    // 2. Nếu diễn giải đã nêu rõ tên đối tác (counterpartyHint >= 2 ký tự hoặc cột tên đối ứng >= 4 ký tự)
    //    -> chặn tuyệt đối mọi hóa đơn thuộc đơn vị khác hoàn toàn không khớp tên (VD: SON VIET vs KASPER)
    if (hintTrim.length >= 2 || bankNameTrim.length >= 4) {
      const explicitSignalScore = Math.max(directHintScore, directBankNameScore);
      const compatible = matchesAnyCandidate || explicitSignalScore >= 50;
      return {
        contradicts: !compatible,
        matchesPrePartner,
        matchesAnyCandidate,
        bestDirectNameScore,
      };
    }

    // 3. Nếu Pha 1 đã xác định nhóm ứng viên MEDIUM từ diễn giải -> không ghép sang đơn vị hoàn toàn khác
    if (preId.confidence === 'MEDIUM') {
      const compatible = matchesAnyCandidate || bestDirectNameScore >= 50;
      return {
        contradicts: !compatible,
        matchesPrePartner,
        matchesAnyCandidate,
        bestDirectNameScore,
      };
    }

    return {
      contradicts: false,
      matchesPrePartner,
      matchesAnyCandidate,
      bestDirectNameScore,
    };
  };

  /**
   * Đánh giá ứng viên hóa đơn đơn lẻ (Pha 2B) qua 3 CỔNG CHẶN BẮT BUỘC + chấm điểm định danh:
   * - Cổng 1 (Mâu thuẫn đối tác): Chặn tuyệt đối nếu hóa đơn lệch đối tác đã nêu rõ trên sao kê.
   * - Cổng 2 (Mâu thuẫn số hóa đơn): Nếu sao kê đã ghi rõ số HĐ (VD: HD 25), chặn tuyệt đối HĐ khác số (VD: HĐ 9).
   * - Cổng 3 (Ngày hóa đơn sau ngày GD): Chỉ cho phép HĐ phát hành sau ngày sao kê khi đã xác thực đúng đối tác hoặc số HĐ.
   */
  const scoreSingleInvoiceCandidate = (
    inv: InvoiceRecord,
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo,
    descUpper: string,
    preId: PreIdentifyPartnerResult
  ): {
    inv: InvoiceRecord;
    allowed: boolean;
    identityScore: number;
    dateScore: number;
    totalScore: number;
    hasInvNoMatch: boolean;
    matchesPartner: boolean;
  } => {
    const partnerCheck = hasPartnerContradiction(inv, row, extracted, preId);
    const hasExplicitInvoiceNumbers =
      !extracted.isContractNotInvoice && extracted.invoiceNumbers.length > 0;
    const hasInvNoMatch =
      !partnerCheck.contradicts &&
      descriptionContainsInvoiceNo(descUpper, extracted.invoiceNumbers, inv.soHoaDon);

    // CỔNG 1: Chặn tuyệt đối nếu mâu thuẫn đối tác
    if (partnerCheck.contradicts) {
      return {
        inv,
        allowed: false,
        identityScore: 0,
        dateScore: 0,
        totalScore: -999,
        hasInvNoMatch: false,
        matchesPartner: false,
      };
    }

    // CỔNG 2: Chặn tuyệt đối nếu sao kê ghi rõ số HĐ nhưng hóa đơn ứng viên khác số HĐ
    if (hasExplicitInvoiceNumbers && !hasInvNoMatch) {
      return {
        inv,
        allowed: false,
        identityScore: 0,
        dateScore: 0,
        totalScore: -999,
        hasInvNoMatch: false,
        matchesPartner: false,
      };
    }

    let identityScore = 0;
    if (hasInvNoMatch) {
      identityScore += 100;
    }

    const matchesPartner =
      partnerCheck.matchesAnyCandidate || partnerCheck.bestDirectNameScore >= 80;

    if (partnerCheck.matchesAnyCandidate) {
      identityScore += 80;
    } else if (partnerCheck.bestDirectNameScore >= 80) {
      identityScore += 80;
    } else if (partnerCheck.bestDirectNameScore >= 65) {
      identityScore += Math.round((partnerCheck.bestDirectNameScore / 100) * 80); // 52..63
    } else if (partnerCheck.bestDirectNameScore >= 40) {
      identityScore += Math.round((partnerCheck.bestDirectNameScore / 100) * 50); // 20..39 (< 50)
    }

    // CỔNG 3: Chặn hóa đơn phát hành sau ngày giao dịch nếu chưa xác thực đúng đối tác hoặc đúng số HĐ
    const isPostDatedInvoice =
      inv.ngayTimestamp > 0 && row.dateTimestamp > 0 && inv.ngayTimestamp > row.dateTimestamp;
    if (isPostDatedInvoice && !matchesPartner && !hasInvNoMatch) {
      return {
        inv,
        allowed: false,
        identityScore,
        dateScore: -15,
        totalScore: -999,
        hasInvNoMatch,
        matchesPartner,
      };
    }

    const dateScore = scoreInvoiceDateProximity(inv.ngayTimestamp, row.dateTimestamp);

    return {
      inv,
      allowed: true,
      identityScore,
      dateScore,
      totalScore: identityScore + dateScore,
      hasInvNoMatch,
      matchesPartner,
    };
  };

  interface PreparedRowContext {
    index: number;
    row: ParsedStatementRow;
    isCredit: boolean;
    isDebit: boolean;
    amount: number;
    targetDirection: 'BAN_RA' | 'MUA_VAO' | null;
    extracted: ExtractedStatementInfo;
    descUpper: string;
    preId: PreIdentifyPartnerResult;
    baseAccounts: { tkNo: string; tkCo: string };
  }

  const results = new Array<ReconciledRow>(statementRows.length);
  const phase2Queue: PreparedRowContext[] = [];

  // ==================== PHA 1: TIỀN XỬ LÝ + TẦNG 1 + TIỀN NHẬN DIỆN ĐỐI TƯỢNG ====================
  for (let i = 0; i < statementRows.length; i++) {
    const row = statementRows[i];
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;

    const extracted = extractStatementMetadata(
      row.description,
      companyShortName,
      companyFullName,
      companyMst
    );
    const descUpper = normalizeTextUpper(extracted.cleanedWithoutTail || row.description);

    // Tầng 1A: Tự động nhận diện Chuyển tiền nội bộ từ danh sách Tài khoản Ngân hàng của chính công ty
    const matchedOwnBank = detectInternalTransferByCompanyBank(row, descUpper);
    if (matchedOwnBank) {
      const internalCfg = keywordConfigs.find((c) => c.category === 'CHUYEN_NOI_BO');
      const accounts = suggestDefaultAccounts(
        regime,
        isCredit,
        'CHUYEN_NOI_BO',
        descUpper,
        internalCfg
      );
      results[i] = {
        id: generateId(),
        ...row,
        matchTier: 'TIER1_NON_INVOICE',
        nonInvoiceCategory: 'CHUYEN_NOI_BO',
        matchedInvoices: [],
        matchNote: `Tầng 1: Chuyển khoản nội bộ (Khớp TK công ty ${matchedOwnBank.soTaiKhoan}${
          matchedOwnBank.tenNganHang ? ` · ${matchedOwnBank.tenNganHang}` : ''
        })`,
        counterpartyHint: extracted.counterpartyHint || undefined,
        extractedMst: extracted.extractedMst || undefined,
        extractedInvoiceNumbers:
          extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
        isContractNotInvoice: extracted.isContractNotInvoice || undefined,
        isInstallmentHint: extracted.isInstallmentHint || undefined,
        installmentLabel: extracted.installmentLabel,
        maDoiTuong: '',
        tenDoiTuong: '',
        mstDoiTuong: '',
        diaChiDoiTuong: '',
        partnerSource: 'NONE',
        needsPartnerReview: false,
        tkNo: accounts.tkNo,
        tkCo: accounts.tkCo,
        khoanMucCp: '',
      };
      continue;
    }

    // Tầng 1B: Phân loại nghiệp vụ không có hóa đơn (Thuế, Phí, Lãi, Lương, BHXH, Vay, Nội bộ, Nộp/Rút TM)
    const nonInv = detectNonInvoiceCategory(row, extracted, keywordConfigs);
    if (nonInv) {
      const accounts = suggestDefaultAccounts(
        regime,
        isCredit,
        nonInv.category,
        descUpper,
        nonInv.config
      );
      results[i] = {
        id: generateId(),
        ...row,
        matchTier: 'TIER1_NON_INVOICE',
        nonInvoiceCategory: nonInv.category,
        matchedInvoices: [],
        matchNote: `Tầng 1: ${nonInv.label}`,
        counterpartyHint: extracted.counterpartyHint || undefined,
        extractedMst: extracted.extractedMst || undefined,
        extractedInvoiceNumbers:
          extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
        isContractNotInvoice: extracted.isContractNotInvoice || undefined,
        isInstallmentHint: extracted.isInstallmentHint || undefined,
        installmentLabel: extracted.installmentLabel,
        maDoiTuong: '',
        tenDoiTuong: '',
        mstDoiTuong: '',
        diaChiDoiTuong: '',
        partnerSource: 'NONE',
        needsPartnerReview: false,
        tkNo: accounts.tkNo,
        tkCo: accounts.tkCo,
        khoanMucCp: '',
      };
      continue;
    }

    const targetDirection =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    const baseAccounts = suggestDefaultAccounts(regime, isCredit);
    const preId = preIdentifyPartner(row, extracted);

    phase2Queue.push({
      index: i,
      row,
      isCredit,
      isDebit,
      amount,
      targetDirection,
      extracted,
      descUpper,
      preId,
      baseAccounts,
    });
  }

  // ==================== PHA 2 & PHA 3: KHỚP HÓA ĐƠN CÓ RÀNG BUỘC ĐỐI TƯỢNG ====================
  // Chạy 2 lượt ưu tiên: các dòng có định danh rõ (prePartner HIGH hoặc có Số HĐ) khớp trước
  // để không bị dòng mơ hồ ở đầu sao kê chiếm nhầm hóa đơn của dòng rõ ràng phía sau.
  const highIdentityQueue: PreparedRowContext[] = [];
  const lowIdentityQueue: PreparedRowContext[] = [];
  for (const ctx of phase2Queue) {
    const hasStrongIdentity =
      ctx.preId.confidence === 'HIGH' ||
      (!ctx.extracted.isContractNotInvoice && ctx.extracted.invoiceNumbers.length > 0);
    if (hasStrongIdentity) highIdentityQueue.push(ctx);
    else lowIdentityQueue.push(ctx);
  }

  const orderedPhase2 = [...highIdentityQueue, ...lowIdentityQueue];

  for (const ctx of orderedPhase2) {
    const {
      index,
      row,
      isCredit,
      isDebit,
      amount,
      targetDirection,
      extracted,
      descUpper,
      preId,
      baseAccounts,
    } = ctx;

    const hasHighPrePartner = preId.confidence === 'HIGH' && Boolean(preId.prePartner);

    // ---------- Pha 2A: Danh sách nhiều số hóa đơn (VD: CAC HD 1907, 1942, 1943) ----------
    if (
      targetDirection &&
      !extracted.isContractNotInvoice &&
      extracted.invoiceNumbers.length >= 2 &&
      amount > 0
    ) {
      const extractedSet = new Set(extracted.invoiceNumbers);
      const matchingNoInvoices = invoices.filter((inv) => {
        if (
          usedInvoiceIds.has(inv.id) ||
          inv.loai !== targetDirection ||
          !extractedSet.has(invoiceNormNoMap.get(inv.id) || '')
        ) {
          return false;
        }
        // Quy tắc khóa chéo bắt buộc khi prePartner có độ tin cậy HIGH
        if (hasHighPrePartner && preId.prePartner) {
          return invoiceMatchesPartner(inv, preId.prePartner);
        }
        return true;
      });

      const groupsByEntity = new Map<string, InvoiceRecord[]>();
      for (const inv of matchingNoInvoices) {
        const key = getInvoiceEntityKey(inv);
        const arr = groupsByEntity.get(key) || [];
        arr.push(inv);
        groupsByEntity.set(key, arr);
      }

      let bestMultiMatch: InvoiceRecord[] | null = null;
      let bestMultiScore = -1;

      for (const group of groupsByEntity.values()) {
        // Cổng 1: Chặn tuyệt đối nếu nhóm hóa đơn mâu thuẫn với đối tác đã nêu rõ trên sao kê
        const groupPartnerCheck = hasPartnerContradiction(group[0], row, extracted, preId);
        if (groupPartnerCheck.contradicts) continue;

        const picked = pickExactInvoicesForExtractedList(group, extracted.invoiceNumbers, amount);
        if (!picked || picked.length === 0) continue;

        const totalScore =
          (groupPartnerCheck.matchesAnyCandidate ? 80 : 0) +
          groupPartnerCheck.bestDirectNameScore +
          picked.length * 10;
        if (totalScore > bestMultiScore) {
          bestMultiScore = totalScore;
          bestMultiMatch = picked;
        }
      }

      if (bestMultiMatch && bestMultiMatch.length > 0) {
        for (const inv of bestMultiMatch) usedInvoiceIds.add(inv.id);
        const partnerRes = finalizePartnerForRow(row, preId, baseAccounts, bestMultiMatch);
        const taxRiskWarning = checkTaxRiskForRow(
          row.debit,
          row.counterpartyName,
          row.description,
          bestMultiMatch
        );

        results[index] = {
          id: generateId(),
          ...row,
          matchTier: 'TIER3_BATCH_CONFIRMED',
          matchedInvoices: bestMultiMatch,
          matchNote: `Tầng 2: Khớp danh sách ${bestMultiMatch.length} HĐ (${bestMultiMatch
            .map((i) => i.soHoaDon)
            .join(', ')})`,
          counterpartyHint: extracted.counterpartyHint || undefined,
          extractedMst: extracted.extractedMst || undefined,
          extractedInvoiceNumbers: extracted.invoiceNumbers,
          isContractNotInvoice: false,
          isInstallmentHint: extracted.isInstallmentHint || undefined,
          installmentLabel: extracted.installmentLabel,
          ...partnerRes,
          khoanMucCp: '',
          taxRiskWarning,
        };
        continue;
      }
    }

    // ---------- Pha 2B: Khớp 1-1 qua 3 Cổng Chặn + Không bao giờ khớp mù theo số tiền ----------
    let matchedInv: InvoiceRecord | null = null;
    let ambiguousCandidates: InvoiceRecord[] | null = null;

    if (targetDirection && !extracted.isContractNotInvoice && amount > 0) {
      let candidatePool = invoices.filter(
        (inv) =>
          !usedInvoiceIds.has(inv.id) &&
          inv.loai === targetDirection &&
          Math.abs(inv.tongTien - amount) < 1
      );

      // QUY TẮC KHÓA CHÉO BẮT BUỘC: Nếu đã xác định prePartner độ tin cậy HIGH,
      // CHỈ ĐƯỢC PHÉP khớp với hóa đơn trùng MST hoặc tên lõi của prePartner đó.
      if (hasHighPrePartner && preId.prePartner) {
        const lockedPartner = preId.prePartner;
        candidatePool = candidatePool.filter((inv) => invoiceMatchesPartner(inv, lockedPartner));
      }

      if (candidatePool.length > 0) {
        // Lọc qua cả 3 Cổng Chặn (Đối tác, Số HĐ, Ngày HĐ) — loại bỏ hoàn toàn các ứng viên mâu thuẫn
        const scored = candidatePool
          .map((inv) => scoreSingleInvoiceCandidate(inv, row, extracted, descUpper, preId))
          .filter((item) => item.allowed)
          .sort((a, b) => {
            if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
            if (b.identityScore !== a.identityScore) return b.identityScore - a.identityScore;
            return b.dateScore - a.dateScore;
          });

        if (scored.length === 1) {
          const only = scored[0];
          // CHỐNG KHỚP MÙ THEO SỐ TIỀN: Chỉ tự động chốt 1-1 khi có bằng chứng định danh đủ mạnh
          // (khớp đối tác hoặc khớp số hóa đơn => identityScore >= 50).
          // Nếu sao kê chung chung chỉ trùng số tiền (identityScore < 50) -> chuyển sang Cần xác nhận!
          if (only.identityScore >= 50) {
            matchedInv = only.inv;
          } else {
            ambiguousCandidates = [only.inv];
          }
        } else if (scored.length >= 2) {
          const distinctEntityKeys = new Set(scored.map((s) => getInvoiceEntityKey(s.inv)));
          const best = scored[0];
          const bestDiffEntity = scored.find(
            (s) => getInvoiceEntityKey(s.inv) !== getInvoiceEntityKey(best.inv)
          );

          // Chuyển sang Cần chọn khi:
          // - Không có ứng viên nào đủ điểm định danh (< 50: chỉ trùng số tiền), HOẶC
          // - >= 2 đối tượng khác nhau ngang điểm định danh (chênh < 15 điểm) mà không có số HĐ xác nhận.
          const needsManualSelection =
            best.identityScore < 50 ||
            (distinctEntityKeys.size >= 2 &&
              bestDiffEntity !== undefined &&
              !best.hasInvNoMatch &&
              Math.abs(best.identityScore - bestDiffEntity.identityScore) < 15);

          if (needsManualSelection) {
            ambiguousCandidates = scored.map((s) => s.inv);
          } else {
            matchedInv = best.inv;
          }
        }
      }
    }

    // Kết quả 1: Khớp 1-1 chuẩn (đã vượt 3 cổng chặn và có bằng chứng định danh rõ ràng)
    if (matchedInv) {
      usedInvoiceIds.add(matchedInv.id);
      const partnerRes = finalizePartnerForRow(row, preId, baseAccounts, [matchedInv]);
      const taxRiskWarning = checkTaxRiskForRow(
        row.debit,
        row.counterpartyName,
        row.description,
        [matchedInv]
      );

      results[index] = {
        id: generateId(),
        ...row,
        matchTier: 'TIER2_EXACT_1_1',
        matchedInvoices: [matchedInv],
        matchNote: `Tầng 2: Khớp 1-1 HĐ ${matchedInv.soHoaDon} (${matchedInv.ngayHoaDon})`,
        counterpartyHint: extracted.counterpartyHint || undefined,
        extractedMst: extracted.extractedMst || undefined,
        extractedInvoiceNumbers:
          extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
        isContractNotInvoice: extracted.isContractNotInvoice || undefined,
        isInstallmentHint: extracted.isInstallmentHint || undefined,
        installmentLabel: extracted.installmentLabel,
        ...partnerRes,
        khoanMucCp: '',
        taxRiskWarning,
      };
      continue;
    }

    // Kết quả 2: Trùng tiền nhưng thiếu thông tin định danh (1 HĐ hoặc nhiều HĐ) — chờ kế toán xác nhận
    if (ambiguousCandidates && ambiguousCandidates.length >= 1) {
      const candidatePartnersMap = new Map<string, Partner>();
      for (const inv of ambiguousCandidates) {
        const p = findCatalogPartnerForInvoice(inv, partnerByMst, partnerByCode);
        if (p) candidatePartnersMap.set(p.id, p);
      }
      for (const p of preId.candidates) {
        candidatePartnersMap.set(p.id, p);
      }

      const ambiguousNote =
        ambiguousCandidates.length === 1
          ? 'Trùng tiền (1 HĐ cùng số tiền, thiếu định danh) — Cần xác nhận'
          : `Trùng tiền (Có ${ambiguousCandidates.length} HĐ cùng số tiền) — Cần chọn đúng HĐ`;

      results[index] = {
        id: generateId(),
        ...row,
        matchTier: 'TIER2_AMBIGUOUS_AMOUNT',
        matchedInvoices: [],
        ambiguousInvoiceCandidates: ambiguousCandidates,
        matchNote: ambiguousNote,
        counterpartyHint: extracted.counterpartyHint || undefined,
        extractedMst: extracted.extractedMst || undefined,
        extractedInvoiceNumbers:
          extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
        isContractNotInvoice: extracted.isContractNotInvoice || undefined,
        isInstallmentHint: extracted.isInstallmentHint || undefined,
        installmentLabel: extracted.installmentLabel,
        maDoiTuong: '',
        tenDoiTuong: row.counterpartyName || '',
        mstDoiTuong: '',
        diaChiDoiTuong: '',
        partnerSource: 'NONE',
        needsPartnerReview: true,
        partnerCandidates:
          candidatePartnersMap.size > 0 ? Array.from(candidatePartnersMap.values()) : undefined,
        tkNo: baseAccounts.tkNo,
        tkCo: baseAccounts.tkCo,
        khoanMucCp: '',
      };
      continue;
    }

    // ---------- Pha 2C (MỚI): Gợi ý khớp có chênh lệch / Trả một phần / Danh sách nhiều HĐ thiếu ----------
    // Chỉ kích hoạt khi ĐÚNG ĐỐI TÁC + ĐÚNG SỐ HÓA ĐƠN nhưng số tiền khác (làm tròn, trừ phí NH, trả 1 phần, thiếu 1 HĐ)
    // Tuyệt đối KHÔNG tự chốt — luôn chuyển sang TIER2_VARIANCE_SUGGESTED để kế toán duyệt 1 chạm.
    if (
      targetDirection &&
      !extracted.isContractNotInvoice &&
      extracted.invoiceNumbers.length > 0 &&
      amount > 0
    ) {
      const extractedSet = new Set(extracted.invoiceNumbers);
      const invByNoAndPartner = invoices.filter((inv) => {
        if (
          usedInvoiceIds.has(inv.id) ||
          inv.loai !== targetDirection ||
          !extractedSet.has(invoiceNormNoMap.get(inv.id) || '')
        ) {
          return false;
        }
        const partnerCheck = hasPartnerContradiction(inv, row, extracted, preId);
        if (partnerCheck.contradicts) return false;
        const strongPartnerProof =
          partnerCheck.matchesPrePartner ||
          partnerCheck.matchesAnyCandidate ||
          partnerCheck.bestDirectNameScore >= 65;
        return strongPartnerProof;
      });

      if (invByNoAndPartner.length > 0) {
        const grouped = new Map<string, InvoiceRecord[]>();
        for (const inv of invByNoAndPartner) {
          const key = getInvoiceEntityKey(inv);
          const arr = grouped.get(key) || [];
          arr.push(inv);
          grouped.set(key, arr);
        }

        let bestGroup: InvoiceRecord[] | null = null;
        let bestGroupScore = -1;
        for (const grp of grouped.values()) {
          const pCheck = hasPartnerContradiction(grp[0], row, extracted, preId);
          const score =
            (pCheck.matchesPrePartner ? 120 : pCheck.matchesAnyCandidate ? 90 : 0) +
            pCheck.bestDirectNameScore +
            grp.length * 15;
          if (score > bestGroupScore) {
            bestGroupScore = score;
            bestGroup = grp;
          }
        }

        if (bestGroup && bestGroup.length > 0) {
          // Chọn đúng 1 bản ghi đại diện cho mỗi số HĐ (ưu tiên gần ngày sao kê nhất)
          const byNoBest = new Map<string, InvoiceRecord>();
          for (const inv of bestGroup) {
            const noKey = invoiceNormNoMap.get(inv.id) || inv.soHoaDon;
            const prev = byNoBest.get(noKey);
            if (
              !prev ||
              scoreInvoiceDateProximity(inv.ngayTimestamp, row.dateTimestamp) >
                scoreInvoiceDateProximity(prev.ngayTimestamp, row.dateTimestamp)
            ) {
              byNoBest.set(noKey, inv);
            }
          }
          const suggestedList = Array.from(byNoBest.values());
          const foundNos = new Set(
            suggestedList.map((i) => invoiceNormNoMap.get(i.id) || normalizeInvoiceNo(i.soHoaDon))
          );
          const missingNos = extracted.invoiceNumbers.filter((n) => !foundNos.has(n));
          const sumInv = suggestedList.reduce((s, i) => s + i.tongTien, 0);
          const diff = Math.round(amount - sumInv);

          let varianceKind: VarianceKind | null = null;
          let varianceNote = '';

          if (extracted.invoiceNumbers.length >= 2 && missingNos.length > 0) {
            varianceKind = 'INCOMPLETE_INVOICE_LIST';
            varianceNote = `Gợi ý khớp danh sách (${suggestedList.length}/${
              extracted.invoiceNumbers.length
            } HĐ) — Thiếu HĐ ${missingNos.join(', ')} · Chênh ${
              diff > 0 ? '+' : ''
            }${formatCurrencyVN(diff)} đ`;
          } else if (
            Math.abs(diff) >= 1 &&
            Math.abs(diff) <= 100_000 &&
            Math.abs(diff) <= Math.max(100_000, sumInv * 0.05) &&
            Math.abs(diff) <= sumInv * 0.05
          ) {
            varianceKind = 'FEE_OR_ROUNDING';
            varianceNote = `Gợi ý khớp lệch phí/làm tròn — HĐ ${suggestedList
              .map((i) => i.soHoaDon)
              .join(', ')} (Chênh ${diff > 0 ? '+' : ''}${formatCurrencyVN(diff)} đ)`;
          } else if (amount > 0 && amount < sumInv) {
            varianceKind = 'PARTIAL_PAYMENT';
            const pct = Math.max(1, Math.min(99, Math.round((amount / sumInv) * 100)));
            varianceNote = `Gợi ý trả 1 phần (${pct}%) — HĐ ${suggestedList
              .map((i) => i.soHoaDon)
              .join(', ')} (Còn lại ${formatCurrencyVN(sumInv - amount)} đ)`;
          }

          if (varianceKind) {
            // Giữ đối tác từ Pha 1, hoặc bổ sung từ MST hóa đơn nếu Pha 1 chưa có mã
            let partnerRes = finalizePartnerForRow(row, preId, baseAccounts, []);
            if (!partnerRes.maDoiTuong) {
              const invPartner = findCatalogPartnerForInvoice(
                suggestedList[0],
                partnerByMst,
                partnerByCode
              );
              if (invPartner) {
                partnerRes = {
                  ...partnerRes,
                  maDoiTuong: invPartner.maDoiTuong,
                  tenDoiTuong: invPartner.tenDoiTuong,
                  mstDoiTuong: invPartner.mst || suggestedList[0].mst,
                  diaChiDoiTuong: invPartner.diaChi,
                  partnerSource: 'HINT_NAME_AUTO',
                };
              }
            }

            results[index] = {
              id: generateId(),
              ...row,
              matchTier: 'TIER2_VARIANCE_SUGGESTED',
              matchedInvoices: [],
              suggestedVarianceInvoices: suggestedList,
              varianceKind,
              varianceAmount: diff,
              missingInvoiceNumbers: missingNos.length > 0 ? missingNos : undefined,
              matchNote: varianceNote,
              counterpartyHint: extracted.counterpartyHint || undefined,
              extractedMst: extracted.extractedMst || undefined,
              extractedInvoiceNumbers: extracted.invoiceNumbers,
              isContractNotInvoice: false,
              isInstallmentHint: extracted.isInstallmentHint || undefined,
              installmentLabel: extracted.installmentLabel,
              ...partnerRes,
              needsPartnerReview: true,
              khoanMucCp: '',
            };
            continue;
          }
        }
      }
    }

    // Kết quả 3 (Pha 3): Chưa khớp hóa đơn nhưng vẫn giữ nguyên Mã đối tượng từ Pha 1 nếu có
    const partnerRes = finalizePartnerForRow(row, preId, baseAccounts, []);
    const unmatchedReason = extracted.isContractNotInvoice
      ? 'Diễn giải ghi Hợp đồng (không tự ghép hóa đơn)'
      : extracted.invoiceNumbers.length > 0
      ? `Không tìm thấy HĐ ${extracted.invoiceNumbers.join(', ')} phù hợp trong bảng kê kỳ này`
      : partnerRes.maDoiTuong
      ? `Đã nhận diện đối tác (${partnerRes.maDoiTuong}), chưa có HĐ khớp số tiền`
      : 'Chưa xác định được đối tác hoặc hóa đơn tương ứng';

    const baseUnmatchedNote =
      isDebit || isCredit
        ? extracted.installmentLabel
          ? `Chưa khớp hóa đơn · ${extracted.installmentLabel}`
          : 'Chưa khớp hóa đơn'
        : '';

    results[index] = {
      id: generateId(),
      ...row,
      matchTier: 'UNMATCHED',
      matchedInvoices: [],
      unmatchedReason: isDebit || isCredit ? unmatchedReason : undefined,
      matchNote: baseUnmatchedNote,
      counterpartyHint: extracted.counterpartyHint || undefined,
      extractedMst: extracted.extractedMst || undefined,
      extractedInvoiceNumbers:
        extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
      isContractNotInvoice: extracted.isContractNotInvoice || undefined,
      isInstallmentHint: extracted.isInstallmentHint || undefined,
      installmentLabel: extracted.installmentLabel,
      ...partnerRes,
      khoanMucCp: '',
    };
  }

  // ==================== PASS 2: TẦNG 3A — GỢI Ý THANH TOÁN GỘP (1-NHIỀU) ====================
  // Luôn khóa chặt theo đối tượng đã nhận diện (không bao giờ gộp hóa đơn của MST khác)
  for (const row of results) {
    if (row.matchTier !== 'UNMATCHED' || row.isContractNotInvoice) continue;
    // Nếu diễn giải đã ghi rõ 1 số HĐ cụ thể (VD: HD 25), không gợi ý gộp nhiều HĐ khác số
    if (row.extractedInvoiceNumbers && row.extractedInvoiceNumbers.length === 1) continue;
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;
    if (amount <= 0) continue;

    const targetDirection =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    if (!targetDirection) continue;

    const assignedPartner = row.maDoiTuong
      ? partnerByCode.get(normalizeMstKey(row.maDoiTuong))
      : undefined;

    let candidateMst = normalizeMstKey(row.mstDoiTuong || assignedPartner?.mst);
    if (!candidateMst && !assignedPartner) {
      const unusedDir = invoices.filter(
        (inv) => !usedInvoiceIds.has(inv.id) && inv.loai === targetDirection && inv.mst
      );
      const uniqueMsts = new Map<string, string>();
      for (const inv of unusedDir) {
        const key = normalizeMstKey(inv.mst);
        if (key && !uniqueMsts.has(key)) uniqueMsts.set(key, inv.tenDoiTuong);
      }

      const scoredMsts: { mst: string; score: number }[] = [];
      for (const [mst, name] of uniqueMsts.entries()) {
        const s = row.counterpartyHint
          ? calculateHintPartnerScore(row.counterpartyHint, name)
          : calculateCompanyMatchScore(`${row.counterpartyName} ${row.description}`, name);
        if (s >= 80) {
          scoredMsts.push({ mst, score: s });
        }
      }
      scoredMsts.sort((a, b) => b.score - a.score);
      // Chỉ tự động gán MST để tìm tổ hợp gộp nếu có duy nhất 1 MST rõ ràng (>= 80%)
      if (
        scoredMsts.length === 1 ||
        (scoredMsts.length >= 2 && scoredMsts[0].score - scoredMsts[1].score >= 15)
      ) {
        candidateMst = scoredMsts[0].mst;
      }
    }

    if (!candidateMst && !assignedPartner) continue;

    const eligibleInvoices = invoices.filter((inv) => {
      if (usedInvoiceIds.has(inv.id) || inv.loai !== targetDirection) return false;
      if (
        inv.ngayTimestamp > 0 &&
        row.dateTimestamp > 0 &&
        inv.ngayTimestamp > row.dateTimestamp
      ) {
        return false;
      }
      if (assignedPartner) return invoiceMatchesPartner(inv, assignedPartner);
      return normalizeMstKey(inv.mst) === candidateMst;
    });

    const batchTolerance = Math.min(50_000, Math.round(amount * 0.02));
    const subsetRes = findSubsetSumSafe(eligibleInvoices, amount, {
      rowTimestamp: row.dateTimestamp,
      tolerance: batchTolerance,
    });
    if (subsetRes && subsetRes.invoices.length >= 2) {
      const subset = subsetRes.invoices;
      row.matchTier = 'TIER3_BATCH_SUGGESTED';
      row.suggestedBatchInvoices = subset;
      row.suggestedBatchVariance = subsetRes.variance !== 0 ? subsetRes.variance : undefined;
      row.unmatchedReason = undefined;
      row.matchNote =
        subsetRes.variance !== 0
          ? `Tầng 3: Gợi ý thanh toán gộp ${subset.length} HĐ (${subset
              .map((i) => i.soHoaDon)
              .join(', ')}) · Lệch ${subsetRes.variance > 0 ? '+' : ''}${formatCurrencyVN(
              subsetRes.variance
            )} đ`
          : `Tầng 3: Gợi ý thanh toán gộp ${subset.length} HĐ (${subset
              .map((i) => i.soHoaDon)
              .join(', ')})`;

      if (!row.maDoiTuong) {
        const p = findCatalogPartnerForInvoice(subset[0], partnerByMst, partnerByCode);
        if (p) {
          row.maDoiTuong = p.maDoiTuong;
          row.tenDoiTuong = p.tenDoiTuong;
          row.mstDoiTuong = p.mst;
          row.diaChiDoiTuong = p.diaChi;
          row.partnerSource = 'MST_INVOICE';
          row.needsPartnerReview = false;
        }
      }
    }
  }

  // ==================== PASS 3: TẦNG 3B — THANH TOÁN NHIỀU ĐỢT (NHIỀU-1) ====================
  // Gồm cả các dòng UNMATCHED và các dòng đang gợi ý PARTIAL_PAYMENT (nếu nhiều đợt trong cùng kỳ cộng lại bằng đủ 1 HĐ -> tự chốt luôn!)
  const unmatchedGroups = new Map<
    string,
    {
      direction: 'BAN_RA' | 'MUA_VAO';
      mst: string;
      maDoiTuong: string;
      hint: string;
      rows: ReconciledRow[];
    }
  >();

  for (const row of results) {
    const eligibleForManyToOne =
      row.matchTier === 'UNMATCHED' ||
      (row.matchTier === 'TIER2_VARIANCE_SUGGESTED' && row.varianceKind === 'PARTIAL_PAYMENT');
    if (!eligibleForManyToOne || row.isContractNotInvoice) continue;
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;
    if (amount <= 0) continue;

    const direction: 'BAN_RA' | 'MUA_VAO' | null =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    if (!direction) continue;
    const mstKey = normalizeMstKey(row.mstDoiTuong);
    const codeKey = normalizeMstKey(row.maDoiTuong);
    const hintKey = (row.counterpartyHint || '').trim().toUpperCase();

    const entityKey = mstKey
      ? `MST:${mstKey}`
      : codeKey
      ? `CODE:${codeKey}`
      : hintKey
      ? `HINT:${hintKey}`
      : '';
    if (!entityKey) continue;

    const mapKey = `${direction}|${entityKey}`;
    let group = unmatchedGroups.get(mapKey);
    if (!group) {
      group = { direction, mst: mstKey, maDoiTuong: codeKey, hint: hintKey, rows: [] };
      unmatchedGroups.set(mapKey, group);
    }
    group.rows.push(row);
    if (!group.mst && mstKey) group.mst = mstKey;
    if (!group.maDoiTuong && codeKey) group.maDoiTuong = codeKey;
    if (!group.hint && hintKey) group.hint = hintKey;
  }

  for (const group of unmatchedGroups.values()) {
    if (group.rows.length < 2) continue;
    const groupPartner = group.maDoiTuong ? partnerByCode.get(group.maDoiTuong) : undefined;

    const partnerInvoices = invoices
      .filter((inv) => {
        if (usedInvoiceIds.has(inv.id) || inv.loai !== group.direction || inv.tongTien <= 0) {
          return false;
        }
        if (groupPartner) return invoiceMatchesPartner(inv, groupPartner);
        if (group.mst && normalizeMstKey(inv.mst) === group.mst) return true;
        if (group.hint) {
          return calculateHintPartnerScore(group.hint, inv.tenDoiTuong) >= 80;
        }
        return false;
      })
      .sort((a, b) => b.tongTien - a.tongTien);

    if (partnerInvoices.length === 0) continue;

    const remainingRows = [...group.rows];
    for (const inv of partnerInvoices) {
      if (remainingRows.length < 2) break;
      const exactCombo = findManyToOneRowCombination(remainingRows, inv.tongTien, inv.soHoaDon, 0);
      if (exactCombo && exactCombo.rows.length >= 2) {
        usedInvoiceIds.add(inv.id);
        const matchedCombo = exactCombo.rows;
        const matchedIds = new Set(matchedCombo.map((r) => r.id));
        const invPartner = findCatalogPartnerForInvoice(inv, partnerByMst, partnerByCode);

        for (const r of matchedCombo) {
          r.matchTier = 'TIER3_BATCH_CONFIRMED';
          r.matchedInvoices = [inv];
          r.suggestedVarianceInvoices = undefined;
          r.varianceKind = undefined;
          r.varianceAmount = undefined;
          r.missingInvoiceNumbers = undefined;
          r.unmatchedReason = undefined;
          r.matchNote = `Thanh toán nhiều đợt (Đặt cọc / Còn lại) — HĐ ${inv.soHoaDon} (${matchedCombo.length} đợt)`;

          if (invPartner && (!r.maDoiTuong || r.partnerSource === 'FUZZY_NAME')) {
            r.maDoiTuong = invPartner.maDoiTuong;
            r.tenDoiTuong = invPartner.tenDoiTuong;
            r.mstDoiTuong = invPartner.mst;
            r.diaChiDoiTuong = invPartner.diaChi;
            r.partnerSource = 'MST_INVOICE';
            r.needsPartnerReview = false;
          } else if (!r.mstDoiTuong && inv.mst) {
            r.mstDoiTuong = inv.mst;
            r.needsPartnerReview = false;
          } else {
            r.needsPartnerReview = false;
          }

          r.taxRiskWarning = checkTaxRiskForRow(r.debit, r.counterpartyName, r.description, [inv]);
        }

        for (let idx = remainingRows.length - 1; idx >= 0; idx--) {
          if (matchedIds.has(remainingRows[idx].id)) {
            remainingRows.splice(idx, 1);
          }
        }
        continue;
      }

      // Lượt dự phòng: nhiều đợt cộng lại lệch nhỏ <= 10.000đ -> gợi ý chờ duyệt (không tự chốt)
      const nearCombo = findManyToOneRowCombination(
        remainingRows,
        inv.tongTien,
        inv.soHoaDon,
        10_000
      );
      if (nearCombo && nearCombo.rows.length >= 2 && nearCombo.variance !== 0) {
        const matchedIds = new Set(nearCombo.rows.map((r) => r.id));
        for (const r of nearCombo.rows) {
          if (r.matchTier === 'UNMATCHED') {
            r.matchTier = 'TIER2_VARIANCE_SUGGESTED';
            r.suggestedVarianceInvoices = [inv];
            r.varianceKind = 'FEE_OR_ROUNDING';
            r.varianceAmount = nearCombo.variance;
            r.unmatchedReason = undefined;
            r.needsPartnerReview = true;
            r.matchNote = `Gợi ý thanh toán ${nearCombo.rows.length} đợt — HĐ ${
              inv.soHoaDon
            } (Tổng lệch ${nearCombo.variance > 0 ? '+' : ''}${formatCurrencyVN(
              nearCombo.variance
            )} đ)`;
          }
        }
        for (let idx = remainingRows.length - 1; idx >= 0; idx--) {
          if (matchedIds.has(remainingRows[idx].id)) {
            remainingRows.splice(idx, 1);
          }
        }
      }
    }
  }

  return results;
}

/**
 * Khi kế toán chọn đúng 1 hóa đơn trong danh sách "Trùng tiền (Có X HĐ cùng số tiền)":
 * - Chốt khớp 1-1 hóa đơn đó
 * - Đồng thời điền Mã đối tượng / Tên / MST chuẩn từ danh mục đối tượng
 * - Loại hóa đơn vừa chốt khỏi danh sách ứng viên trùng tiền của các dòng khác (nếu có)
 */
export function selectAmbiguousInvoiceOnRow(
  rows: ReconciledRow[],
  rowId: string,
  chosenInvoice: InvoiceRecord,
  partners: Partner[]
): ReconciledRow[] {
  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    const mstKey = normalizeMstKey(p.mst);
    if (mstKey) partnerByMst.set(mstKey, p);
    const codeKey = normalizeMstKey(p.maDoiTuong);
    if (codeKey) partnerByCode.set(codeKey, p);
  }

  const matchedPartner = findCatalogPartnerForInvoice(chosenInvoice, partnerByMst, partnerByCode);

  return rows.map((row) => {
    if (row.id === rowId) {
      const taxRiskWarning = checkTaxRiskForRow(
        row.debit,
        row.counterpartyName,
        row.description,
        [chosenInvoice]
      );
      return {
        ...row,
        matchTier: 'TIER2_EXACT_1_1',
        matchedInvoices: [chosenInvoice],
        ambiguousInvoiceCandidates: undefined,
        suggestedBatchInvoices: undefined,
        matchNote: `Tầng 2: Đã chọn khớp 1-1 HĐ ${chosenInvoice.soHoaDon} (${chosenInvoice.ngayHoaDon})`,
        maDoiTuong: matchedPartner ? matchedPartner.maDoiTuong : row.maDoiTuong,
        tenDoiTuong: matchedPartner ? matchedPartner.tenDoiTuong : chosenInvoice.tenDoiTuong,
        mstDoiTuong: matchedPartner ? matchedPartner.mst || chosenInvoice.mst : chosenInvoice.mst,
        diaChiDoiTuong: matchedPartner ? matchedPartner.diaChi : row.diaChiDoiTuong,
        partnerSource: matchedPartner ? 'MST_INVOICE' : row.partnerSource,
        needsPartnerReview: false,
        taxRiskWarning,
      };
    }

    // Loại hóa đơn đã chọn khỏi danh sách ứng viên của các dòng trùng tiền khác
    if (
      row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' &&
      row.ambiguousInvoiceCandidates &&
      row.ambiguousInvoiceCandidates.some((inv) => inv.id === chosenInvoice.id)
    ) {
      const remaining = row.ambiguousInvoiceCandidates.filter(
        (inv) => inv.id !== chosenInvoice.id
      );
      if (remaining.length === 0) {
        return {
          ...row,
          matchTier: 'UNMATCHED',
          ambiguousInvoiceCandidates: undefined,
          matchNote: 'Chưa khớp hóa đơn',
          needsPartnerReview: false,
        };
      }
      return {
        ...row,
        ambiguousInvoiceCandidates: remaining,
        matchNote:
          remaining.length === 1
            ? 'Trùng tiền (Còn 1 HĐ cùng số tiền, thiếu định danh) — Cần xác nhận'
            : `Trùng tiền (Còn ${remaining.length} HĐ cùng số tiền) — Cần chọn đúng HĐ`,
      };
    }

    return row;
  });
}

/**
 * Khi kế toán xác nhận dòng trùng tiền không thuộc bất kỳ hóa đơn gợi ý nào -> chuyển về Chưa khớp hóa đơn.
 */
export function dismissAmbiguousInvoiceOnRow(
  rows: ReconciledRow[],
  rowId: string
): ReconciledRow[] {
  return rows.map((row) => {
    if (row.id !== rowId || row.matchTier !== 'TIER2_AMBIGUOUS_AMOUNT') {
      return row;
    }
    return {
      ...row,
      matchTier: 'UNMATCHED',
      matchedInvoices: [],
      ambiguousInvoiceCandidates: undefined,
      matchNote: 'Chưa khớp hóa đơn (Đã bỏ qua gợi ý trùng tiền)',
      needsPartnerReview: false,
    };
  });
}

/**
 * Khi kế toán bấm "Xác nhận khớp" trên dòng gợi ý lệch phí / làm tròn / trả 1 phần / danh sách nhiều HĐ thiếu:
 * - Chốt liên kết hóa đơn (giữ nguyên số tiền thực phát sinh trên sao kê để không làm lệch số dư ngân hàng)
 * - Cập nhật Mã đối tượng chuẩn từ MST hóa đơn nếu còn thiếu/mờ
 * - Ghi chú chênh lệch rõ ràng vào Báo cáo kiểm soát
 * - Riêng trường hợp trả một phần (PARTIAL_PAYMENT) không xóa hóa đơn khỏi các dòng trả phần còn lại khác
 */
export function confirmVarianceMatchOnRow(
  rows: ReconciledRow[],
  rowId: string,
  partners: Partner[]
): ReconciledRow[] {
  const target = rows.find((r) => r.id === rowId);
  if (
    !target ||
    target.matchTier !== 'TIER2_VARIANCE_SUGGESTED' ||
    !target.suggestedVarianceInvoices ||
    target.suggestedVarianceInvoices.length === 0
  ) {
    return rows;
  }

  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    const mstKey = normalizeMstKey(p.mst);
    if (mstKey) partnerByMst.set(mstKey, p);
    const codeKey = normalizeMstKey(p.maDoiTuong);
    if (codeKey) partnerByCode.set(codeKey, p);
  }

  const confirmed = target.suggestedVarianceInvoices;
  const confirmedIds = new Set(confirmed.map((i) => i.id));
  const shouldReleaseFromOthers = target.varianceKind !== 'PARTIAL_PAYMENT';
  const sumInv = confirmed.reduce((s, i) => s + i.tongTien, 0);
  const stmtAmt = target.credit > 0 ? target.credit : target.debit;
  const diff = Math.round(stmtAmt - sumInv);
  const invNosText = confirmed.map((i) => i.soHoaDon).join(', ');

  let confirmedNote = '';
  if (target.varianceKind === 'PARTIAL_PAYMENT') {
    const pct = Math.max(1, Math.min(99, Math.round((stmtAmt / sumInv) * 100)));
    confirmedNote = `Đã xác nhận trả 1 phần (${pct}%) — HĐ ${invNosText} (Còn lại ${formatCurrencyVN(
      Math.max(0, sumInv - stmtAmt)
    )} đ)`;
  } else if (target.varianceKind === 'INCOMPLETE_INVOICE_LIST') {
    const missingText =
      target.missingInvoiceNumbers && target.missingInvoiceNumbers.length > 0
        ? ` · Thiếu HĐ ${target.missingInvoiceNumbers.join(', ')}`
        : '';
    confirmedNote = `Đã xác nhận khớp ${confirmed.length} HĐ (${invNosText})${missingText} · Chênh ${
      diff > 0 ? '+' : ''
    }${formatCurrencyVN(diff)} đ`;
  } else {
    confirmedNote = `Đã xác nhận khớp lệch phí/làm tròn — HĐ ${invNosText} (Chênh ${
      diff > 0 ? '+' : ''
    }${formatCurrencyVN(diff)} đ)`;
  }

  const matchedPartner = findCatalogPartnerForInvoice(confirmed[0], partnerByMst, partnerByCode);

  return rows.map((row) => {
    if (row.id === rowId) {
      const taxRiskWarning = checkTaxRiskForRow(
        row.debit,
        row.counterpartyName,
        row.description,
        confirmed
      );
      const shouldUpgradePartner =
        matchedPartner &&
        (!row.maDoiTuong ||
          row.partnerSource === 'FUZZY_NAME' ||
          row.partnerSource === 'HINT_NAME_AUTO');
      return {
        ...row,
        matchTier: confirmed.length > 1 ? 'TIER3_BATCH_CONFIRMED' : 'TIER2_EXACT_1_1',
        matchedInvoices: confirmed,
        suggestedVarianceInvoices: undefined,
        varianceKind: undefined,
        varianceAmount: undefined,
        missingInvoiceNumbers: undefined,
        ambiguousInvoiceCandidates: undefined,
        suggestedBatchInvoices: undefined,
        suggestedBatchVariance: undefined,
        unmatchedReason: undefined,
        matchNote: confirmedNote,
        maDoiTuong: shouldUpgradePartner ? matchedPartner.maDoiTuong : row.maDoiTuong,
        tenDoiTuong: shouldUpgradePartner
          ? matchedPartner.tenDoiTuong
          : row.tenDoiTuong || confirmed[0].tenDoiTuong,
        mstDoiTuong: shouldUpgradePartner
          ? matchedPartner.mst || confirmed[0].mst
          : row.mstDoiTuong || confirmed[0].mst,
        diaChiDoiTuong: shouldUpgradePartner ? matchedPartner.diaChi : row.diaChiDoiTuong,
        partnerSource: shouldUpgradePartner ? 'MST_INVOICE' : row.partnerSource,
        needsPartnerReview: false,
        taxRiskWarning,
      };
    }

    if (shouldReleaseFromOthers) {
      if (
        row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' &&
        row.ambiguousInvoiceCandidates?.some((inv) => confirmedIds.has(inv.id))
      ) {
        const remaining = row.ambiguousInvoiceCandidates.filter((inv) => !confirmedIds.has(inv.id));
        if (remaining.length === 0) {
          return {
            ...row,
            matchTier: 'UNMATCHED' as const,
            ambiguousInvoiceCandidates: undefined,
            matchNote: 'Chưa khớp hóa đơn',
            needsPartnerReview: false,
          };
        }
        return {
          ...row,
          ambiguousInvoiceCandidates: remaining,
          matchNote: `Trùng tiền (Còn ${remaining.length} HĐ cùng số tiền) — Cần chọn đúng HĐ`,
        };
      }

      if (
        row.matchTier === 'TIER2_VARIANCE_SUGGESTED' &&
        row.varianceKind !== 'PARTIAL_PAYMENT' &&
        row.suggestedVarianceInvoices?.some((inv) => confirmedIds.has(inv.id))
      ) {
        const remaining = row.suggestedVarianceInvoices.filter((inv) => !confirmedIds.has(inv.id));
        if (remaining.length === 0) {
          return {
            ...row,
            matchTier: 'UNMATCHED' as const,
            suggestedVarianceInvoices: undefined,
            varianceKind: undefined,
            varianceAmount: undefined,
            missingInvoiceNumbers: undefined,
            matchNote: 'Chưa khớp hóa đơn',
            needsPartnerReview: false,
          };
        }
      }
    }

    return row;
  });
}

/**
 * Khi kế toán bấm "Bỏ qua" gợi ý khớp lệch tiền / trả một phần:
 * - Chuyển về Chưa khớp hóa đơn nhưng GIỮ NGUYÊN Mã đối tượng đã nhận diện từ Pha 1.
 */
export function dismissVarianceMatchOnRow(
  rows: ReconciledRow[],
  rowId: string
): ReconciledRow[] {
  return rows.map((row) => {
    if (row.id !== rowId || row.matchTier !== 'TIER2_VARIANCE_SUGGESTED') {
      return row;
    }
    return {
      ...row,
      matchTier: 'UNMATCHED',
      matchedInvoices: [],
      suggestedVarianceInvoices: undefined,
      varianceKind: undefined,
      varianceAmount: undefined,
      missingInvoiceNumbers: undefined,
      matchNote: 'Chưa khớp hóa đơn (Đã bỏ qua gợi ý lệch tiền)',
      needsPartnerReview: false,
    };
  });
}

export interface PartnerResyncResult {
  nextRows: ReconciledRow[];
  syncAction:
    | 'UNCHANGED'
    | 'UNLINKED_ONLY'
    | 'RELINKED_1_1'
    | 'RELINKED_BATCH_CONFIRMED'
    | 'RELINKED_BATCH_SUGGESTED';
  unlinkedInvoiceNos: string[];
  relinkedInvoiceNos: string[];
}

/**
 * Đồng bộ thông minh khi kế toán sửa tay / đổi Mã đối tượng trên bảng:
 * 1) Nếu dòng đang gắn hóa đơn của MST/đối tượng khác -> tự động gỡ liên kết hóa đơn cũ bị sai.
 * 2) Tự động quét lại trong danh sách hóa đơn chưa khớp của đúng đối tượng mới chọn xem có
 *    hóa đơn 1-1, danh sách nhiều số HĐ, hoặc tổ hợp gộp 1-nhiều nào khớp số tiền để nối lại ngay.
 */
export function reassignPartnerAndResyncInvoices(
  rows: ReconciledRow[],
  rowId: string,
  newPartner: Partner,
  allInvoices: InvoiceRecord[],
  partnerSource: ReconciledRow['partnerSource'] = 'MANUAL'
): PartnerResyncResult {
  const targetRow = rows.find((r) => r.id === rowId);
  if (!targetRow) {
    return {
      nextRows: rows,
      syncAction: 'UNCHANGED',
      unlinkedInvoiceNos: [],
      relinkedInvoiceNos: [],
    };
  }

  const unlinkedInvoiceNos: string[] = [];
  let relinkedInvoiceNos: string[] = [];
  let syncAction: PartnerResyncResult['syncAction'] = 'UNCHANGED';

  const hasMismatchedLinked =
    targetRow.matchedInvoices.length > 0 &&
    targetRow.matchedInvoices.some((inv) => !invoiceMatchesPartner(inv, newPartner));
  const hasMismatchedSuggested =
    Boolean(targetRow.suggestedBatchInvoices?.length) &&
    targetRow.suggestedBatchInvoices!.some((inv) => !invoiceMatchesPartner(inv, newPartner));
  const hasMismatchedVariance =
    Boolean(targetRow.suggestedVarianceInvoices?.length) &&
    targetRow.suggestedVarianceInvoices!.some((inv) => !invoiceMatchesPartner(inv, newPartner));
  const wasAmbiguous = targetRow.matchTier === 'TIER2_AMBIGUOUS_AMOUNT';
  const wasUnmatched = targetRow.matchTier === 'UNMATCHED';

  if (hasMismatchedLinked) {
    for (const inv of targetRow.matchedInvoices) {
      unlinkedInvoiceNos.push(inv.soHoaDon);
    }
  }

  // Thu thập tất cả ID hóa đơn đã được chốt ở các dòng KHÁC
  const usedByOtherRows = new Set<string>();
  for (const r of rows) {
    if (r.id === rowId) continue;
    for (const inv of r.matchedInvoices) {
      usedByOtherRows.add(inv.id);
    }
  }

  let nextTier = targetRow.matchTier;
  let nextMatchedInvoices = hasMismatchedLinked ? [] : targetRow.matchedInvoices;
  let nextSuggestedBatch = hasMismatchedSuggested ? undefined : targetRow.suggestedBatchInvoices;
  let nextSuggestedBatchVariance = hasMismatchedSuggested
    ? undefined
    : targetRow.suggestedBatchVariance;
  let nextSuggestedVariance = hasMismatchedVariance
    ? undefined
    : targetRow.suggestedVarianceInvoices;
  let nextVarianceKind = hasMismatchedVariance ? undefined : targetRow.varianceKind;
  let nextVarianceAmount = hasMismatchedVariance ? undefined : targetRow.varianceAmount;
  let nextMissingInvoiceNumbers = hasMismatchedVariance
    ? undefined
    : targetRow.missingInvoiceNumbers;
  let nextAmbiguousCandidates = wasAmbiguous ? undefined : targetRow.ambiguousInvoiceCandidates;
  let nextMatchNote = targetRow.matchNote;
  let nextTaxRiskWarning = hasMismatchedLinked ? undefined : targetRow.taxRiskWarning;

  const shouldRescanInvoices =
    targetRow.matchTier !== 'TIER1_NON_INVOICE' &&
    !targetRow.isContractNotInvoice &&
    (hasMismatchedLinked ||
      hasMismatchedSuggested ||
      hasMismatchedVariance ||
      wasAmbiguous ||
      wasUnmatched);

  const newlyClaimedIds = new Set<string>();

  if (shouldRescanInvoices) {
    const isCredit = targetRow.credit > 0;
    const isDebit = targetRow.debit > 0;
    const amount = isCredit ? targetRow.credit : targetRow.debit;
    const targetDirection =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;

    if (targetDirection && amount > 0 && allInvoices.length > 0) {
      const partnerUnusedInvoices = allInvoices.filter(
        (inv) =>
          !usedByOtherRows.has(inv.id) &&
          inv.loai === targetDirection &&
          invoiceMatchesPartner(inv, newPartner)
      );

      let foundMatch = false;

      // 1) Thử khớp danh sách nhiều số HĐ nếu diễn giải có tách >= 2 số HĐ
      if (
        targetRow.extractedInvoiceNumbers &&
        targetRow.extractedInvoiceNumbers.length >= 2 &&
        partnerUnusedInvoices.length >= 2
      ) {
        const picked = pickExactInvoicesForExtractedList(
          partnerUnusedInvoices,
          targetRow.extractedInvoiceNumbers,
          amount
        );
        if (picked && picked.length > 0) {
          nextTier = 'TIER3_BATCH_CONFIRMED';
          nextMatchedInvoices = picked;
          nextSuggestedBatch = undefined;
          nextSuggestedBatchVariance = undefined;
          nextSuggestedVariance = undefined;
          nextVarianceKind = undefined;
          nextVarianceAmount = undefined;
          nextMissingInvoiceNumbers = undefined;
          nextAmbiguousCandidates = undefined;
          nextMatchNote = `Tầng 2: Tự động nối lại ${picked.length} HĐ theo MST mới (${picked
            .map((i) => i.soHoaDon)
            .join(', ')})`;
          nextTaxRiskWarning = checkTaxRiskForRow(
            targetRow.debit,
            targetRow.counterpartyName,
            targetRow.description,
            picked
          );
          relinkedInvoiceNos = picked.map((i) => i.soHoaDon);
          picked.forEach((i) => newlyClaimedIds.add(i.id));
          syncAction = 'RELINKED_BATCH_CONFIRMED';
          foundMatch = true;
        }
      }

      // 2) Thử khớp 1-1 chính xác theo số tiền trong tập hóa đơn của đúng đối tượng mới chọn
      if (!foundMatch) {
        const descUpper = normalizeTextUpper(targetRow.description);
        const extractedNums = targetRow.extractedInvoiceNumbers || [];
        let exactSameAmount = partnerUnusedInvoices.filter(
          (inv) => Math.abs(inv.tongTien - amount) < 1
        );
        // Cổng 2: Nếu diễn giải đã ghi rõ số HĐ (VD: HD 25), chỉ nối lại hóa đơn trùng đúng số HĐ đó
        if (extractedNums.length > 0) {
          exactSameAmount = exactSameAmount.filter((inv) =>
            descriptionContainsInvoiceNo(descUpper, extractedNums, inv.soHoaDon)
          );
        }
        if (exactSameAmount.length > 0) {
          const ranked = exactSameAmount
            .map((inv) => {
              const invNoScore = descriptionContainsInvoiceNo(
                descUpper,
                extractedNums,
                inv.soHoaDon
              )
                ? 100
                : 0;
              const dateScore = scoreInvoiceDateProximity(
                inv.ngayTimestamp,
                targetRow.dateTimestamp
              );
              return { inv, score: invNoScore + dateScore };
            })
            .sort((a, b) => b.score - a.score);

          const best = ranked[0].inv;
          nextTier = 'TIER2_EXACT_1_1';
          nextMatchedInvoices = [best];
          nextSuggestedBatch = undefined;
          nextSuggestedBatchVariance = undefined;
          nextSuggestedVariance = undefined;
          nextVarianceKind = undefined;
          nextVarianceAmount = undefined;
          nextMissingInvoiceNumbers = undefined;
          nextAmbiguousCandidates = undefined;
          nextMatchNote = `Tầng 2: Tự động nối lại HĐ ${best.soHoaDon} (${best.ngayHoaDon}) theo MST đã chọn`;
          nextTaxRiskWarning = checkTaxRiskForRow(
            targetRow.debit,
            targetRow.counterpartyName,
            targetRow.description,
            [best]
          );
          relinkedInvoiceNos = [best.soHoaDon];
          newlyClaimedIds.add(best.id);
          syncAction = 'RELINKED_1_1';
          foundMatch = true;
        }
      }

      // 3) Thử tìm tổ hợp hóa đơn 1-nhiều (Subset Sum) của đúng đối tượng mới chọn
      if (!foundMatch) {
        const eligibleByDate = partnerUnusedInvoices.filter(
          (inv) =>
            inv.ngayTimestamp === 0 ||
            targetRow.dateTimestamp === 0 ||
            inv.ngayTimestamp <= targetRow.dateTimestamp
        );
        const subsetRes = findSubsetSumSafe(eligibleByDate, amount, {
          rowTimestamp: targetRow.dateTimestamp,
          tolerance: Math.min(50_000, Math.round(amount * 0.02)),
        });
        if (subsetRes && subsetRes.invoices.length >= 2) {
          const subset = subsetRes.invoices;
          nextTier = 'TIER3_BATCH_SUGGESTED';
          nextMatchedInvoices = [];
          nextSuggestedBatch = subset;
          nextSuggestedBatchVariance =
            subsetRes.variance !== 0 ? subsetRes.variance : undefined;
          nextSuggestedVariance = undefined;
          nextVarianceKind = undefined;
          nextVarianceAmount = undefined;
          nextMissingInvoiceNumbers = undefined;
          nextAmbiguousCandidates = undefined;
          nextMatchNote = `Tầng 3: Tự động gợi ý gộp ${subset.length} HĐ của ${
            newPartner.maDoiTuong
          } (${subset.map((i) => i.soHoaDon).join(', ')})${
            subsetRes.variance !== 0
              ? ` · Lệch ${subsetRes.variance > 0 ? '+' : ''}${formatCurrencyVN(
                  subsetRes.variance
                )} đ`
              : ''
          }`;
          nextTaxRiskWarning = undefined;
          relinkedInvoiceNos = subset.map((i) => i.soHoaDon);
          syncAction = 'RELINKED_BATCH_SUGGESTED';
          foundMatch = true;
        }
      }

      if (
        !foundMatch &&
        (hasMismatchedLinked || hasMismatchedSuggested || hasMismatchedVariance || wasAmbiguous)
      ) {
        nextTier = 'UNMATCHED';
        nextMatchedInvoices = [];
        nextSuggestedBatch = undefined;
        nextSuggestedBatchVariance = undefined;
        nextSuggestedVariance = undefined;
        nextVarianceKind = undefined;
        nextVarianceAmount = undefined;
        nextMissingInvoiceNumbers = undefined;
        nextAmbiguousCandidates = undefined;
        nextMatchNote = hasMismatchedLinked
          ? 'Đã gỡ HĐ lệch MST — Chưa tìm thấy HĐ khớp của đối tượng mới'
          : 'Chưa khớp hóa đơn';
        nextTaxRiskWarning = undefined;
        syncAction = hasMismatchedLinked ? 'UNLINKED_ONLY' : 'UNCHANGED';
      }
    } else if (
      hasMismatchedLinked ||
      hasMismatchedSuggested ||
      hasMismatchedVariance ||
      wasAmbiguous
    ) {
      nextTier = 'UNMATCHED';
      nextMatchedInvoices = [];
      nextSuggestedBatch = undefined;
      nextSuggestedBatchVariance = undefined;
      nextSuggestedVariance = undefined;
      nextVarianceKind = undefined;
      nextVarianceAmount = undefined;
      nextMissingInvoiceNumbers = undefined;
      nextAmbiguousCandidates = undefined;
      nextMatchNote = hasMismatchedLinked
        ? 'Đã gỡ HĐ lệch MST — Chưa tìm thấy HĐ khớp của đối tượng mới'
        : 'Chưa khớp hóa đơn';
      nextTaxRiskWarning = undefined;
      syncAction = hasMismatchedLinked ? 'UNLINKED_ONLY' : 'UNCHANGED';
    }
  }

  const nextRows = rows.map((r) => {
    if (r.id === rowId) {
      return {
        ...r,
        maDoiTuong: newPartner.maDoiTuong,
        tenDoiTuong: newPartner.tenDoiTuong,
        mstDoiTuong: newPartner.mst || '',
        diaChiDoiTuong: newPartner.diaChi,
        partnerSource,
        needsPartnerReview: false,
        matchTier: nextTier,
        matchedInvoices: nextMatchedInvoices,
        suggestedBatchInvoices: nextSuggestedBatch,
        suggestedBatchVariance: nextSuggestedBatchVariance,
        suggestedVarianceInvoices: nextSuggestedVariance,
        varianceKind: nextVarianceKind,
        varianceAmount: nextVarianceAmount,
        missingInvoiceNumbers: nextMissingInvoiceNumbers,
        ambiguousInvoiceCandidates: nextAmbiguousCandidates,
        matchNote: nextMatchNote,
        taxRiskWarning: nextTaxRiskWarning,
      };
    }

    // Nếu hóa đơn vừa được nối lại từng nằm trong danh sách trùng tiền của dòng khác -> loại ra để tránh trùng
    if (
      newlyClaimedIds.size > 0 &&
      r.matchTier === 'TIER2_AMBIGUOUS_AMOUNT' &&
      r.ambiguousInvoiceCandidates &&
      r.ambiguousInvoiceCandidates.some((inv) => newlyClaimedIds.has(inv.id))
    ) {
      const remaining = r.ambiguousInvoiceCandidates.filter((inv) => !newlyClaimedIds.has(inv.id));
      if (remaining.length === 0) {
        return {
          ...r,
          matchTier: 'UNMATCHED' as const,
          ambiguousInvoiceCandidates: undefined,
          matchNote: 'Chưa khớp hóa đơn',
          needsPartnerReview: false,
        };
      }
      return {
        ...r,
        ambiguousInvoiceCandidates: remaining,
        matchNote: `Trùng tiền (Còn ${remaining.length} HĐ cùng số tiền) — Cần chọn đúng HĐ`,
      };
    }

    return r;
  });

  return {
    nextRows,
    syncAction,
    unlinkedInvoiceNos,
    relinkedInvoiceNos,
  };
}

export function confirmBatchMatchOnRow(
  rows: ReconciledRow[],
  rowId: string,
  partners: Partner[]
): ReconciledRow[] {
  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    const mstKey = normalizeMstKey(p.mst);
    if (mstKey) partnerByMst.set(mstKey, p);
    const codeKey = normalizeMstKey(p.maDoiTuong);
    if (codeKey) partnerByCode.set(codeKey, p);
  }

  return rows.map((row) => {
    if (row.id !== rowId || !row.suggestedBatchInvoices || row.suggestedBatchInvoices.length === 0) {
      return row;
    }
    const expectedDir = row.credit > 0 ? 'BAN_RA' : 'MUA_VAO';
    const confirmed = row.suggestedBatchInvoices.filter((inv) => inv.loai === expectedDir);
    if (confirmed.length === 0) return row;
    const mst = confirmed[0].mst;
    let maDoiTuong = row.maDoiTuong;
    let tenDoiTuong = row.tenDoiTuong;
    let mstDoiTuong = row.mstDoiTuong || mst;
    let diaChiDoiTuong = row.diaChiDoiTuong;
    let partnerSource = row.partnerSource;
    let needsPartnerReview = row.needsPartnerReview;

    if (
      mst &&
      (!maDoiTuong || partnerSource === 'FUZZY_NAME' || partnerSource === 'HINT_NAME_AUTO')
    ) {
      const p = findCatalogPartnerForInvoice(confirmed[0], partnerByMst, partnerByCode);
      if (p) {
        maDoiTuong = p.maDoiTuong;
        tenDoiTuong = p.tenDoiTuong;
        mstDoiTuong = p.mst;
        diaChiDoiTuong = p.diaChi;
        partnerSource = 'MST_INVOICE';
        needsPartnerReview = false;
      }
    }

    const taxRiskWarning = checkTaxRiskForRow(
      row.debit,
      row.counterpartyName,
      row.description,
      confirmed
    );

    const batchDiff = row.suggestedBatchVariance || 0;
    return {
      ...row,
      matchTier: 'TIER3_BATCH_CONFIRMED',
      matchedInvoices: confirmed,
      suggestedBatchInvoices: undefined,
      suggestedBatchVariance: undefined,
      unmatchedReason: undefined,
      matchNote: `Tầng 3: Đã xác nhận khớp gộp ${confirmed.length} HĐ (${confirmed
        .map((i) => i.soHoaDon)
        .join(', ')})${
        batchDiff !== 0
          ? ` · Lệch ${batchDiff > 0 ? '+' : ''}${formatCurrencyVN(batchDiff)} đ`
          : ''
      }`,
      maDoiTuong,
      tenDoiTuong,
      mstDoiTuong,
      diaChiDoiTuong,
      partnerSource,
      needsPartnerReview,
      taxRiskWarning,
    };
  });
}

/**
 * Tính năng 6: Tìm các dòng tương tự trong cùng phiên đang thiếu mã hoặc cần duyệt có chung counterpartyHint
 */
export function findSimilarRowsForPropagation(
  rows: ReconciledRow[],
  sourceRow: ReconciledRow,
  companyShortName?: string,
  companyFullName?: string
): { hint: string; similarRowIds: string[] } {
  const hint = (sourceRow.counterpartyHint || '').trim().toUpperCase();
  if (
    !hint ||
    hint.length < 2 ||
    !validateKeywordRulePattern(hint, companyShortName, companyFullName).valid
  ) {
    return { hint: '', similarRowIds: [] };
  }

  const similarRowIds: string[] = [];
  for (const r of rows) {
    if (r.id === sourceRow.id) continue;
    if (r.matchTier === 'TIER1_NON_INVOICE') continue;
    const isEligible = !r.maDoiTuong.trim() || r.needsPartnerReview;
    if (!isEligible) continue;

    const otherHint = (r.counterpartyHint || '').trim().toUpperCase();
    if (otherHint && otherHint === hint) {
      similarRowIds.push(r.id);
      continue;
    }

    // Trường hợp dự phòng: cụm hint xuất hiện rõ ràng nguyên từ trong diễn giải của dòng khác
    if (hint.length >= 3) {
      const otherText = normalizeTextUpper(`${r.description} ${r.counterpartyName}`);
      if (` ${otherText} `.includes(` ${hint} `)) {
        similarRowIds.push(r.id);
      }
    }
  }

  return { hint, similarRowIds };
}

export function requiresPartnerCode(tkNo: string, tkCo: string): boolean {
  const prefixes = ['131', '331', '141'];
  const n = tkNo.trim();
  const c = tkCo.trim();
  return prefixes.some((p) => n.startsWith(p) || c.startsWith(p));
}

export function computeValidationSummary(
  rows: ReconciledRow[],
  partners: Partner[],
  openingBalance: number,
  expectedClosingBalance: number | null
): ValidationSummary {
  const validCodes = new Set(partners.map((p) => p.maDoiTuong.trim().toUpperCase()));

  let totalDebit = 0;
  let totalCredit = 0;
  const missingPartnerRows: string[] = [];
  const taxRiskRows: string[] = [];
  const issues: ValidationIssue[] = [];

  for (const row of rows) {
    totalDebit += row.debit;
    totalCredit += row.credit;

    if (requiresPartnerCode(row.tkNo, row.tkCo)) {
      const code = row.maDoiTuong.trim().toUpperCase();
      if (!code) {
        missingPartnerRows.push(row.id);
        issues.push({
          rowId: row.id,
          rowIndex: row.rowIndex,
          type: 'MISSING_PARTNER_CODE',
          message: `Dòng #${row.rowIndex}: Tài khoản ${row.tkNo}/${row.tkCo} bắt buộc phải có Mã đối tượng.`,
        });
      } else if (!validCodes.has(code)) {
        missingPartnerRows.push(row.id);
        issues.push({
          rowId: row.id,
          rowIndex: row.rowIndex,
          type: 'MISSING_PARTNER_CODE',
          message: `Dòng #${row.rowIndex}: Mã đối tượng "${row.maDoiTuong}" chưa tồn tại trong danh mục công ty.`,
        });
      }
    }

    if (row.taxRiskWarning) {
      taxRiskRows.push(row.id);
      issues.push({
        rowId: row.id,
        rowIndex: row.rowIndex,
        type: 'TAX_DEDUCTION_RISK',
        message: `Dòng #${row.rowIndex}: ${row.taxRiskWarning}`,
      });
    }
  }

  const computedClosingBalance = Math.round(openingBalance + totalCredit - totalDebit);
  const balanceVariance =
    expectedClosingBalance !== null
      ? Math.round(computedClosingBalance - expectedClosingBalance)
      : 0;
  const hasBalanceError = expectedClosingBalance !== null && Math.abs(balanceVariance) >= 1;

  const totalBlockingErrors = (hasBalanceError ? 1 : 0) + missingPartnerRows.length;

  return {
    openingBalance,
    expectedClosingBalance,
    computedClosingBalance,
    totalDebit: Math.round(totalDebit),
    totalCredit: Math.round(totalCredit),
    balanceVariance,
    hasBalanceError,
    missingPartnerRows,
    taxRiskRows,
    totalBlockingErrors,
    issues,
  };
}

export interface LearnedRuleCandidate {
  pattern: string;
  matchType: 'KEYWORD' | 'COUNTERPARTY_STK';
  maDoiTuong: string;
  tkNoGoiY?: string;
  tkCoGoiY?: string;
}

/**
 * Trích xuất hàng loạt quy tắc ánh xạ từ các dòng đã khớp chuẩn Ưu tiên 1 (MST_INVOICE).
 * Bảo vệ nghiêm ngặt:
 * 1) Loại bỏ hoàn toàn từ khóa chứa tên chính công ty mình (VD: MNP, MNP VIET NAM) hoặc mã GD ngân hàng (GD 6138...)
 * 2) Chỉ dùng counterpartyHint nếu khớp tên đối tượng thật; ngược lại lấy tên lõi đối tượng sạch
 * 3) Tự động loại bỏ từ khóa bị trùng chéo giữa >= 2 mã đối tượng khác nhau
 */
export function extractBulkRuleCandidates(
  rows: ReconciledRow[],
  companyShortName?: string,
  companyFullName?: string
): LearnedRuleCandidate[] {
  const stkCandidates = new Map<string, LearnedRuleCandidate>();
  const kwCandidates = new Map<string, LearnedRuleCandidate>();
  const kwPartnerCodes = new Map<string, Set<string>>();

  for (const row of rows) {
    if (row.partnerSource !== 'MST_INVOICE' || !row.maDoiTuong.trim()) continue;
    const code = row.maDoiTuong.trim();
    const codeUpper = code.toUpperCase();

    // 1. Nếu sao kê có STK đối ứng rõ ràng -> ưu tiên học theo STK đối ứng (chính xác 100%)
    const stk = row.counterpartyAccount.trim();
    if (stk && stk.length >= 6) {
      if (!stkCandidates.has(stk)) {
        stkCandidates.set(stk, {
          pattern: stk,
          matchType: 'COUNTERPARTY_STK',
          maDoiTuong: code,
          tkNoGoiY: row.tkNo,
          tkCoGoiY: row.tkCo,
        });
      }
    }

    // 2. Chọn từ khóa sạch đại diện cho đối tượng (không bao giờ lấy tên công ty mình hay mã GD ngân hàng)
    let chosenKeyword = '';
    const rawHint = (row.counterpartyHint || '').trim();
    if (
      rawHint.length >= 3 &&
      validateKeywordRulePattern(rawHint, companyShortName, companyFullName).valid &&
      (!row.tenDoiTuong || calculateHintPartnerScore(rawHint, row.tenDoiTuong) >= 50)
    ) {
      chosenKeyword = rawHint;
    }

    if (!chosenKeyword) {
      const fromBankName = normalizeCompanyName(row.counterpartyName || '');
      if (
        fromBankName.length >= 4 &&
        validateKeywordRulePattern(fromBankName, companyShortName, companyFullName).valid
      ) {
        chosenKeyword = fromBankName;
      }
    }

    if (!chosenKeyword) {
      const fromPartnerName = normalizeCompanyName(row.tenDoiTuong || '');
      if (
        fromPartnerName.length >= 4 &&
        validateKeywordRulePattern(fromPartnerName, companyShortName, companyFullName).valid
      ) {
        chosenKeyword = fromPartnerName;
      }
    }

    if (chosenKeyword) {
      const kwKey = chosenKeyword.toUpperCase();
      let set = kwPartnerCodes.get(kwKey);
      if (!set) {
        set = new Set<string>();
        kwPartnerCodes.set(kwKey, set);
      }
      set.add(codeUpper);

      if (!kwCandidates.has(kwKey)) {
        kwCandidates.set(kwKey, {
          pattern: chosenKeyword,
          matchType: 'KEYWORD',
          maDoiTuong: code,
          tkNoGoiY: row.tkNo,
          tkCoGoiY: row.tkCo,
        });
      }
    }
  }

  const results: LearnedRuleCandidate[] = [...stkCandidates.values()];
  for (const [kwKey, candidate] of kwCandidates.entries()) {
    // Chỉ lưu từ khóa nếu trỏ duy nhất tới 1 mã đối tượng (tránh xung đột hàng loạt)
    const mappedCodes = kwPartnerCodes.get(kwKey);
    if (mappedCodes && mappedCodes.size === 1) {
      results.push(candidate);
    }
  }

  return results;
}
