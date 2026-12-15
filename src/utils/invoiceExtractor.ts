import { normalizeCompanyName, removeDiacritics } from './normalizeVN';

export interface ExtractedStatementInfo {
  /** Diễn giải đã cắt bỏ đuôi mã giao dịch ngân hàng (-ddmmyy-hh:mm:ss ...) */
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
 * theo mẫu -ddmmyy-hh:mm:ss ... (VD: "-200126-15:54:06 6020ASCBJ2CXPB6V", "-080126-15:57:41 535774")
 */
export function stripBankTraceTail(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Pattern chính: -ddmmyy-hh:mm:ss [trace...] hoặc -ddmmyyyy-hh:mm:ss [trace...]
  text = text.replace(/\s*[-–]\s*\d{6,8}\s*[-–\s]\s*\d{1,2}:\d{2}(?::\d{2})?.*$/i, '');

  // Pattern dự phòng: dấu cách + ddmmyy-hh:mm:ss [trace...]
  text = text.replace(/\s+\d{6,8}\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?.*$/i, '');

  return text.trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

  const candidateBases = new Set<string>();
  const addCandidate = (raw?: string) => {
    if (!raw) return;
    const upper = removeDiacritics(raw)
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!upper) return;
    candidateBases.add(upper);

    const core = normalizeCompanyName(upper);
    if (core && core.length >= 2) {
      candidateBases.add(core);
      // Nếu tên viết tắt có hậu tố VN / VIET NAM thì thêm cả bản không hậu tố
      const withoutVn = core.replace(/\s+(?:VN|VIET\s+NAM|VIETNAM)$/i, '').trim();
      if (withoutVn && withoutVn.length >= 2) {
        candidateBases.add(withoutVn);
      }
    }
  };

  addCandidate(companyShortName);
  addCandidate(companyFullName);

  // Sắp xếp dài trước ngắn sau để cắt cụm đầy đủ trước
  const sorted = Array.from(candidateBases)
    .filter((c) => c.length >= 2)
    .sort((a, b) => b.length - a.length);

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

const NON_COUNTERPARTY_TAIL_RE =
  /\b(?:TT|THANH\s+TOAN|CHUYEN\s+KHOAN|CHUYEN\s+TIEN|CHUYEN|CK|TRA\s+TIEN|TRA|COC|DAT\s+COC|TAM\s+UNG|PHAN\s+CON\s+LAI|CAC\s+HD|CAC\s+HOA\s+DON|HOA\s+DON|HD|INVOICE|SO\s+HD|NOI\s+DUNG|NGAY|THANG|NAM\s+\d{4}|MST|MA\s+SO\s+THUE|STK|TK|SO\s+TK|REF|FT\d+)\b.*$/i;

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

  // Xóa các từ pháp lý / chung chung ở đầu cụm (giữ nguyên tên lõi kể cả tên ngắn như "5T")
  const tokens = text.split(' ');
  let start = 0;
  while (start < tokens.length && LEADING_NOISE_WORDS.has(tokens[start])) {
    start++;
  }
  const coreTokens = tokens.slice(start);
  if (coreTokens.length === 0) return '';

  // Xóa cụm pháp lý thừa ở cuối nếu còn (VD "VINH PHU TNHH" -> "VINH PHU")
  let end = coreTokens.length;
  while (end > 1 && LEADING_NOISE_WORDS.has(coreTokens[end - 1])) {
    end--;
  }

  text = coreTokens.slice(0, end).join(' ').trim();

  // Tránh nhận nhầm chuỗi toàn số dài (>= 6 chữ số như số TK hoặc biển số/mã GD) làm tên đối tác
  if (/^\d{6,}$/.test(text)) return '';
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

  // Bước 3: Trích xuất cụm tên đối tác (counterpartyHint)
  let counterpartyHint = '';

  // Ưu tiên 3A: Tìm cụm đứng sau từ khóa đối tác (CTY, CONG TY, C.TY, DNTN)
  // Nếu có nhiều cụm CTY (VD khi chưa khớp tenVietTat ở Bước 2), ưu tiên cụm xuất hiện sau cùng
  // nếu trước đó đã có động từ thanh toán (TT / COC / TRA / CHUYEN / HD).
  const partnerMarkerRe = /\b(?:CONG\s+TY|C\.\s*TY|CTY|DNTN)\b/gi;
  const markerPositions: { start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = partnerMarkerRe.exec(cleanedDescription)) !== null) {
    markerPositions.push({ start: m.index, end: m.index + m[0].length });
  }

  if (markerPositions.length > 0) {
    // Chọn mốc hợp lý nhất: ưu tiên mốc xuất hiện sau từ khóa thanh toán / hóa đơn
    let chosen = markerPositions[markerPositions.length - 1];
    if (markerPositions.length === 1) {
      chosen = markerPositions[0];
    } else {
      // Nếu mốc cuối nằm sau động từ thanh toán hoặc số HĐ, chọn mốc cuối
      const beforeLast = cleanedDescription.slice(0, chosen.start);
      if (!/\b(?:TT|THANH\s+TOAN|COC|DAT\s+COC|TRA|CHUYEN|CK|HD|HOA\s+DON)\b/.test(beforeLast)) {
        chosen = markerPositions[0];
      }
    }

    const afterMarker = cleanedDescription.slice(chosen.end).trim();
    counterpartyHint = cleanCounterpartyPhrase(afterMarker);
  }

  // Ưu tiên 3B: Nếu không có chữ CTY/CONG TY/C.TY/DNTN, lấy cụm đứng ngay sau cụm số hóa đơn
  if (!counterpartyHint && lastInvoiceMatchEnd >= 0) {
    const afterInvoice = cleanedDescription
      .slice(lastInvoiceMatchEnd)
      .replace(/^[\s\-–:,./&+]+/, '')
      .trim();
    counterpartyHint = cleanCounterpartyPhrase(afterInvoice);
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
