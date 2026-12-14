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
  normalizeCompanyName,
  normalizeTextUpper,
} from './normalizeVN';
import { generateId } from '../services/storage/db';

export const DEFAULT_KEYWORD_CONFIGS: KeywordCategoryConfig[] = [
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
  },
  {
    category: 'LAI',
    label: 'Lãi tiền gửi',
    keywords: ['LAI', 'LAI TIEN GUI', 'TRA LAI', 'LAI NHAP GOC', 'INTEREST'],
  },
  {
    category: 'THUE',
    label: 'Nộp thuế NSNN',
    keywords: ['THUE', 'NOP THUE', 'NSNN', 'KHO BAC', 'GTGT', 'TNDN', 'TNCN', 'MON BAI'],
  },
  {
    category: 'BHXH',
    label: 'Bảo hiểm xã hội',
    keywords: ['BHXH', 'BAO HIEM XA HOI', 'BHYT', 'BHTN'],
  },
  {
    category: 'LUONG',
    label: 'Chi lương nhân viên',
    keywords: ['LUONG', 'CHI LUONG', 'TRA LUONG', 'THANH TOAN LUONG', 'SALARY'],
  },
  {
    category: 'NOP_TIEN',
    label: 'Nộp tiền mặt vào TK',
    keywords: ['NOP TIEN', 'NOP TIEN MAT', 'NOP TM'],
  },
  {
    category: 'CHUYEN_NOI_BO',
    label: 'Chuyển khoản nội bộ',
    keywords: ['CHUYEN NOI BO', 'CHUYEN KHOAN NOI BO', 'DIEU CHUYEN NOI BO'],
  },
  {
    category: 'RUT_TIEN',
    label: 'Rút tiền mặt',
    keywords: ['RUT TIEN', 'RUT TIEN MAT', 'RUT TM', 'SEC RUT TIEN'],
  },
];

export function suggestDefaultAccounts(
  regime: AccountingRegime,
  isCredit: boolean,
  category?: NonInvoiceCategory,
  descriptionUpper?: string
): { tkNo: string; tkCo: string } {
  if (category === 'PHI') {
    // TT99 & TT200: 6427 (Chi phí dịch vụ mua ngoài); TT133: 6422 (Chi phí quản lý DN)
    return { tkNo: regime === 'TT133' ? '6422' : '6427', tkCo: '1121' };
  }
  if (category === 'LAI') {
    return { tkNo: '1121', tkCo: '515' };
  }
  if (category === 'THUE') {
    const d = descriptionUpper || '';
    let tkNo = '33311';
    if (d.includes('TNDN')) tkNo = '3334';
    else if (d.includes('TNCN')) tkNo = '3335';
    else if (d.includes('MON BAI')) tkNo = regime === 'TT99' ? '3339' : '3338';
    else if (d.includes('LE PHI') || d.includes('PHI NHA NUOC')) tkNo = '3339';
    return { tkNo, tkCo: '1121' };
  }
  if (category === 'BHXH') {
    const d = descriptionUpper || '';
    let tkNo = '3383';
    if (d.includes('BHYT') && !d.includes('BHXH')) tkNo = '3384';
    else if (d.includes('BHTN') && !d.includes('BHXH')) tkNo = '3386';
    else if (d.includes('CONG DOAN') || d.includes('KPCD')) tkNo = '3382';
    return { tkNo, tkCo: '1121' };
  }
  if (category === 'LUONG') {
    // TT99 & TT133 dùng TK cấp 1 linh hoạt 334; TT200 dùng chi tiết 3341
    return { tkNo: regime === 'TT200' ? '3341' : '334', tkCo: '1121' };
  }
  if (category === 'NOP_TIEN') {
    return { tkNo: '1121', tkCo: '1111' };
  }
  if (category === 'RUT_TIEN') {
    return { tkNo: '1111', tkCo: '1121' };
  }
  if (category === 'CHUYEN_NOI_BO') {
    return { tkNo: '1121', tkCo: '1121' };
  }

  return isCredit ? { tkNo: '1121', tkCo: '131' } : { tkNo: '331', tkCo: '1121' };
}

function hasWholeWordOrPhrase(haystack: string, keyword: string): boolean {
  const kw = normalizeTextUpper(keyword);
  if (!kw) return false;
  return ` ${haystack} `.includes(` ${kw} `);
}

function detectNonInvoiceCategory(
  row: ParsedStatementRow,
  keywordConfigs: KeywordCategoryConfig[]
): { category: NonInvoiceCategory; label: string } | null {
  const descUpper = normalizeTextUpper(row.description);
  const isCredit = row.credit > 0;
  const isDebit = row.debit > 0;

  // Avoid misclassifying explicit invoice payments (e.g., "TT HD 00045 CTY PHI LONG")
  const mentionsInvoice = /\b(HD|HĐ|HOA DON|INVOICE)\s*[0-9]{2,}/.test(descUpper);

  for (const cfg of keywordConfigs) {
    // Direction sanity guard for obvious bank categories
    if (cfg.category === 'LAI' && !isCredit) continue;
    if (cfg.category === 'NOP_TIEN' && !isCredit) continue;
    if ((cfg.category === 'PHI' || cfg.category === 'THUE' || cfg.category === 'BHXH' || cfg.category === 'LUONG' || cfg.category === 'RUT_TIEN') && !isDebit) {
      continue;
    }

    for (const kw of cfg.keywords) {
      if (!hasWholeWordOrPhrase(descUpper, kw)) continue;
      // Extra guard: bare "PHI" or "LAI" when an invoice number is clearly referenced
      if (mentionsInvoice && (kw === 'PHI' || kw === 'LAI')) continue;
      // Extra guard: bare "PHI" for large transfers > 5,000,000 VND without bank-fee context
      if (
        cfg.category === 'PHI' &&
        normalizeTextUpper(kw) === 'PHI' &&
        row.debit > 5_000_000 &&
        !descUpper.includes('NGAN HANG') &&
        !descUpper.includes('CHUYEN') &&
        !descUpper.includes('GIAO DICH') &&
        !descUpper.includes('QUAN LY') &&
        !descUpper.includes('DICH VU')
      ) {
        continue;
      }
      return { category: cfg.category, label: cfg.label };
    }
  }
  return null;
}

function descriptionContainsInvoiceNo(descUpper: string, invoiceNo: string): boolean {
  const cleanInv = invoiceNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!cleanInv) return false;
  const strippedZeros = cleanInv.replace(/^0+/, '');
  if (cleanInv.length >= 3 && descUpper.includes(cleanInv)) return true;
  if (strippedZeros.length >= 2) {
    const re = new RegExp(`(^|[^0-9])0*${strippedZeros}([^0-9]|$)`);
    if (re.test(descUpper)) return true;
  }
  return false;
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

  // Suffix sums for branch-and-bound pruning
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

    // Include pool[index]
    const inv = pool[index];
    if (inv.tongTien <= remaining + 1) {
      chosen.push(inv);
      dfs(index + 1, remaining - inv.tongTien);
      chosen.pop();
    }

    if (solution || visited >= maxVisitedNodes) return;

    // Exclude pool[index]
    dfs(index + 1, remaining);
  }

  dfs(0, targetAmount);
  return solution;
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
    // No counterpartyName column: check if description mentions another company name clearly conflicting
    const descUpper = normalizeTextUpper(description);
    const hasPersonalHint =
      /\b(CA NHAN|NGUYEN|TRAN|LE|PHAM|HOANG|PHAN|VU|VO|DANG|BUI|DO|HO|NGO|DUONG|LY)\b/.test(
        descUpper
      ) && !descUpper.includes('CONG TY') && !descUpper.includes('CTY');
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
}

export function runReconciliationEngine(params: RunReconciliationParams): ReconciledRow[] {
  const {
    statementRows,
    invoices,
    partners,
    rules,
    regime,
    keywordConfigs = DEFAULT_KEYWORD_CONFIGS,
  } = params;

  const partnerByMst = new Map<string, Partner>();
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    if (p.mst) partnerByMst.set(p.mst.trim(), p);
    partnerByCode.set(p.maDoiTuong.toUpperCase(), p);
  }

  const usedInvoiceIds = new Set<string>();
  const results: ReconciledRow[] = [];

  // Pre-build normalized partner list for fuzzy matching
  const partnerSearchPool = partners.map((p) => ({
    partner: p,
    coreName: normalizeCompanyName(p.tenDoiTuong),
  }));

  const findPartnerByRules = (
    row: ParsedStatementRow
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
    // Priority 2B: Keyword rule against description + counterpartyName
    const combinedUpper = normalizeTextUpper(`${row.description} ${row.counterpartyName}`);
    // Sort longer patterns first for specificity
    const kwRules = rules
      .filter((r) => r.matchType === 'KEYWORD')
      .sort((a, b) => b.pattern.length - a.pattern.length);

    for (const r of kwRules) {
      const patUpper = normalizeTextUpper(r.pattern);
      if (patUpper && combinedUpper.includes(patUpper)) {
        const p = partnerByCode.get(r.maDoiTuong.toUpperCase());
        if (p) return { partner: p, rule: r };
      }
    }
    return null;
  };

  const findPartnerByFuzzy = (
    row: ParsedStatementRow
  ): { partner: Partner; score: number } | null => {
    const searchTarget = `${row.counterpartyName} ${row.description}`.trim();
    if (!searchTarget) return null;

    let best: { partner: Partner; score: number } | null = null;
    for (const item of partnerSearchPool) {
      if (!item.coreName) continue;
      const score = calculateCompanyMatchScore(searchTarget, item.coreName);
      if (score >= 75 && (!best || score > best.score)) {
        best = { partner: item.partner, score };
      }
    }
    return best;
  };

  // PASS 1: Tier 1 (Non-invoice) & Tier 2 (Exact 1-1 invoice match)
  for (const row of statementRows) {
    const isCredit = row.credit > 0;
    const isDebit = row.debit > 0;
    const amount = isCredit ? row.credit : row.debit;
    const descUpper = normalizeTextUpper(row.description);

    // Tier 1 check
    const nonInv = detectNonInvoiceCategory(row, keywordConfigs);
    if (nonInv) {
      const accounts = suggestDefaultAccounts(regime, isCredit, nonInv.category, descUpper);
      results.push({
        id: generateId(),
        ...row,
        matchTier: 'TIER1_NON_INVOICE',
        nonInvoiceCategory: nonInv.category,
        matchedInvoices: [],
        matchNote: `Tầng 1: ${nonInv.label}`,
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

    // Tier 2 check: Exact 1-1 invoice match
    const targetDirection = isCredit ? 'BAN_RA' : 'MUA_VAO';
    const exactCandidates = invoices.filter(
      (inv) =>
        !usedInvoiceIds.has(inv.id) &&
        inv.loai === targetDirection &&
        Math.abs(inv.tongTien - amount) < 1
    );

    let matchedInv: InvoiceRecord | null = null;
    if (exactCandidates.length === 1) {
      matchedInv = exactCandidates[0];
    } else if (exactCandidates.length > 1) {
      let bestScore = -9999;
      for (const inv of exactCandidates) {
        let score = 0;
        // (a) Description contains invoice number
        if (descriptionContainsInvoiceNo(descUpper, inv.soHoaDon)) {
          score += 100;
        }
        // (b) Description / counterparty name matches normalized core name
        const nameScore = calculateCompanyMatchScore(
          `${row.counterpartyName} ${row.description}`,
          inv.tenDoiTuong
        );
        score += (nameScore / 100) * 60;

        // (c) Closest invoice date <= statement date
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

    const baseAccounts = suggestDefaultAccounts(regime, isCredit);

    if (matchedInv) {
      usedInvoiceIds.add(matchedInv.id);

      // Partner mapping Layer 1: MST from reconciled invoice
      let maDoiTuong = '';
      let tenDoiTuong = matchedInv.tenDoiTuong;
      let mstDoiTuong = matchedInv.mst;
      let diaChiDoiTuong = '';
      let partnerSource: ReconciledRow['partnerSource'] = 'NONE';
      let partnerConfidence: number | undefined;
      let needsPartnerReview = false;
      let tkNo = baseAccounts.tkNo;
      let tkCo = baseAccounts.tkCo;

      const byMst = matchedInv.mst ? partnerByMst.get(matchedInv.mst.trim()) : undefined;
      if (byMst) {
        maDoiTuong = byMst.maDoiTuong;
        tenDoiTuong = byMst.tenDoiTuong;
        mstDoiTuong = byMst.mst;
        diaChiDoiTuong = byMst.diaChi;
        partnerSource = 'MST_INVOICE';
      } else {
        // Fallback to Layer 2 (Rule) then Layer 3 (Fuzzy) even if invoice MST isn't in DM_DoiTuong yet
        const byRule = findPartnerByRules(row);
        if (byRule) {
          maDoiTuong = byRule.partner.maDoiTuong;
          tenDoiTuong = byRule.partner.tenDoiTuong;
          mstDoiTuong = byRule.partner.mst || matchedInv.mst;
          diaChiDoiTuong = byRule.partner.diaChi;
          partnerSource = 'RULE_COMPANY';
          if (byRule.rule.tkNoGoiY) tkNo = byRule.rule.tkNoGoiY;
          if (byRule.rule.tkCoGoiY) tkCo = byRule.rule.tkCoGoiY;
        } else {
          const byFuzzy = findPartnerByFuzzy(row);
          if (byFuzzy) {
            maDoiTuong = byFuzzy.partner.maDoiTuong;
            tenDoiTuong = byFuzzy.partner.tenDoiTuong;
            mstDoiTuong = byFuzzy.partner.mst || matchedInv.mst;
            diaChiDoiTuong = byFuzzy.partner.diaChi;
            partnerSource = 'FUZZY_NAME';
            partnerConfidence = byFuzzy.score;
            needsPartnerReview = true;
          }
        }
      }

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
        maDoiTuong,
        tenDoiTuong,
        mstDoiTuong,
        diaChiDoiTuong,
        partnerSource,
        partnerConfidence,
        needsPartnerReview,
        tkNo,
        tkCo,
        khoanMucCp: '',
        taxRiskWarning,
      });
      continue;
    }

    // Not matched in Tier 1 or Tier 2 -> identify Partner first (Layer 2 -> Layer 3)
    let maDoiTuong = '';
    let tenDoiTuong = row.counterpartyName || '';
    let mstDoiTuong = '';
    let diaChiDoiTuong = '';
    let partnerSource: ReconciledRow['partnerSource'] = 'NONE';
    let partnerConfidence: number | undefined;
    let needsPartnerReview = false;
    let tkNo = baseAccounts.tkNo;
    let tkCo = baseAccounts.tkCo;

    const byRule = findPartnerByRules(row);
    if (byRule) {
      maDoiTuong = byRule.partner.maDoiTuong;
      tenDoiTuong = byRule.partner.tenDoiTuong;
      mstDoiTuong = byRule.partner.mst;
      diaChiDoiTuong = byRule.partner.diaChi;
      partnerSource = 'RULE_COMPANY';
      if (byRule.rule.tkNoGoiY) tkNo = byRule.rule.tkNoGoiY;
      if (byRule.rule.tkCoGoiY) tkCo = byRule.rule.tkCoGoiY;
    } else {
      const byFuzzy = findPartnerByFuzzy(row);
      if (byFuzzy) {
        maDoiTuong = byFuzzy.partner.maDoiTuong;
        tenDoiTuong = byFuzzy.partner.tenDoiTuong;
        mstDoiTuong = byFuzzy.partner.mst;
        diaChiDoiTuong = byFuzzy.partner.diaChi;
        partnerSource = 'FUZZY_NAME';
        partnerConfidence = byFuzzy.score;
        needsPartnerReview = true;
      }
    }

    results.push({
      id: generateId(),
      ...row,
      matchTier: 'UNMATCHED',
      matchedInvoices: [],
      matchNote: isDebit || isCredit ? 'Chưa khớp hóa đơn' : '',
      maDoiTuong,
      tenDoiTuong,
      mstDoiTuong,
      diaChiDoiTuong,
      partnerSource,
      partnerConfidence,
      needsPartnerReview,
      tkNo,
      tkCo,
      khoanMucCp: '',
    });
  }

  // PASS 2: Tier 3 — Batch payment suggestion (1-to-Many Subset Sum) on unmatched rows
  for (const row of results) {
    if (row.matchTier !== 'UNMATCHED') continue;
    const isCredit = row.credit > 0;
    const amount = isCredit ? row.credit : row.debit;
    if (amount <= 0) continue;

    const targetDirection = isCredit ? 'BAN_RA' : 'MUA_VAO';

    // Determine candidate MST: either from mapped partner, or inferred from unmatched invoices by name similarity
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
        const s = calculateCompanyMatchScore(`${row.counterpartyName} ${row.description}`, name);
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

      // Also populate MST / partner if not yet set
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
    const confirmed = row.suggestedBatchInvoices;
    const mst = confirmed[0].mst;
    let maDoiTuong = row.maDoiTuong;
    let tenDoiTuong = row.tenDoiTuong;
    let mstDoiTuong = row.mstDoiTuong || mst;
    let diaChiDoiTuong = row.diaChiDoiTuong;
    let partnerSource = row.partnerSource;
    let needsPartnerReview = row.needsPartnerReview;

    if (mst && (!maDoiTuong || partnerSource === 'FUZZY_NAME')) {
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
    expectedClosingBalance !== null ? Math.round(computedClosingBalance - expectedClosingBalance) : 0;
  const hasBalanceError = expectedClosingBalance !== null && Math.abs(balanceVariance) >= 1;

  const totalBlockingErrors =
    (hasBalanceError ? 1 : 0) + missingPartnerRows.length;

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
 * Trích xuất hàng loạt quy tắc ánh xạ từ các dòng đã khớp chuẩn Ưu tiên 1 (MST_INVOICE)
 */
export function extractBulkRuleCandidates(rows: ReconciledRow[]): LearnedRuleCandidate[] {
  const candidates: LearnedRuleCandidate[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (row.partnerSource !== 'MST_INVOICE' || !row.maDoiTuong.trim()) continue;

    // 1. If bank statement has counterpartyAccount, learn exact STK rule
    const stk = row.counterpartyAccount.trim();
    if (stk && stk.length >= 6) {
      const key = `STK:${stk}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({
          pattern: stk,
          matchType: 'COUNTERPARTY_STK',
          maDoiTuong: row.maDoiTuong.trim(),
          tkNoGoiY: row.tkNo,
          tkCoGoiY: row.tkCo,
        });
      }
    }

    // 2. Also learn distinctive normalized core name keyword
    const core = normalizeCompanyName(row.tenDoiTuong || row.counterpartyName);
    if (core && core.length >= 4) {
      const key = `KW:${core}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({
          pattern: core,
          matchType: 'KEYWORD',
          maDoiTuong: row.maDoiTuong.trim(),
          tkNoGoiY: row.tkNo,
          tkCoGoiY: row.tkCo,
        });
      }
    }
  }

  return candidates;
}
