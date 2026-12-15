import type {
  AccountingRegime,
  InvoiceRecord,
  KeywordCategoryConfig,
  MappingRule,
  NonInvoiceCategory,
  ParsedStatementRow,
  Partner,
  ReconciledRow,
  ValidationIssue,
  ValidationSummary,
} from '../types';
import {
  calculateCompanyMatchScore,
  calculateHintPartnerScore,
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
  if (extractedInvoiceNumbers.includes(normInv)) return true;

  const cleanInv = invoiceNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleanInv.length >= 3 && descUpper.includes(cleanInv)) return true;
  if (normInv.length >= 2) {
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

/**
 * Thuật toán Subset Sum có giới hạn an toàn (tránh treo trình duyệt) để gợi ý khớp thanh toán gộp (1-nhiều)
 */
function findSubsetSumSafe(
  candidates: InvoiceRecord[],
  targetAmount: number,
  maxItems = 8,
  maxVisitedNodes = 15000
): InvoiceRecord[] | null {
  // Limit candidate pool to 25 most recent invoices < targetAmount
  const pool = candidates
    .filter((inv) => inv.tongTien > 0 && inv.tongTien < targetAmount)
    .sort((a, b) => b.ngayTimestamp - a.ngayTimestamp)
    .slice(0, 25);

  if (pool.length < 2) return null;

  const totalAvailable = pool.reduce((sum, inv) => sum + inv.tongTien, 0);
  if (totalAvailable < targetAmount - 1) return null;

  const suffixSums = new Array<number>(pool.length + 1).fill(0);
  for (let i = pool.length - 1; i >= 0; i--) {
    suffixSums[i] = suffixSums[i + 1] + pool[i].tongTien;
  }

  let visited = 0;
  let solution: InvoiceRecord[] | null = null;
  const chosen: InvoiceRecord[] = [];

  function dfs(index: number, remaining: number) {
    if (solution || visited >= maxVisitedNodes) return;
    visited++;

    if (Math.abs(remaining) < 1 && chosen.length >= 2) {
      solution = [...chosen];
      return;
    }
    if (remaining < -1 || index >= pool.length || chosen.length >= maxItems) return;
    if (suffixSums[index] < remaining - 1) return;

    const inv = pool[index];
    if (inv.tongTien <= remaining + 1) {
      chosen.push(inv);
      dfs(index + 1, remaining - inv.tongTien);
      chosen.pop();
    }

    if (solution || visited >= maxVisitedNodes) return;

    dfs(index + 1, remaining);
  }

  dfs(0, targetAmount);
  return solution;
}

/**
 * Tìm tổ hợp 2 hoặc 3 dòng sao kê cộng lại bằng đúng 1 hóa đơn (Many-to-1: Đặt cọc + Phần còn lại)
 */
function findManyToOneRowCombination(
  groupRows: ReconciledRow[],
  targetInvoiceAmount: number
): ReconciledRow[] | null {
  const pool = groupRows.slice(0, 18);
  const getAmt = (r: ReconciledRow) => (r.credit > 0 ? r.credit : r.debit);

  let bestCombo: ReconciledRow[] | null = null;
  let bestPriority = -1;

  const consider = (combo: ReconciledRow[]) => {
    const hasInstallment = combo.some((r) => r.isInstallmentHint);
    const priority = (hasInstallment ? 10 : 0) + (combo.length === 2 ? 2 : 1);
    if (priority > bestPriority) {
      bestPriority = priority;
      bestCombo = combo;
    }
  };

  // Kiểm tra tổ hợp 2 dòng
  for (let i = 0; i < pool.length; i++) {
    const a = getAmt(pool[i]);
    if (a <= 0 || a >= targetInvoiceAmount) continue;
    for (let j = i + 1; j < pool.length; j++) {
      const b = getAmt(pool[j]);
      if (b <= 0) continue;
      if (Math.abs(a + b - targetInvoiceAmount) < 1) {
        consider([pool[i], pool[j]]);
      }
    }
  }

  // Kiểm tra tổ hợp 3 dòng nếu chưa có tổ hợp 2 dòng có từ khóa đặt cọc
  if (bestPriority < 12 && pool.length >= 3) {
    for (let i = 0; i < pool.length; i++) {
      const a = getAmt(pool[i]);
      if (a <= 0 || a >= targetInvoiceAmount) continue;
      for (let j = i + 1; j < pool.length; j++) {
        const ab = a + getAmt(pool[j]);
        if (ab >= targetInvoiceAmount) continue;
        for (let k = j + 1; k < pool.length; k++) {
          const c = getAmt(pool[k]);
          if (c <= 0) continue;
          if (Math.abs(ab + c - targetInvoiceAmount) < 1) {
            consider([pool[i], pool[j], pool[k]]);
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
}

interface PartnerHintMatchResult {
  partner: Partner;
  score: number;
  source: 'HINT_NAME_AUTO' | 'FUZZY_NAME';
  needsReview: boolean;
  candidates: Partner[];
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
  } = params;

  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    if (p.mst) partnerByMst.set(p.mst.trim(), p);
    partnerByCode.set(p.maDoiTuong.toUpperCase(), p);
  }

  // Pre-normalize invoice numbers
  const invoiceNormNoMap = new Map<string, string>();
  for (const inv of invoices) {
    invoiceNormNoMap.set(inv.id, normalizeInvoiceNo(inv.soHoaDon));
  }

  const usedInvoiceIds = new Set<string>();
  const results: ReconciledRow[] = [];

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
    // Priority 2A: Exact counterparty STK rule
    if (stk) {
      for (const r of rules) {
        if (r.matchType === 'COUNTERPARTY_STK' && r.pattern.trim() === stk) {
          const p = partnerByCode.get(r.maDoiTuong.toUpperCase());
          if (p) return { partner: p, rule: r };
        }
      }
    }

    // Priority 2B: Keyword rule against cleanedDescription, counterpartyHint & counterpartyName
    const combinedUpper = normalizeTextUpper(
      `${extracted.cleanedDescription} ${extracted.counterpartyHint} ${row.counterpartyName}`
    );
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
      const matched =
        (hintUpper && (hintUpper === patUpper || ` ${hintUpper} `.includes(` ${patUpper} `))) ||
        (patUpper.length >= 3
          ? combinedUpper.includes(patUpper)
          : ` ${combinedUpper} `.includes(` ${patUpper} `));
      if (matched) {
        const p = partnerByCode.get(r.maDoiTuong.toUpperCase());
        if (p) return { partner: p, rule: r };
      }
    }
    return null;
  };

  /**
   * Tính năng 3: Nâng cấp khớp tên đối tượng ưu tiên dùng `counterpartyHint`
   * (1) tenLoiDoiTuong chứa trọn vẹn counterpartyHint (kể cả tên ngắn như "5T", "ATCHI", "VINH PHU")
   * (2) Độ tương đồng token Jaccard / Dice >= 70%
   * - Duy nhất 1 đối tượng & hint >= 4 ký tự -> HINT_NAME_AUTO (Xanh dương nhạt, không cần duyệt)
   * - Tên ngắn (< 4 ký tự như "5T") hoặc >= 2 đối tượng -> FUZZY_NAME (Vàng, Cần duyệt + danh sách ứng viên)
   */
  const findPartnerByHintOrFuzzy = (
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo
  ): PartnerHintMatchResult | null => {
    const hint = extracted.counterpartyHint.trim();
    if (hint) {
      const scored: { partner: Partner; score: number }[] = [];
      for (const item of partnerSearchPool) {
        if (!item.coreName && !item.partner.tenDoiTuong) continue;
        const score = calculateHintPartnerScore(hint, item.coreName || item.partner.tenDoiTuong);
        if (score >= 70) {
          scored.push({ partner: item.partner, score });
        }
      }

      if (scored.length > 0) {
        scored.sort((a, b) => b.score - a.score);
        const topScore = scored[0].score;
        // Nếu có đối tượng khớp trọn vẹn cụm tên (>= 96), xét nhóm ứng viên cùng mức khớp cao (>= 95)
        const strongTier =
          topScore >= 96 ? scored.filter((s) => s.score >= 95) : scored.filter((s) => s.score >= 70);
        const compactHintLen = hint.replace(/\s+/g, '').length;
        const isUniqueLongHint = strongTier.length === 1 && compactHintLen >= 4;

        return {
          partner: scored[0].partner,
          score: topScore,
          source: isUniqueLongHint ? 'HINT_NAME_AUTO' : 'FUZZY_NAME',
          needsReview: !isUniqueLongHint,
          candidates: scored.slice(0, 8).map((s) => s.partner),
        };
      }
    }

    // Fallback: khớp tên trên toàn bộ counterpartyName + diễn giải đã làm sạch
    const searchTarget = `${row.counterpartyName} ${extracted.cleanedDescription}`.trim();
    if (!searchTarget) return null;

    const fallbackScored: { partner: Partner; score: number }[] = [];
    for (const item of partnerSearchPool) {
      if (!item.coreName) continue;
      const score = calculateCompanyMatchScore(searchTarget, item.coreName);
      if (score >= 70) {
        fallbackScored.push({ partner: item.partner, score });
      }
    }

    if (fallbackScored.length === 0) return null;
    fallbackScored.sort((a, b) => b.score - a.score);

    return {
      partner: fallbackScored[0].partner,
      score: fallbackScored[0].score,
      source: 'FUZZY_NAME',
      needsReview: true,
      candidates: fallbackScored.slice(0, 8).map((s) => s.partner),
    };
  };

  // Helper áp dụng ánh xạ đối tác 3 lớp cho một dòng
  const resolvePartnerForRow = (
    row: ParsedStatementRow,
    extracted: ExtractedStatementInfo,
    baseAccounts: { tkNo: string; tkCo: string },
    matchedInvoices: InvoiceRecord[]
  ) => {
    let maDoiTuong = '';
    let tenDoiTuong = matchedInvoices[0]?.tenDoiTuong || row.counterpartyName || '';
    let mstDoiTuong = matchedInvoices[0]?.mst || '';
    let diaChiDoiTuong = '';
    let partnerSource: ReconciledRow['partnerSource'] = 'NONE';
    let partnerConfidence: number | undefined;
    let needsPartnerReview = false;
    let partnerCandidates: Partner[] | undefined;
    let tkNo = baseAccounts.tkNo;
    let tkCo = baseAccounts.tkCo;

    // Layer 1: Exact MST from matched invoice(s)
    const invMst = matchedInvoices[0]?.mst?.trim();
    const byMst = invMst ? partnerByMst.get(invMst) : undefined;
    if (byMst) {
      maDoiTuong = byMst.maDoiTuong;
      tenDoiTuong = byMst.tenDoiTuong;
      mstDoiTuong = byMst.mst;
      diaChiDoiTuong = byMst.diaChi;
      partnerSource = 'MST_INVOICE';
      return {
        maDoiTuong,
        tenDoiTuong,
        mstDoiTuong,
        diaChiDoiTuong,
        partnerSource,
        partnerConfidence,
        needsPartnerReview,
        partnerCandidates,
        tkNo,
        tkCo,
      };
    }

    // Layer 2: Company Mapping Rules (STK / Keyword)
    const byRule = findPartnerByRules(row, extracted);
    if (byRule) {
      maDoiTuong = byRule.partner.maDoiTuong;
      tenDoiTuong = byRule.partner.tenDoiTuong;
      mstDoiTuong = byRule.partner.mst || mstDoiTuong;
      diaChiDoiTuong = byRule.partner.diaChi;
      partnerSource = 'RULE_COMPANY';
      if (byRule.rule.tkNoGoiY) tkNo = byRule.rule.tkNoGoiY;
      if (byRule.rule.tkCoGoiY) tkCo = byRule.rule.tkCoGoiY;
      return {
        maDoiTuong,
        tenDoiTuong,
        mstDoiTuong,
        diaChiDoiTuong,
        partnerSource,
        partnerConfidence,
        needsPartnerReview,
        partnerCandidates,
        tkNo,
        tkCo,
      };
    }

    // Layer 3: Upgraded counterpartyHint + Token/Fuzzy match
    const byHint = findPartnerByHintOrFuzzy(row, extracted);
    if (byHint) {
      maDoiTuong = byHint.partner.maDoiTuong;
      tenDoiTuong = byHint.partner.tenDoiTuong;
      mstDoiTuong = byHint.partner.mst || mstDoiTuong;
      diaChiDoiTuong = byHint.partner.diaChi;
      partnerSource = byHint.source;
      partnerConfidence = byHint.score;
      needsPartnerReview = byHint.needsReview;
      partnerCandidates = byHint.candidates;
    }

    return {
      maDoiTuong,
      tenDoiTuong,
      mstDoiTuong,
      diaChiDoiTuong,
      partnerSource,
      partnerConfidence,
      needsPartnerReview,
      partnerCandidates,
      tkNo,
      tkCo,
    };
  };

  // PASS 1: Tiền xử lý 3 bước + Tầng 1 (Không hóa đơn) + Tầng 2 (Khớp HĐ đơn & danh sách HĐ)
  for (const row of statementRows) {
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;

    // Tính năng 1 & 2: Làm sạch diễn giải & trích xuất counterpartyHint + invoiceNumbers
    const extracted = extractStatementMetadata(row.description, companyShortName, companyFullName);
    const descUpper = normalizeTextUpper(extracted.cleanedWithoutTail || row.description);

    // Tầng 1: Phân loại nghiệp vụ không có hóa đơn (bao gồm Nộp thuế NSNN, Trả nợ vay, CK nội bộ...)
    const nonInv = detectNonInvoiceCategory(row, extracted, keywordConfigs);
    if (nonInv) {
      const accounts = suggestDefaultAccounts(
        regime,
        isCredit,
        nonInv.category,
        descUpper,
        nonInv.config
      );
      results.push({
        id: generateId(),
        ...row,
        matchTier: 'TIER1_NON_INVOICE',
        nonInvoiceCategory: nonInv.category,
        matchedInvoices: [],
        matchNote: `Tầng 1: ${nonInv.label}`,
        counterpartyHint: extracted.counterpartyHint || undefined,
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
      });
      continue;
    }

    const targetDirection =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    const baseAccounts = suggestDefaultAccounts(regime, isCredit);

    // Tầng 2A (Tính năng 2.4): Tách được danh sách nhiều số hóa đơn (VD: CAC HD 1907, 1942, 1943)
    if (
      targetDirection &&
      !extracted.isContractNotInvoice &&
      extracted.invoiceNumbers.length >= 2 &&
      amount > 0
    ) {
      const extractedSet = new Set(extracted.invoiceNumbers);
      const matchingNoInvoices = invoices.filter(
        (inv) =>
          !usedInvoiceIds.has(inv.id) &&
          inv.loai === targetDirection &&
          extractedSet.has(invoiceNormNoMap.get(inv.id) || '')
      );

      // Gom theo MST (hoặc tên đối tượng chuẩn hóa nếu thiếu MST)
      const groupsByMst = new Map<string, InvoiceRecord[]>();
      for (const inv of matchingNoInvoices) {
        const key = inv.mst.trim() || `NAME:${normalizeCompanyName(inv.tenDoiTuong)}`;
        const arr = groupsByMst.get(key) || [];
        arr.push(inv);
        groupsByMst.set(key, arr);
      }

      let bestMultiMatch: InvoiceRecord[] | null = null;
      let bestMultiScore = -1;

      for (const group of groupsByMst.values()) {
        const picked = pickExactInvoicesForExtractedList(group, extracted.invoiceNumbers, amount);
        if (!picked || picked.length === 0) continue;
        const hintScore = extracted.counterpartyHint
          ? calculateHintPartnerScore(extracted.counterpartyHint, picked[0].tenDoiTuong)
          : calculateCompanyMatchScore(
              `${row.counterpartyName} ${extracted.cleanedDescription}`,
              picked[0].tenDoiTuong
            );
        const totalScore = hintScore + picked.length * 10;
        if (totalScore > bestMultiScore) {
          bestMultiScore = totalScore;
          bestMultiMatch = picked;
        }
      }

      if (bestMultiMatch && bestMultiMatch.length > 0) {
        for (const inv of bestMultiMatch) usedInvoiceIds.add(inv.id);
        const partnerRes = resolvePartnerForRow(row, extracted, baseAccounts, bestMultiMatch);
        const taxRiskWarning = checkTaxRiskForRow(
          row.debit,
          row.counterpartyName,
          row.description,
          bestMultiMatch
        );

        results.push({
          id: generateId(),
          ...row,
          matchTier: 'TIER3_BATCH_CONFIRMED',
          matchedInvoices: bestMultiMatch,
          matchNote: `Tầng 2: Khớp danh sách ${bestMultiMatch.length} HĐ (${bestMultiMatch
            .map((i) => i.soHoaDon)
            .join(', ')})`,
          counterpartyHint: extracted.counterpartyHint || undefined,
          extractedInvoiceNumbers: extracted.invoiceNumbers,
          isContractNotInvoice: false,
          isInstallmentHint: extracted.isInstallmentHint || undefined,
          installmentLabel: extracted.installmentLabel,
          ...partnerRes,
          khoanMucCp: '',
          taxRiskWarning,
        });
        continue;
      }
    }

    // Tầng 2B: Khớp 1-1 chính xác (ưu tiên trùng SoHD_ChuanHoa + counterpartyHint khi trùng số HĐ nhỏ)
    let matchedInv: InvoiceRecord | null = null;

    if (targetDirection && !extracted.isContractNotInvoice && amount > 0) {
      const exactAmountCandidates = invoices.filter(
        (inv) =>
          !usedInvoiceIds.has(inv.id) &&
          inv.loai === targetDirection &&
          Math.abs(inv.tongTien - amount) < 1
      );

      // Nếu tách được đúng 1 số hóa đơn: ưu tiên lọc các hóa đơn trùng SoHD_ChuanHoa trước
      let candidatePool = exactAmountCandidates;
      if (extracted.invoiceNumbers.length === 1) {
        const targetNormNo = extracted.invoiceNumbers[0];
        const byInvNo = exactAmountCandidates.filter(
          (inv) => invoiceNormNoMap.get(inv.id) === targetNormNo
        );
        if (byInvNo.length > 0) {
          candidatePool = byInvNo;
        }
      }

      if (candidatePool.length === 1) {
        matchedInv = candidatePool[0];
      } else if (candidatePool.length > 1) {
        let bestScore = -9999;
        for (const inv of candidatePool) {
          let score = 0;

          // (a) Khớp số hóa đơn đã chuẩn hóa (bỏ số 0 ở đầu)
          if (
            descriptionContainsInvoiceNo(descUpper, extracted.invoiceNumbers, inv.soHoaDon)
          ) {
            score += 120;
          }

          // (b) Ưu tiên mạnh khớp counterpartyHint (đặc biệt khi nhiều NCC cùng có HĐ 01, 4, 10, 44, 50)
          if (extracted.counterpartyHint) {
            const hintScore = calculateHintPartnerScore(
              extracted.counterpartyHint,
              inv.tenDoiTuong
            );
            score += (hintScore / 100) * 140;
          }

          // (c) Khớp tên lõi từ counterpartyName + diễn giải sạch
          const nameScore = calculateCompanyMatchScore(
            `${row.counterpartyName} ${extracted.cleanedDescription}`,
            inv.tenDoiTuong
          );
          score += (nameScore / 100) * 60;

          // (d) Ngày hóa đơn gần nhất <= ngày sao kê
          if (inv.ngayTimestamp > 0 && row.dateTimestamp > 0) {
            const diffDays = (row.dateTimestamp - inv.ngayTimestamp) / 86400000;
            if (diffDays >= 0) {
              score += Math.max(0, 30 - diffDays * 0.5);
            } else {
              score -= 20;
            }
          }

          if (score > bestScore) {
            bestScore = score;
            matchedInv = inv;
          }
        }
      }
    }

    if (matchedInv) {
      usedInvoiceIds.add(matchedInv.id);
      const partnerRes = resolvePartnerForRow(row, extracted, baseAccounts, [matchedInv]);
      const taxRiskWarning = checkTaxRiskForRow(
        row.debit,
        row.counterpartyName,
        row.description,
        [matchedInv]
      );

      results.push({
        id: generateId(),
        ...row,
        matchTier: 'TIER2_EXACT_1_1',
        matchedInvoices: [matchedInv],
        matchNote: `Tầng 2: Khớp 1-1 HĐ ${matchedInv.soHoaDon} (${matchedInv.ngayHoaDon})`,
        counterpartyHint: extracted.counterpartyHint || undefined,
        extractedInvoiceNumbers:
          extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
        isContractNotInvoice: extracted.isContractNotInvoice || undefined,
        isInstallmentHint: extracted.isInstallmentHint || undefined,
        installmentLabel: extracted.installmentLabel,
        ...partnerRes,
        khoanMucCp: '',
        taxRiskWarning,
      });
      continue;
    }

    // Chưa khớp Tầng 1/2 -> ánh xạ đối tác qua Layer 2 (Quy tắc) -> Layer 3 (counterpartyHint / Fuzzy)
    const partnerRes = resolvePartnerForRow(row, extracted, baseAccounts, []);
    const baseUnmatchedNote =
      isDebit || isCredit
        ? extracted.installmentLabel
          ? `Chưa khớp hóa đơn · ${extracted.installmentLabel}`
          : 'Chưa khớp hóa đơn'
        : '';

    results.push({
      id: generateId(),
      ...row,
      matchTier: 'UNMATCHED',
      matchedInvoices: [],
      matchNote: baseUnmatchedNote,
      counterpartyHint: extracted.counterpartyHint || undefined,
      extractedInvoiceNumbers:
        extracted.invoiceNumbers.length > 0 ? extracted.invoiceNumbers : undefined,
      isContractNotInvoice: extracted.isContractNotInvoice || undefined,
      isInstallmentHint: extracted.isInstallmentHint || undefined,
      installmentLabel: extracted.installmentLabel,
      ...partnerRes,
      khoanMucCp: '',
    });
  }

  // PASS 2: Tầng 3A — Gợi ý thanh toán gộp (1 dòng sao kê ↔ Nhiều hóa đơn - Subset Sum)
  for (const row of results) {
    if (row.matchTier !== 'UNMATCHED' || row.isContractNotInvoice) continue;
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;
    if (amount <= 0) continue;

    const targetDirection =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    if (!targetDirection) continue;

    let candidateMst = row.mstDoiTuong.trim();
    if (!candidateMst) {
      const unusedDir = invoices.filter(
        (inv) => !usedInvoiceIds.has(inv.id) && inv.loai === targetDirection && inv.mst
      );
      const uniqueMsts = new Map<string, string>();
      for (const inv of unusedDir) {
        if (!uniqueMsts.has(inv.mst)) uniqueMsts.set(inv.mst, inv.tenDoiTuong);
      }
      let bestMstScore = 0;
      for (const [mst, name] of uniqueMsts.entries()) {
        const s = row.counterpartyHint
          ? calculateHintPartnerScore(row.counterpartyHint, name)
          : calculateCompanyMatchScore(`${row.counterpartyName} ${row.description}`, name);
        if (s >= 70 && s > bestMstScore) {
          bestMstScore = s;
          candidateMst = mst;
        }
      }
    }

    if (!candidateMst) continue;

    const eligibleInvoices = invoices.filter(
      (inv) =>
        !usedInvoiceIds.has(inv.id) &&
        inv.loai === targetDirection &&
        inv.mst.trim() === candidateMst &&
        (inv.ngayTimestamp === 0 ||
          row.dateTimestamp === 0 ||
          inv.ngayTimestamp <= row.dateTimestamp)
    );

    const subset = findSubsetSumSafe(eligibleInvoices, amount);
    if (subset && subset.length >= 2) {
      row.matchTier = 'TIER3_BATCH_SUGGESTED';
      row.suggestedBatchInvoices = subset;
      row.matchNote = `Tầng 3: Gợi ý thanh toán gộp ${subset.length} HĐ (${subset
        .map((i) => i.soHoaDon)
        .join(', ')})`;

      if (!row.maDoiTuong) {
        const p = partnerByMst.get(candidateMst);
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

  // PASS 3: Tầng 3B (Tính năng 4) — Khớp thanh toán nhiều đợt (Nhiều dòng sao kê ↔ 1 hóa đơn)
  // VD: COC MUA XE NANG CTY 5T (50tr) + TT PHAN CON LAI MUA XE NANG CTY 5T (309.64tr) = 1 HĐ (359.64tr)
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
    if (row.matchTier !== 'UNMATCHED' || row.isContractNotInvoice) continue;
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;
    if (amount <= 0) continue;

    const direction: 'BAN_RA' | 'MUA_VAO' | null =
      isCredit && !isDebit ? 'BAN_RA' : isDebit && !isCredit ? 'MUA_VAO' : null;
    if (!direction) continue;
    const mstKey = row.mstDoiTuong.trim();
    const codeKey = row.maDoiTuong.trim().toUpperCase();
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

    // Lọc các hóa đơn chưa khớp thuộc cùng đối tượng & cùng chiều tiền
    const partnerInvoices = invoices
      .filter((inv) => {
        if (usedInvoiceIds.has(inv.id) || inv.loai !== group.direction || inv.tongTien <= 0) {
          return false;
        }
        if (group.mst && inv.mst.trim() === group.mst) return true;
        if (group.maDoiTuong && inv.mst.trim()) {
          const p = partnerByMst.get(inv.mst.trim());
          if (p && p.maDoiTuong.toUpperCase() === group.maDoiTuong) return true;
        }
        if (group.hint) {
          return calculateHintPartnerScore(group.hint, inv.tenDoiTuong) >= 75;
        }
        return false;
      })
      .sort((a, b) => b.tongTien - a.tongTien);

    if (partnerInvoices.length === 0) continue;

    const remainingRows = [...group.rows];
    for (const inv of partnerInvoices) {
      if (remainingRows.length < 2) break;
      const matchedCombo = findManyToOneRowCombination(remainingRows, inv.tongTien);
      if (!matchedCombo || matchedCombo.length < 2) continue;

      usedInvoiceIds.add(inv.id);
      const matchedIds = new Set(matchedCombo.map((r) => r.id));
      const invPartner = inv.mst ? partnerByMst.get(inv.mst.trim()) : undefined;

      for (const r of matchedCombo) {
        r.matchTier = 'TIER3_BATCH_CONFIRMED';
        r.matchedInvoices = [inv];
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
        }

        r.taxRiskWarning = checkTaxRiskForRow(r.debit, r.counterpartyName, r.description, [inv]);
      }

      // Loại bỏ các dòng đã ghép đợt khỏi nhóm
      for (let idx = remainingRows.length - 1; idx >= 0; idx--) {
        if (matchedIds.has(remainingRows[idx].id)) {
          remainingRows.splice(idx, 1);
        }
      }
    }
  }

  return results;
}

export function confirmBatchMatchOnRow(
  rows: ReconciledRow[],
  rowId: string,
  partners: Partner[]
): ReconciledRow[] {
  const partnerByMst = new Map<string, Partner>();
  for (const p of partners) {
    if (p.mst) partnerByMst.set(p.mst.trim(), p);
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

    if (mst && (!maDoiTuong || partnerSource === 'FUZZY_NAME' || partnerSource === 'HINT_NAME_AUTO')) {
      const p = partnerByMst.get(mst.trim());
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

    return {
      ...row,
      matchTier: 'TIER3_BATCH_CONFIRMED',
      matchedInvoices: confirmed,
      suggestedBatchInvoices: undefined,
      matchNote: `Tầng 3: Đã xác nhận khớp gộp ${confirmed.length} HĐ (${confirmed
        .map((i) => i.soHoaDon)
        .join(', ')})`,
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
