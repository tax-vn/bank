export function removeDiacritics(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

const NOISE_PHRASES = [
  'DOANH NGHIEP TU NHAN',
  'HO KINH DOANH CA THE',
  'HO KINH DOANH',
  'MOT THANH VIEN',
  'XUAT NHAP KHAU',
  'CORPORATION',
  'THUONG MAI',
  'CHI NHANH',
  'SAN XUAT',
  'CO PHAN',
  'DICH VU',
  'CONG TY',
  'COMPANY',
  'LIMITED',
  'CO LTD',
  'DNTN',
  'TNHH',
  'CORP',
  'CTY',
  'MTV',
  'XNK',
  'HKD',
  'JSC',
  'LTD',
  'LLC',
  'PTE',
  'INC',
  'CP',
  'TM',
  'DV',
  'SX',
];

const GEO_SUFFIX_RE =
  /\s+(?:TAI\s+(?:TP\s*HCM|TPHCM|HO\s+CHI\s+MINH|HA\s+NOI|DA\s+NANG|BINH\s+DUONG|DONG\s+NAI|HAI\s+PHONG|CAN\s+THO)|TP\s*HCM|TPHCM|VIET\s+NAM|VIETNAM|VN)$/i;

/**
 * Gom các cụm chữ cái viết rời cách nhau bởi dấu cách đơn (VD: "U S A" -> "USA", "T P P" -> "TPP", "T N H H" -> "TNHH").
 */
export function collapseSpacedInitials(upperText: string): string {
  if (!upperText) return '';
  return upperText.replace(
    /(^|\s)([A-Z](?:\s+[A-Z]){1,})(?=\s|$)/g,
    (_m, lead: string, seq: string) => `${lead}${seq.replace(/\s+/g, '')}`
  );
}

/**
 * Chuẩn hóa tên doanh nghiệp Việt Nam & Quốc tế về "tên lõi":
 * - Chữ hoa không dấu, gom chữ cái tách rời
 * - Xóa ký tự đặc biệt
 * - Loại bỏ các từ nhiễu pháp lý / ngành nghề chung (VN & tiếng Anh, HKD, Chi nhánh)
 */
export function normalizeCompanyName(raw: unknown): string {
  const baseUpper = removeDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!baseUpper) return '';

  const collapsed = collapseSpacedInitials(baseUpper);
  let cleaned = ` ${collapsed} `;
  for (const phrase of NOISE_PHRASES) {
    const re = new RegExp(`\\s${phrase}\\s`, 'g');
    const candidate = cleaned.replace(re, ' ');
    if (candidate.trim().length >= 2) {
      cleaned = candidate;
    }
  }

  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Bỏ hậu tố địa lý/quốc gia ở cuối tên lõi (VD: "YUSEN LOGISTICS VIET NAM TAI TPHCM" -> "YUSEN LOGISTICS")
 * Chỉ rút gọn nếu phần còn lại >= 4 ký tự.
 */
export function stripCompanyGeoSuffix(coreName: string): string {
  let result = coreName.trim();
  for (let i = 0; i < 3; i++) {
    const next = result.replace(GEO_SUFFIX_RE, '').trim();
    if (!next || next === result || next.replace(/\s+/g, '').length < 4) break;
    result = next;
  }
  return result;
}

/**
 * Tạo chuỗi chữ cái đầu (Acronym) từ tên lõi (VD: "AN BINH GROUP" -> "ABG").
 */
export function buildCompanyAcronym(coreName: string): string {
  const tokens = coreName
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && /[A-Z]/.test(t));
  if (tokens.length < 3) return '';
  return tokens.map((t) => t[0]).join('');
}

export function normalizeTextUpper(raw: unknown): string {
  return removeDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ép MST / STK / Mã đối tượng về chuỗi sạch, giữ nguyên số 0 ở đầu.
 */
export function cleanCodeString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return Math.trunc(raw).toString();
  }
  return String(raw)
    .replace(/^'+/, '')
    .replace(/[\r\n\t]+/g, '')
    .trim();
}

export interface ParsedDateResult {
  display: string; // dd/mm/yyyy
  timestamp: number;
  valid: boolean;
}

/**
 * Chuẩn hóa ngày tháng từ Excel serial, Date, dd/mm/yyyy, dd-mm-yyyy, yyyy-mm-dd
 */
export function parseFlexibleDate(raw: unknown): ParsedDateResult {
  if (raw === null || raw === undefined || raw === '') {
    return { display: '', timestamp: 0, valid: false };
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const d = raw.getDate();
    const m = raw.getMonth() + 1;
    const y = raw.getFullYear();
    return {
      display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
      timestamp: new Date(y, m - 1, d).getTime(),
      valid: true,
    };
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Excel serial date (epoch 1899-12-30)
    const utcDays = Math.floor(raw - 25569);
    const utcValue = utcDays * 86400 * 1000;
    const dt = new Date(utcValue);
    const d = dt.getUTCDate();
    const m = dt.getUTCMonth() + 1;
    const y = dt.getUTCFullYear();
    return {
      display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
      timestamp: new Date(y, m - 1, d).getTime(),
      valid: true,
    };
  }

  const str = String(raw).trim();
  // Match dd/mm/yyyy or dd-mm-yyyy or dd.mm.yyyy (with optional time)
  const dmyMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    let y = parseInt(dmyMatch[3], 10);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return {
        display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
        timestamp: new Date(y, m - 1, d).getTime(),
        valid: true,
      };
    }
  }

  // Match yyyy-mm-dd or yyyy/mm/dd
  const ymdMatch = str.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return {
        display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
        timestamp: new Date(y, m - 1, d).getTime(),
        valid: true,
      };
    }
  }

  return { display: str, timestamp: 0, valid: false };
}

export function formatCurrencyVN(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

function getBigrams(str: string): Set<string> {
  const s = str.replace(/\s+/g, '');
  const set = new Set<string>();
  if (s.length < 2) {
    if (s) set.add(s);
    return set;
  }
  for (let i = 0; i < s.length - 1; i++) {
    set.add(s.slice(i, i + 2));
  }
  return set;
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = getBigrams(a);
  const setB = getBigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersect = 0;
  for (const bg of setA) {
    if (setB.has(bg)) intersect++;
  }
  return (2 * intersect) / (setA.size + setB.size);
}

/**
 * Tính % tương đồng (0 - 100) giữa tên lõi doanh nghiệp và chuỗi diễn giải / tên đối ứng sao kê.
 * Được tối ưu đặc thù cho diễn giải ngân hàng Việt Nam (thường chứa mã GD, nội dung thanh toán kèm tên viết tắt).
 */
export function calculateCompanyMatchScore(
  statementText: string,
  partnerCoreName: string
): number {
  const corePartner = normalizeCompanyName(partnerCoreName);
  const coreStatement = normalizeCompanyName(statementText);
  if (!corePartner || !coreStatement || corePartner.length < 3) return 0;

  // 1. Exact core phrase match inside statement text
  if (` ${coreStatement} `.includes(` ${corePartner} `)) {
    return 100;
  }

  // 2. Compact (no spaces) inclusion for truncated bank strings like "MINHANH"
  const compactPartner = corePartner.replace(/\s+/g, '');
  const compactStatement = coreStatement.replace(/\s+/g, '');
  if (compactPartner.length >= 5 && compactStatement.includes(compactPartner)) {
    return 95;
  }

  // 3. Token overlap (significant tokens >= 2 chars)
  const partnerTokens = corePartner.split(' ').filter((t) => t.length >= 2);
  const stmtTokens = new Set(coreStatement.split(' ').filter((t) => t.length >= 2));
  if (partnerTokens.length === 0) return 0;

  let matchedTokens = 0;
  for (const pt of partnerTokens) {
    if (stmtTokens.has(pt)) {
      matchedTokens++;
    } else if (pt.length >= 4) {
      // Allow slight typo / truncation match within statement tokens
      for (const st of stmtTokens) {
        if (st.length >= 4 && diceSimilarity(pt, st) >= 0.8) {
          matchedTokens += 0.85;
          break;
        }
      }
    }
  }

  const tokenCoverage = matchedTokens / partnerTokens.length;

  // 4. Sliding window Dice similarity against partner core name
  let bestWindowDice = diceSimilarity(coreStatement, corePartner);
  const stmtWords = coreStatement.split(' ');
  const windowSize = partnerTokens.length;
  if (stmtWords.length > windowSize && windowSize >= 1) {
    for (let i = 0; i <= stmtWords.length - windowSize; i++) {
      const windowStr = stmtWords.slice(i, i + windowSize).join(' ');
      const d = diceSimilarity(windowStr, corePartner);
      if (d > bestWindowDice) bestWindowDice = d;
    }
  }

  // Require at least 2 matching tokens if partner has >= 2 tokens to avoid false positives on 1 common word
  if (partnerTokens.length >= 2 && matchedTokens < 1.5 && bestWindowDice < 0.78) {
    return Math.round(Math.min(tokenCoverage, bestWindowDice) * 70);
  }

  const combined = Math.max(tokenCoverage * 0.65 + bestWindowDice * 0.35, bestWindowDice);
  return Math.min(99, Math.round(combined * 100));
}

/**
 * Tính điểm khớp giữa cụm tên đối tác trích xuất (`counterpartyHint`) và tên lõi đối tượng (`partnerCoreName`).
 * Hỗ trợ cả tên ngắn (VD: "5T", "ATCHI", "NIKKO", "NAM HAI", "VINH PHU", "QING CAO", "DAI PHAT", "NAM THINH"):
 * 1) `partnerCoreName` chứa trọn vẹn cụm `hint` (whole-word/phrase) -> 100 điểm
 * 2) Dạng ghép liền không dấu cách (hint >= 4 ký tự) -> 96 điểm
 * 3) Độ tương đồng token (Jaccard / Dice) >= 70% -> 70..95 điểm
 */
export function calculateHintPartnerScore(
  counterpartyHint: string,
  partnerNameOrCore: string
): number {
  const hint = normalizeCompanyName(counterpartyHint) || normalizeTextUpper(counterpartyHint);
  const core = normalizeCompanyName(partnerNameOrCore) || normalizeTextUpper(partnerNameOrCore);
  if (!hint || !core || hint.length < 2) return 0;

  // 1. Exact equality or whole-phrase containment (handles short names like "5T", "ATCHI", "VINH PHU")
  if (core === hint) return 100;
  if (` ${core} `.includes(` ${hint} `)) return 98;
  if (core.length >= 4 && ` ${hint} `.includes(` ${core} `)) return 96;

  // 1B. Compare after stripping trailing geo/country suffixes (e.g. "YUSEN LOGISTICS" vs "YUSEN LOGISTICS VIET NAM TAI TPHCM")
  const coreNoGeo = stripCompanyGeoSuffix(core);
  const hintNoGeo = stripCompanyGeoSuffix(hint);
  if (coreNoGeo && hintNoGeo) {
    if (coreNoGeo === hintNoGeo) return 97;
    if (hintNoGeo.length >= 4 && ` ${coreNoGeo} `.includes(` ${hintNoGeo} `)) return 96;
    if (coreNoGeo.length >= 4 && ` ${hintNoGeo} `.includes(` ${coreNoGeo} `)) return 95;
  }

  // 2. Compact (no-space) inclusion for >= 4 chars (e.g. "QINGCAO" vs "QING CAO")
  const compactHint = hint.replace(/\s+/g, '');
  const compactCore = core.replace(/\s+/g, '');
  if (compactHint.length >= 4 && compactCore.includes(compactHint)) {
    return 95;
  }
  if (compactCore.length >= 4 && compactHint.includes(compactCore)) {
    return 93;
  }

  // 2B. Acronym match for 3-6 uppercase letter abbreviations (e.g. "ABG" <-> "AN BINH GROUP")
  if (
    compactHint.length >= 3 &&
    compactHint.length <= 6 &&
    /^[A-Z]+$/.test(compactHint)
  ) {
    const coreAcronym = buildCompanyAcronym(core);
    const coreNoGeoAcronym = coreNoGeo ? buildCompanyAcronym(coreNoGeo) : '';
    if (
      (coreAcronym && coreAcronym === compactHint) ||
      (coreNoGeoAcronym && coreNoGeoAcronym === compactHint)
    ) {
      return 86;
    }
  }

  // Short hints (< 4 chars like "5T") must match strictly by whole token or exact acronym above
  if (compactHint.length < 4) return 0;

  // 3. Token Jaccard & Dice similarity
  const hintTokens = hint.split(' ').filter(Boolean);
  const coreTokens = core.split(' ').filter(Boolean);
  if (hintTokens.length === 0 || coreTokens.length === 0) return 0;

  const coreSet = new Set(coreTokens);
  let matched = 0;
  for (const ht of hintTokens) {
    if (coreSet.has(ht)) {
      matched += 1;
    } else if (ht.length >= 4) {
      for (const ct of coreTokens) {
        if (ct.length >= 4 && diceSimilarity(ht, ct) >= 0.8) {
          matched += 0.85;
          break;
        }
      }
    }
  }

  const unionSize = new Set([...hintTokens, ...coreTokens]).size;
  const jaccard = unionSize > 0 ? matched / unionSize : 0;
  const hintCoverage = matched / hintTokens.length;
  const diceTokens = (2 * matched) / (hintTokens.length + coreTokens.length);

  // Sliding window bigram Dice over partner core name
  let bestWindowDice = diceSimilarity(hint, core);
  const windowSize = hintTokens.length;
  if (coreTokens.length > windowSize && windowSize >= 1) {
    for (let i = 0; i <= coreTokens.length - windowSize; i++) {
      const win = coreTokens.slice(i, i + windowSize).join(' ');
      const d = diceSimilarity(hint, win);
      if (d > bestWindowDice) bestWindowDice = d;
    }
  }

  // If hint has >= 2 tokens, require strong coverage across hint tokens to avoid single-word collisions
  if (hintTokens.length >= 2 && hintCoverage < 0.65 && bestWindowDice < 0.72) {
    return Math.round(Math.max(jaccard, diceTokens) * 65);
  }

  const bestScore = Math.max(
    jaccard,
    diceTokens,
    bestWindowDice,
    hintCoverage >= 0.85 ? 0.72 + 0.2 * bestWindowDice : 0
  );
  return Math.min(94, Math.round(bestScore * 100));
}

export function isOrganizationMst(mst: string): boolean {
  const digits = mst.replace(/[^0-9]/g, '');
  return digits.length === 10 || digits.length === 13;
}

