import { normalizeCompanyName, removeDiacritics } from './normalizeVN';

export interface ExtractedStatementInfo {
  /** Diễn giải đã cắt bỏ đuôi mã giao dịch ngân hàng (-ddmmyy-hh:mm:ss ..., GD ...) */
  cleanedWithoutTail: string;
  /** Diễn giải đã xóa thêm tên công ty đang hạch toán ở đầu câu */
  cleanedDescription: string;
  /** Cụm tên đối tác trích xuất được (đã chuẩn hóa hoa không dấu, giữ tên ngắn như "5T") */
  counterpartyHint: string;
  /** Danh sách số hóa đơn đã chuẩn hóa (bỏ số 0 ở đầu, rỗng nếu là hợp đồng) */
  invoiceNumbers: string[];
  /** Cờ phát hiện bẫy Hợp đồng (HD VAY, HD TD, HD THUE, HD LD, HD KT...) */
  isContractNotInvoice: boolean;
  /** Cờ phát hiện thanh toán đặt cọc / theo đợt / phần còn lại */
  isInstallmentHint: boolean;
  /** Nhãn gợi ý đặt cọc / phần còn lại */
  installmentLabel?: string;
}

export interface RulePatternValidation {
  valid: boolean;
  reason?: string;
}

const BANK_NAMES_PATTERN =
  '(?:ACB|VCB|BIDV|TCB|MB|MBB|CTG|STB|VPB|VIB|TPB|SHB|HDB|OCB|MSB|EIB|SCB|LPB|NAB|BAB|ABB|SGB|VIETINBANK|VIETCOMBANK|TECHCOMBANK|SACOMBANK|VPBANK|TPBANK|HDBANK|EXIMBANK|AGRIBANK|MARITIMEBANK|NGAN\\s+HANG)';

const BANK_TRACE_TAIL_RE = new RegExp(
  `\\s+\\b(?:(?:MA\\s+|SO\\s+)?GD|TRACE|REF|FT|IBFT|NAPAS)\\b\\s*[:#\\-]?\\s*[A-Z0-9]{5,}.*$`,
  'i'
);

const BANK_LOCATION_TAIL_RE = new RegExp(
  `\\s+\\bTAI\\s+${BANK_NAMES_PATTERN}\\b.*$`,
  'i'
);

const GENERIC_OWN_SKIP = new Set([
  'CT',
  'CTY',
  'DN',
  'VN',
  'TM',
  'DV',
  'SX',
  'CP',
  'CN',
  'KH',
  'NCC',
]);

const GENERIC_INVALID_RULE_PATTERNS = new Set([
  'VIET NAM',
  'VIETNAM',
  'CONG TY',
  'CTY',
  'TNHH',
  'CO PHAN',
  'CHI NHANH',
  'HO KINH DOANH',
  'DOANH NGHIEP',
  'CHUYEN TIEN',
  'CHUYEN KHOAN',
  'THANH TOAN',
  'TT HD',
  'HOA DON',
  'NOP TIEN',
  'RUT TIEN',
  'TRA TIEN',
  'DAT COC',
  'TAM UNG',
  'NOI DUNG',
  'NGAN HANG',
  'ACB',
  'VCB',
  'BIDV',
  'TCB',
  'MB',
  'MBB',
  'CTG',
  'VIETCOMBANK',
  'VIETINBANK',
  'TECHCOMBANK',
  'SACOMBANK',
  'VPBANK',
  'TPBANK',
  'AGRIBANK',
  'EXIMBANK',
  'NAPAS',
  'IBFT',
  'GD',
  'CK',
  'TT',
  'HD',
]);

/**
 * Kiểm tra một token có phải mã giao dịch / mã tham chiếu sinh tự động của ngân hàng không
 * (VD: 6138IBT1FJWMF1QV, DAJF038744, 6177ICBVC2Y5VQ79, 6327BFTVGLT4CV6I, FT240123456)
 */
export function isBankTraceToken(token: string): boolean {
  const clean = token.trim().toUpperCase();
  if (!clean) return false;
  // Chuỗi >= 8 ký tự pha trộn cả chữ và số (không phải tên doanh nghiệp Việt Nam)
  if (clean.length >= 8 && /[A-Z]/.test(clean) && /\d/.test(clean)) {
    return true;
  }
  // Mã giao dịch kiểu FT/IBT/BFT/MSCB/ICBV + số
  if (/^(?:FT|IBFT|IBT|BFT|MSCB|ICBV|DAJF|ASCB)\d{4,}[A-Z0-9]*$/.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Chuẩn hóa số hóa đơn: chỉ giữ ký tự chữ-số hoa và loại bỏ toàn bộ số 0 ở đầu.
 * VD: "01" -> "1", "00000001" -> "1", "00044" -> "44", "2203" -> "2203".
 */
export function normalizeInvoiceNo(raw: unknown): string {
  const clean = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!clean) return '';
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+/, '') || '0';
  }
  return clean.replace(/^0+(?=\d)/, '');
}

/**
 * Bước 1: Cắt bỏ đuôi mã giao dịch ngân hàng ở cuối chuỗi
 * theo mẫu -ddmmyy-hh:mm:ss ... (VD: "-200126-15:54:06 6020ASCBJ2CXPB6V")
 * và các cụm mã giao dịch kiểu ACB/VCB ("GD 6138IBT1FJWMF1QV", "TAI ACB GD DAJF038744").
 */
export function stripBankTraceTail(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Pattern chính: -ddmmyy-hh:mm:ss [trace...] hoặc -ddmmyyyy-hh:mm:ss [trace...]
  text = text.replace(/\s*[-–]\s*\d{6,8}\s*[-–\s]\s*\d{1,2}:\d{2}(?::\d{2})?.*$/i, '');

  // Pattern dự phòng: dấu cách + ddmmyy-hh:mm:ss [trace...]
  text = text.replace(/\s+\d{6,8}\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?.*$/i, '');

  // Pattern mã GD ngân hàng ở cuối: "GD 6138IBT1FJWMF1QV", "TAI ACB GD DAJF038744"
  const upperNoAccent = removeDiacritics(text).toUpperCase();
  const gdMatch = BANK_TRACE_TAIL_RE.exec(upperNoAccent);
  if (gdMatch && gdMatch.index > 0) {
    text = text.slice(0, gdMatch.index).trim();
  }

  const upperAfterGd = removeDiacritics(text).toUpperCase();
  const taiBankMatch = BANK_LOCATION_TAIL_RE.exec(upperAfterGd);
  if (taiBankMatch && taiBankMatch.index > 0) {
    text = text.slice(0, taiBankMatch.index).trim();
  }

  return text.trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Tạo tập các cụm tên nhận diện của chính công ty đang hạch toán (VD: "MNP", "MNP VIET NAM")
 */
export function getOwnCompanyBases(
  companyShortName?: string,
  companyFullName?: string
): string[] {
  const candidateBases = new Set<string>();
  const addCandidate = (raw?: string) => {
    if (!raw) return;
    const upper = removeDiacritics(raw)
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!upper) return;
    if (upper.length >= 2 && !GENERIC_OWN_SKIP.has(upper)) {
      candidateBases.add(upper);
    }

    const core = normalizeCompanyName(upper);
    if (core && core.length >= 2 && !GENERIC_OWN_SKIP.has(core)) {
      candidateBases.add(core);
      // Nếu có hậu tố VN / VIET NAM thì thêm cả bản không hậu tố
      const withoutVn = core.replace(/\s+(?:VN|VIET\s+NAM|VIETNAM)$/i, '').trim();
      if (withoutVn && withoutVn.length >= 2 && !GENERIC_OWN_SKIP.has(withoutVn)) {
        candidateBases.add(withoutVn);
      }
    }
  };

  addCandidate(companyShortName);
  addCandidate(companyFullName);

  return Array.from(candidateBases)
    .filter((c) => c.length >= 2)
    .sort((a, b) => b.length - a.length);
}

/**
 * Kiểm tra một cụm chữ có trùng hoặc chứa tên chính công ty đang hạch toán hay không.
 * VD: Công ty MNP -> trả về true cho "MNP", "MNP VIET NAM", "MNP GD 6138...", "MNP VIET NAM TAI ACB".
 */
export function isOwnCompanyPhrase(
  phrase: string,
  companyShortName?: string,
  companyFullName?: string
): boolean {
  const norm = removeDiacritics(phrase || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return false;

  const bases = getOwnCompanyBases(companyShortName, companyFullName);
  for (const base of bases) {
    if (norm === base) return true;
    const re = new RegExp(`(?:^|\\s)${escapeRegex(base)}(?:$|\\s)`, 'i');
    if (re.test(norm)) return true;
  }
  return false;
}

/**
 * Kiểm tra tính hợp lệ của một từ khóa quy tắc (KEYWORD) trước khi lưu hoặc áp dụng đối chiếu.
 * Chặn tuyệt đối:
 * - Tên chính công ty đang hạch toán (VD: "MNP", "MNP VIET NAM")
 * - Mã giao dịch / mã tham chiếu ngân hàng sinh 1 lần (VD: "GD 6138IBT1FJWMF1QV", "DAJF038744")
 * - Cụm chỉ tên ngân hàng nhận ("TAI ACB", "TAI VCB"...)
 * - Từ khóa quá ngắn, chỉ có số hoặc cụm chung chung ("VIET NAM", "THANH TOAN", "CONG TY"...)
 */
export function validateKeywordRulePattern(
  pattern: string,
  companyShortName?: string,
  companyFullName?: string
): RulePatternValidation {
  const norm = removeDiacritics(pattern || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!norm || norm.replace(/\s+/g, '').length < 2) {
    return { valid: false, reason: 'Từ khóa quá ngắn (tối thiểu 2 ký tự).' };
  }

  if (/^\d+$/.test(norm.replace(/\s+/g, ''))) {
    return { valid: false, reason: 'Từ khóa không được chỉ gồm chữ số (hãy dùng loại STK đối ứng).' };
  }

  if (GENERIC_INVALID_RULE_PATTERNS.has(norm)) {
    return { valid: false, reason: `Từ khóa "${norm}" quá chung chung, sẽ khớp nhầm hàng loạt dòng.` };
  }

  if (isOwnCompanyPhrase(norm, companyShortName, companyFullName)) {
    return {
      valid: false,
      reason: `Chứa tên chính công ty đang hạch toán (${companyShortName || 'công ty mình'}) — sẽ gây ánh xạ sai hàng loạt.`,
    };
  }

  // Kiểm tra mã giao dịch ngân hàng (GD xxxx, FTxxxx, IBFT xxxx, hoặc token hỗn hợp >= 8 ký tự)
  if (
    /\b(?:(?:MA\s+|SO\s+)?GD|TRACE|REF|IBFT|NAPAS)\s+[A-Z0-9]{5,}\b/i.test(norm) ||
    new RegExp(`\\bTAI\\s+${BANK_NAMES_PATTERN}\\b`, 'i').test(norm)
  ) {
    return {
      valid: false,
      reason: 'Chứa mã giao dịch hoặc cụm ngân hàng phát sinh theo từng lần chuyển khoản.',
    };
  }

  const tokens = norm.split(' ');
  if (tokens.some((t) => isBankTraceToken(t))) {
    return {
      valid: false,
      reason: 'Chứa mã tham chiếu / mã giao dịch ngân hàng dùng 1 lần.',
    };
  }

  return { valid: true };
}

/**
 * Chọn từ khóa an toàn để gợi ý lưu quy tắc cho đối tượng (không bao giờ lấy tên công ty mình hoặc mã GD).
 */
export function deriveSafeKeywordPattern(params: {
  counterpartyHint?: string;
  partnerName?: string;
  counterpartyName?: string;
  companyShortName?: string;
  companyFullName?: string;
}): string {
  const { counterpartyHint, partnerName, counterpartyName, companyShortName, companyFullName } =
    params;

  const candidates = [
    counterpartyHint?.trim() || '',
    normalizeCompanyName(counterpartyName || ''),
    normalizeCompanyName(partnerName || ''),
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    const trimmed = cand.slice(0, 40).trim();
    const check = validateKeywordRulePattern(trimmed, companyShortName, companyFullName);
    if (check.valid) {
      return trimmed;
    }
  }

  return '';
}

/**
 * Bước 2: Loại bỏ tên công ty đang hạch toán ở đầu câu dựa vào tenVietTat (và tenCongTy)
 * VD: "CTY MNP VN TT HD..." hoặc "CTY MNP TT HD..." khi tenVietTat là "MNP" / "CTY MNP" / "MNP VN"
 */
export function stripOwnCompanyPrefix(
  textUpper: string,
  companyShortName?: string,
  companyFullName?: string
): string {
  let result = textUpper.trim();
  if (!result) return '';

  const sorted = getOwnCompanyBases(companyShortName, companyFullName);

  const legalPrefix =
    '(?:(?:CONG\\s+TY|C\\.?\\s*TY|CTY|DNTN)(?:\\s+(?:TNHH|CP|MTV|MOT\\s+THANH\\s+VIEN|TM|DV|SX|XNK))*)?\\s*';
  const optionalVnSuffix = '(?:\\s+(?:VN|VIET\\s+NAM|VIETNAM))?';

  for (const base of sorted) {
    const tokens = base.split(/\s+/).map(escapeRegex).join('\\s+');
    const re = new RegExp(`^${legalPrefix}${tokens}${optionalVnSuffix}(?=$|\\s|[-,:;+./])`, 'i');
    if (re.test(result)) {
      const stripped = result.replace(re, '').replace(/^[\s\-–:,./]+/, '').trim();
      if (stripped) {
        result = stripped;
        break;
      }
    }
  }

  return result;
}

const CONTRACT_TRAP_RE =
  /\b(?:HOP\s*DONG|H\.?D)\s*(?:SO\s*)?[:.\-\s]*\b(VAY(?:\s+XE)?|TD|TIN\s+DUNG|THUE|LD|LAO\s+DONG|KT|KINH\s+TE|MB|NGUYEN\s+TAC)\b/i;

const INSTALLMENT_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\b(?:DAT\s+COC|COC)\b/i, label: 'Đặt cọc' },
  { re: /\b(?:PHAN\s+CON\s+LAI|CON\s+LAI)\b/i, label: 'Thanh toán phần còn lại' },
  { re: /\b(?:TAM\s+UNG)\b/i, label: 'Tạm ứng' },
  { re: /\b(?:DOT\s*[1-9]|THANH\s+TOAN\s+DOT|TT\s+DOT)\b/i, label: 'Thanh toán theo đợt' },
];

const NON_COUNTERPARTY_TAIL_RE = new RegExp(
  `\\b(?:TT|THANH\\s+TOAN|CHUYEN\\s+KHOAN|CHUYEN\\s+TIEN|CHUYEN|CK|TRA\\s+TIEN|TRA|COC|DAT\\s+COC|TAM\\s+UNG|PHAN\\s+CON\\s+LAI|CAC\\s+HD|CAC\\s+HOA\\s+DON|HOA\\s+DON|HD|INVOICE|SO\\s+HD|NOI\\s+DUNG|NGAY|THANG|NAM\\s+\\d{4}|MST|MA\\s+SO\\s+THUE|STK|TK|SO\\s+TK|GD|MA\\s+GD|SO\\s+GD|TRACE|IBFT|NAPAS|REF|FT\\d+|TAI\\s+${BANK_NAMES_PATTERN})\\b.*$`,
  'i'
);

const LEADING_NOISE_WORDS = new Set([
  'CONG',
  'TY',
  'CTY',
  'C',
  'DNTN',
  'TNHH',
  'MTV',
  'CP',
  'TM',
  'DV',
  'SX',
  'XNK',
  'MOT',
  'THANH',
  'VIEN',
  'CO',
  'PHAN',
  'THUONG',
  'MAI',
  'DICH',
  'VU',
  'SAN',
  'XUAT',
  'NHAP',
  'KHAU',
  'DOANH',
  'NGHIEP',
  'TU',
  'NHAN',
]);

function cleanCounterpartyPhrase(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(NON_COUNTERPARTY_TAIL_RE, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // Xóa các token mã giao dịch ngân hàng nếu còn sót lại
  const filteredTokens = text.split(' ').filter((t) => !isBankTraceToken(t));
  if (filteredTokens.length === 0) return '';

  // Xóa các từ pháp lý / chung chung ở đầu cụm (giữ nguyên tên lõi kể cả tên ngắn như "5T")
  let start = 0;
  while (start < filteredTokens.length && LEADING_NOISE_WORDS.has(filteredTokens[start])) {
    start++;
  }
  const coreTokens = filteredTokens.slice(start);
  if (coreTokens.length === 0) return '';

  // Xóa cụm pháp lý thừa ở cuối nếu còn (VD "VINH PHU TNHH" -> "VINH PHU")
  let end = coreTokens.length;
  while (end > 1 && LEADING_NOISE_WORDS.has(coreTokens[end - 1])) {
    end--;
  }

  text = coreTokens.slice(0, end).join(' ').trim();

  // Tránh nhận nhầm chuỗi toàn số dài (>= 6 chữ số như số TK hoặc biển số/mã GD) làm tên đối tác
  if (/^\d{6,}$/.test(text.replace(/\s+/g, ''))) return '';
  if (text.length < 2) return '';

  return text;
}

/**
 * Tiền xử lý đầy đủ 3 bước + tách số hóa đơn (1 hoặc nhiều) + phát hiện bẫy hợp đồng & đặt cọc
 */
export function extractStatementMetadata(
  rawDescription: string,
  companyShortName?: string,
  companyFullName?: string
): ExtractedStatementInfo {
  // Bước 1: Cắt bỏ đuôi ngày giờ & mã trace ngân hàng
  const cleanedWithoutTail = stripBankTraceTail(rawDescription);
  const upperPreserved = removeDiacritics(cleanedWithoutTail)
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

  // Bước 2: Loại bỏ tên công ty đang hạch toán ở đầu câu
  const cleanedDescription = stripOwnCompanyPrefix(
    upperPreserved,
    companyShortName,
    companyFullName
  );

  // Kiểm tra đặt cọc / thanh toán nhiều đợt
  let isInstallmentHint = false;
  let installmentLabel: string | undefined;
  for (const pat of INSTALLMENT_PATTERNS) {
    if (pat.re.test(cleanedDescription)) {
      isInstallmentHint = true;
      installmentLabel = pat.label;
      break;
    }
  }

  // Kiểm tra bẫy Hợp đồng (HD VAY, HD VAY XE, HD TD, HD THUE, HD LD, HD KT, HD MB, HD NGUYEN TAC)
  const isContractNotInvoice = CONTRACT_TRAP_RE.test(cleanedDescription);

  // Tách 1 hoặc nhiều số hóa đơn sau HD / HOA DON / CAC HD
  const invoiceNumbers: string[] = [];
  const seenInvoices = new Set<string>();
  let lastInvoiceMatchEnd = -1;

  if (!isContractNotInvoice) {
    const invBlockRe =
      /\b(?:CAC\s+)?(?:HOA\s*DON|H\.?D|INVOICE|INV)\b(?:\s+SO)?\s*[:.\-#]?\s*(\d{1,10}(?![A-Z])(?:\s*(?:,|&|\+|;|\bVA\b|\bAND\b)\s*\d{1,10}(?![A-Z]))*)/gi;

    let match: RegExpExecArray | null;
    while ((match = invBlockRe.exec(cleanedDescription)) !== null) {
      const captured = match[1] || '';
      const afterIndex = match.index + match[0].length;
      const trailingChar = cleanedDescription.slice(afterIndex, afterIndex + 6);

      // Tránh nhận nhầm ngày dạng 20/01/2026 ngay sau HD nếu chỉ có 1 cụm số trước dấu /
      if (/^\s*\/\s*\d{1,2}\s*\/\s*\d{2,4}/.test(trailingChar)) {
        continue;
      }

      const rawNums = captured.match(/\d{1,10}/g) || [];
      for (const n of rawNums) {
        const norm = normalizeInvoiceNo(n);
        if (norm && !seenInvoices.has(norm)) {
          seenInvoices.add(norm);
          invoiceNumbers.push(norm);
        }
      }
      if (rawNums.length > 0) {
        lastInvoiceMatchEnd = afterIndex;
      }
    }
  }

  // Bước 3: Trích xuất cụm tên đối tác (counterpartyHint) — LUÔN LOẠI TRỪ tên chính công ty mình
  let counterpartyHint = '';

  // Ưu tiên 3A: Tìm cụm đứng sau từ khóa đối tác (CTY, CONG TY, C.TY, DNTN)
  const partnerMarkerRe = /\b(?:CONG\s+TY|C\.\s*TY|CTY|DNTN)\b/gi;
  const markerCandidates: { start: number; phrase: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = partnerMarkerRe.exec(cleanedDescription)) !== null) {
    const afterMarker = cleanedDescription.slice(m.index + m[0].length).trim();
    const phrase = cleanCounterpartyPhrase(afterMarker);
    if (!phrase) continue;
    // Bỏ qua ngay nếu cụm trích được chính là tên công ty mình (VD: "... CHO CONG TY MNP VIET NAM")
    if (isOwnCompanyPhrase(phrase, companyShortName, companyFullName)) continue;
    if (!validateKeywordRulePattern(phrase, companyShortName, companyFullName).valid) continue;
    markerCandidates.push({ start: m.index, phrase });
  }

  if (markerCandidates.length === 1) {
    counterpartyHint = markerCandidates[0].phrase;
  } else if (markerCandidates.length > 1) {
    const lastCand = markerCandidates[markerCandidates.length - 1];
    const beforeLast = cleanedDescription.slice(0, lastCand.start);
    if (/\b(?:TT|THANH\s+TOAN|COC|DAT\s+COC|TRA|CHUYEN|CK|HD|HOA\s+DON)\b/.test(beforeLast)) {
      counterpartyHint = lastCand.phrase;
    } else {
      counterpartyHint = markerCandidates[0].phrase;
    }
  }

  // Ưu tiên 3B: Nếu không có chữ CTY/CONG TY/C.TY/DNTN hợp lệ, lấy cụm đứng ngay sau cụm số hóa đơn
  if (!counterpartyHint && lastInvoiceMatchEnd >= 0) {
    const afterInvoice = cleanedDescription
      .slice(lastInvoiceMatchEnd)
      .replace(/^[\s\-–:,./&+]+/, '')
      .trim();
    const phrase = cleanCounterpartyPhrase(afterInvoice);
    if (
      phrase &&
      !isOwnCompanyPhrase(phrase, companyShortName, companyFullName) &&
      validateKeywordRulePattern(phrase, companyShortName, companyFullName).valid
    ) {
      counterpartyHint = phrase;
    }
  }

  return {
    cleanedWithoutTail,
    cleanedDescription,
    counterpartyHint,
    invoiceNumbers,
    isContractNotInvoice,
    isInstallmentHint,
    installmentLabel,
  };
}

/**
 * Trích xuất nhanh cụm tên đối tác / từ khóa chính từ một dòng sao kê khi bấm nút "Lọc nhanh theo dòng này".
 * VD: "VINASTAR TT TIEN NUOC..." -> "VINASTAR", "NHAT TIEN - TT PHI..." -> "NHAT TIEN".
 */
export function extractQuickFilterKeyword(params: {
  description: string;
  counterpartyHint?: string;
  counterpartyName?: string;
  companyShortName?: string;
  companyFullName?: string;
}): string {
  const { description, counterpartyHint, counterpartyName, companyShortName, companyFullName } =
    params;

  // 1. Ưu tiên counterpartyHint đã tách sẵn nếu hợp lệ
  const existingHint = (counterpartyHint || '').trim();
  if (
    existingHint &&
    validateKeywordRulePattern(existingHint, companyShortName, companyFullName).valid
  ) {
    return existingHint;
  }

  // 2. Chạy lại bộ trích xuất chuẩn (đã cắt đuôi mã GD & tên công ty mình)
  const meta = extractStatementMetadata(description, companyShortName, companyFullName);
  if (meta.counterpartyHint) {
    return meta.counterpartyHint;
  }

  // 3. Lấy cụm đứng trước dấu ngăn cách (-, :, /, ,) hoặc trước động từ thanh toán (TT, CK, HD, PHI...)
  const cleaned = meta.cleanedDescription;
  if (cleaned) {
    const beforeDelim = cleaned.split(/\s*[-–:;,/]\s*/)[0] || cleaned;
    const beforeVerb = beforeDelim.replace(
      /\b(?:PHI|TIEN|MUA|BAN|DICH\s+VU|CHI|THU|NOP|RUT|GUI|NHAN|CHO|DEN|TU)\b.*$/i,
      ''
    );
    const leadingPhrase = cleanCounterpartyPhrase(beforeVerb || beforeDelim);
    if (
      leadingPhrase &&
      validateKeywordRulePattern(leadingPhrase, companyShortName, companyFullName).valid
    ) {
      return leadingPhrase;
    }

    const fallbackBeforeTail = cleanCounterpartyPhrase(cleaned);
    if (
      fallbackBeforeTail &&
      validateKeywordRulePattern(fallbackBeforeTail, companyShortName, companyFullName).valid
    ) {
      return fallbackBeforeTail;
    }
  }

  // 4. Dự phòng theo tên đối ứng trên sao kê
  const bankCounterparty = normalizeCompanyName(counterpartyName || '');
  if (
    bankCounterparty &&
    validateKeywordRulePattern(bankCounterparty, companyShortName, companyFullName).valid
  ) {
    return bankCounterparty.slice(0, 32).trim();
  }

  // 5. Dự phòng cuối: lấy tối đa 3 từ sạch đầu tiên của diễn giải (bỏ mã GD, bỏ số thuần & tên công ty mình)
  const rawTokens = cleaned
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 2 &&
        !/^\d+$/.test(t) &&
        !isBankTraceToken(t) &&
        !LEADING_NOISE_WORDS.has(t) &&
        !isOwnCompanyPhrase(t, companyShortName, companyFullName)
    );

  if (rawTokens.length > 0) {
    return rawTokens.slice(0, 3).join(' ');
  }

  return stripBankTraceTail(description).slice(0, 24).trim();
}

