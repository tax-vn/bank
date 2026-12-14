export function removeDiacritics(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

const NOISE_PHRASES = [
  'MOT THANH VIEN',
  'XUAT NHAP KHAU',
  'THUONG MAI',
  'SAN XUAT',
  'CO PHAN',
  'DICH VU',
  'CONG TY',
  'TNHH',
  'CTY',
  'MTV',
  'XNK',
  'CP',
  'TM',
  'DV',
  'SX',
];

/**
 * Chuẩn hóa tên doanh nghiệp Việt Nam về "tên lõi":
 * - Chữ hoa không dấu
 * - Xóa ký tự đặc biệt
 * - Loại bỏ các từ nhiễu pháp lý / ngành nghề chung
 */
export function normalizeCompanyName(raw: unknown): string {
  const upper = removeDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!upper) return '';

  let cleaned = ` ${upper} `;
  for (const phrase of NOISE_PHRASES) {
    const re = new RegExp(`\\s${phrase}\\s`, 'g');
    cleaned = cleaned.replace(re, ' ');
  }

  return cleaned.replace(/\s+/g, ' ').trim();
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

export function isOrganizationMst(mst: string): boolean {
  const digits = mst.replace(/[^0-9]/g, '');
  return digits.length === 10 || digits.length === 13;
}
