import * as XLSX from 'xlsx';
import type { Company, MappingRule, Partner, RuleMatchType } from '../types';
import type { MappingRuleInput } from '../services/storage/interfaces';
import { cleanCodeString, removeDiacritics } from './normalizeVN';
import { validateKeywordRulePattern } from './invoiceExtractor';

export interface ExportRulesExcelOptions {
  company: Company | null;
  rules: MappingRule[];
  partners: Partner[];
}

export interface SkippedRuleRow {
  rowNumber: number;
  pattern: string;
  maDoiTuong: string;
  reason: string;
}

export interface ParsedRulesExcelResult {
  fileName: string;
  sheetName: string;
  totalDataRows: number;
  validItems: Omit<MappingRuleInput, 'companyId'>[];
  newCount: number;
  updateCount: number;
  duplicateInFileCount: number;
  restoredLeadingZeroCount: number;
  unmatchedPartnerCodes: string[];
  skippedRows: SkippedRuleRow[];
}

function formatDateTimeExport(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatDateForFilename(d = new Date()): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}${mm}${yyyy}`;
}

function sanitizeFilenamePart(raw: string): string {
  return (
    removeDiacritics(raw || 'CongTy')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'CongTy'
  );
}

function getMatchTypeLabel(matchType: RuleMatchType): string {
  return matchType === 'COUNTERPARTY_STK' ? 'STK đối ứng' : 'Từ khóa diễn giải';
}

function parseMatchTypeCell(raw: string): RuleMatchType {
  const norm = removeDiacritics(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    norm === 'COUNTERPARTY_STK' ||
    norm === 'STK' ||
    norm.includes('STK') ||
    norm.includes('SO TAI KHOAN') ||
    norm.includes('TAI KHOAN DOI UNG')
  ) {
    return 'COUNTERPARTY_STK';
  }
  return 'KEYWORD';
}

function normalizeHeaderKey(cell: unknown): string {
  return removeDiacritics(String(cell ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseAccountCode(raw: unknown): string {
  const cleaned = cleanCodeString(raw)
    .replace(/^['"`]+/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === 'MACDINH') {
    return '';
  }
  return cleaned;
}

function parseCombinedAccounts(raw: unknown): { tkNo: string; tkCo: string } {
  const text = removeDiacritics(String(raw ?? '')).toUpperCase().trim();
  if (!text || text === '-' || text === '—' || text.includes('MAC DINH')) {
    return { tkNo: '', tkCo: '' };
  }
  // Matches formats like "NO 1121 / CO 131" or "1121 / 131" or "1121/131"
  const parts = text.split('/').map((s) => s.trim());
  if (parts.length >= 2) {
    const left = parts[0].replace(/^NO\s*/i, '').replace(/[^A-Z0-9]/g, '');
    const right = parts[1].replace(/^CO\s*/i, '').replace(/[^A-Z0-9]/g, '');
    return {
      tkNo: left === '—' || left === '-' ? '' : left,
      tkCo: right === '—' || right === '-' ? '' : right,
    };
  }
  return { tkNo: '', tkCo: '' };
}

/**
 * Xuất danh sách Quy tắc tự học ra file Excel (.xlsx) chuẩn nhập khẩu lại (round-trip).
 * Ép kiểu Text (@) cho các cột mã / từ khóa / STK / TK kế toán để Excel không làm mất số 0 ở đầu.
 */
export function exportMappingRulesToExcel({
  company,
  rules,
  partners,
}: ExportRulesExcelOptions): { fileName: string; exportedCount: number } {
  const partnerByCode = new Map<string, Partner>();
  for (const p of partners) {
    partnerByCode.set(p.maDoiTuong.trim().toUpperCase(), p);
  }

  const headers = [
    'STT',
    'Từ khóa / STK',
    'Loại khớp',
    'Mã đối tượng',
    'Tên đối tượng',
    'TK Nợ gợi ý',
    'TK Có gợi ý',
    'Cập nhật lúc',
  ];

  const rows: (string | number)[][] = [headers];
  rules.forEach((rule, idx) => {
    const partner = partnerByCode.get(rule.maDoiTuong.trim().toUpperCase());
    rows.push([
      idx + 1,
      rule.pattern || '',
      getMatchTypeLabel(rule.matchType),
      rule.maDoiTuong || '',
      partner?.tenDoiTuong || '',
      rule.tkNoGoiY || '',
      rule.tkCoGoiY || '',
      formatDateTimeExport(rule.updatedAt),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);

  // Force text format on code/pattern/account columns so leading zeros are never lost
  const textColIndices = [1, 3, 5, 6]; // B: pattern, D: maDoiTuong, F: tkNo, G: tkCo
  for (let r = 1; r < rows.length; r++) {
    for (const c of textColIndices) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell) {
        cell.t = 's';
        cell.v = String(cell.v ?? '');
        cell.z = '@';
      }
    }
  }

  ws['!cols'] = [
    { wch: 6 },
    { wch: 32 },
    { wch: 20 },
    { wch: 18 },
    { wch: 44 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
  ];

  // Instruction sheet for accountants editing or preparing bulk import files
  const guideRows: string[][] = [
    ['HƯỚNG DẪN NHẬP KHẨU QUY TẮC TỰ HỌC TỪ EXCEL'],
    [''],
    ['Cột', 'Bắt buộc', 'Mô tả & Quy ước nhập liệu'],
    [
      'Từ khóa / STK',
      'Có',
      'Chuỗi từ khóa không dấu xuất hiện trong diễn giải (VD: QING CAO, JUKI) hoặc Số tài khoản ngân hàng đối ứng.',
    ],
    [
      'Loại khớp',
      'Không',
      'Nhập "Từ khóa diễn giải" (hoặc KEYWORD) hoặc "STK đối ứng" (hoặc COUNTERPARTY_STK). Để trống mặc định là Từ khóa diễn giải.',
    ],
    [
      'Mã đối tượng',
      'Có',
      'Mã đối tượng trong danh mục (thường là MST, VD: 0300739426). Nên định dạng cột kiểu Text để giữ số 0 ở đầu.',
    ],
    [
      'Tên đối tượng',
      'Không',
      'Cột tham khảo giúp đối chiếu trực quan trong Excel. Khi nhập khẩu, hệ thống gắn theo Mã đối tượng.',
    ],
    [
      'TK Nợ gợi ý',
      'Không',
      'Tài khoản Nợ gợi ý khi khớp quy tắc (VD: 1121, 331). Để trống để dùng định khoản mặc định theo chiều Thu/Chi.',
    ],
    [
      'TK Có gợi ý',
      'Không',
      'Tài khoản Có gợi ý khi khớp quy tắc (VD: 131, 1121). Để trống để dùng định khoản mặc định.',
    ],
    [
      'Cập nhật lúc',
      'Không',
      'Thời điểm cập nhật trên hệ thống (chỉ để xem, hệ thống bỏ qua cột này khi nhập khẩu).',
    ],
    [''],
    [
      'Lưu ý:',
      '',
      'Hệ thống sẽ tự động chặn các từ khóa trùng tên chính công ty đang hạch toán hoặc mã giao dịch sinh 1 lần để tránh gán sai hàng loạt.',
    ],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 18 }, { wch: 12 }, { wch: 88 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'QuyTacTuHoc');
  XLSX.utils.book_append_sheet(wb, guideWs, 'HuongDan');

  const compPart = sanitizeFilenamePart(company?.tenVietTat || company?.mst || 'CongTy');
  const fileName = `QuyTacTuHoc_${compPart}_${formatDateForFilename()}.xlsx`;
  XLSX.writeFile(wb, fileName);

  return { fileName, exportedCount: rules.length };
}

interface DetectedColumns {
  headerRowIndex: number;
  patternCol: number;
  matchTypeCol: number;
  maDoiTuongCol: number;
  tenDoiTuongCol: number;
  tkNoCol: number;
  tkCoCol: number;
  tkCombinedCol: number;
}

function detectRuleHeaderRow(rows: unknown[][]): DetectedColumns | null {
  const maxScan = Math.min(rows.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length < 2) continue;

    let patternCol = -1;
    let matchTypeCol = -1;
    let maDoiTuongCol = -1;
    let tenDoiTuongCol = -1;
    let tkNoCol = -1;
    let tkCoCol = -1;
    let tkCombinedCol = -1;

    row.forEach((cell, idx) => {
      const h = normalizeHeaderKey(cell);
      if (!h) return;

      if (
        patternCol === -1 &&
        (h.includes('tu khoa') ||
          h.includes('pattern') ||
          h.includes('mau nhan dien') ||
          h.includes('chuoi nhan dien') ||
          h.includes('keyword') ||
          h === 'stk')
      ) {
        patternCol = idx;
      } else if (
        matchTypeCol === -1 &&
        (h.includes('loai khop') ||
          h === 'loai' ||
          h.includes('match type') ||
          h === 'matchtype' ||
          h.includes('kieu khop'))
      ) {
        matchTypeCol = idx;
      } else if (
        maDoiTuongCol === -1 &&
        (h.includes('ma doi tuong') ||
          h.includes('ma dt') ||
          h === 'madt' ||
          h.includes('ma kh') ||
          h.includes('ma ncc') ||
          h.includes('partner code'))
      ) {
        maDoiTuongCol = idx;
      } else if (
        tenDoiTuongCol === -1 &&
        (h.includes('ten doi tuong') ||
          h.includes('ten dt') ||
          h.includes('ten kh') ||
          h.includes('ten ncc') ||
          h.includes('partner name'))
      ) {
        tenDoiTuongCol = idx;
      } else if (
        (h.includes('tk no') && h.includes('co')) ||
        h === 'tk no co goi y' ||
        h === 'tk no co'
      ) {
        if (tkCombinedCol === -1) tkCombinedCol = idx;
      } else if (
        tkNoCol === -1 &&
        (h.includes('tk no') || h.includes('tai khoan no') || h === 'tkno' || h === 'no goi y')
      ) {
        tkNoCol = idx;
      } else if (
        tkCoCol === -1 &&
        (h.includes('tk co') || h.includes('tai khoan co') || h === 'tkco' || h === 'co goi y')
      ) {
        tkCoCol = idx;
      }
    });

    if (patternCol !== -1 && (maDoiTuongCol !== -1 || tenDoiTuongCol !== -1)) {
      return {
        headerRowIndex: r,
        patternCol,
        matchTypeCol,
        maDoiTuongCol,
        tenDoiTuongCol,
        tkNoCol,
        tkCoCol,
        tkCombinedCol,
      };
    }
  }
  return null;
}

function pickRulesSheetName(sheetNames: string[]): string {
  if (sheetNames.length === 0) return '';
  const preferred = sheetNames.find((name) => {
    const norm = normalizeHeaderKey(name);
    return norm.includes('quy tac') || norm.includes('quytac') || norm.includes('rule');
  });
  if (preferred) return preferred;

  const nonGuide = sheetNames.find((name) => {
    const norm = normalizeHeaderKey(name);
    return !norm.includes('huong dan') && !norm.includes('huongdan') && !norm.includes('guide');
  });
  return nonGuide || sheetNames[0];
}

/**
 * Đọc và kiểm tra file Excel/CSV Quy tắc tự học trước khi nhập vào IndexedDB hoặc Firebase.
 */
export async function parseMappingRulesExcelFile(
  file: File,
  options: {
    company: Company | null;
    partners: Partner[];
    existingRules: MappingRule[];
  }
): Promise<ParsedRulesExcelResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    raw: false,
    cellDates: false,
  });

  if (workbook.SheetNames.length === 0) {
    throw new Error('File Excel không có sheet dữ liệu nào.');
  }

  const sheetName = pickRulesSheetName(workbook.SheetNames);
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (rows.length === 0) {
    throw new Error(`Sheet "${sheetName}" không có dữ liệu.`);
  }

  const cols = detectRuleHeaderRow(rows);
  if (!cols) {
    throw new Error(
      'Không tìm thấy dòng tiêu đề hợp lệ (cần ít nhất 2 cột "Từ khóa / STK" và "Mã đối tượng"). Hãy xuất file mẫu để xem đúng cấu trúc cột.'
    );
  }

  // Partner lookup maps for leading-zero restoration & name fallback
  const partnerByCode = new Map<string, Partner>();
  const partnerByExactName = new Map<string, Partner | 'AMBIGUOUS'>();
  for (const p of options.partners) {
    const codeKey = p.maDoiTuong.trim().toUpperCase();
    if (codeKey) partnerByCode.set(codeKey, p);

    const nameKey = removeDiacritics(p.tenDoiTuong).toUpperCase().replace(/\s+/g, ' ').trim();
    if (nameKey) {
      if (partnerByExactName.has(nameKey)) {
        partnerByExactName.set(nameKey, 'AMBIGUOUS');
      } else {
        partnerByExactName.set(nameKey, p);
      }
    }
  }

  const existingPatternSet = new Set(
    options.existingRules.map((r) => r.pattern.trim().toUpperCase())
  );

  const dedupedByPattern = new Map<string, Omit<MappingRuleInput, 'companyId'>>();
  const skippedRows: SkippedRuleRow[] = [];
  const unmatchedCodeSet = new Set<string>();
  let totalDataRows = 0;
  let duplicateInFileCount = 0;
  let restoredLeadingZeroCount = 0;

  for (let r = cols.headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    // Skip completely empty rows
    const hasAnyValue = row.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    totalDataRows++;
    const excelRowNum = r + 1;

    const rawPattern = String(row[cols.patternCol] ?? '')
      .replace(/^['"`]+/, '')
      .trim();
    const rawMatchType =
      cols.matchTypeCol !== -1 ? String(row[cols.matchTypeCol] ?? '').trim() : '';
    let maDoiTuong =
      cols.maDoiTuongCol !== -1
        ? cleanCodeString(row[cols.maDoiTuongCol]).replace(/^['"`]+/, '').trim()
        : '';
    const rawTenDoiTuong =
      cols.tenDoiTuongCol !== -1 ? String(row[cols.tenDoiTuongCol] ?? '').trim() : '';

    // Resolve partner code from exact partner name if Mã đối tượng was left blank
    if (!maDoiTuong && rawTenDoiTuong) {
      const nameKey = removeDiacritics(rawTenDoiTuong).toUpperCase().replace(/\s+/g, ' ').trim();
      const matched = partnerByExactName.get(nameKey);
      if (matched && matched !== 'AMBIGUOUS') {
        maDoiTuong = matched.maDoiTuong;
      }
    }

    // Restore leading '0' stripped by Excel on Vietnamese 10-digit MST codes when matching catalog
    if (maDoiTuong && !partnerByCode.has(maDoiTuong.toUpperCase())) {
      const zeroPrefixed = `0${maDoiTuong}`;
      if (
        /^\d{9}(?:-\d{3})?$/.test(maDoiTuong) &&
        partnerByCode.has(zeroPrefixed.toUpperCase())
      ) {
        maDoiTuong = partnerByCode.get(zeroPrefixed.toUpperCase())!.maDoiTuong;
        restoredLeadingZeroCount++;
      }
    }

    if (!rawPattern) {
      skippedRows.push({
        rowNumber: excelRowNum,
        pattern: '',
        maDoiTuong,
        reason: 'Thiếu Từ khóa / STK nhận diện.',
      });
      continue;
    }

    if (!maDoiTuong) {
      skippedRows.push({
        rowNumber: excelRowNum,
        pattern: rawPattern,
        maDoiTuong: '',
        reason: 'Thiếu Mã đối tượng.',
      });
      continue;
    }

    const matchType = parseMatchTypeCell(rawMatchType);
    const cleanPattern =
      matchType === 'COUNTERPARTY_STK'
        ? cleanCodeString(rawPattern).toUpperCase()
        : removeDiacritics(rawPattern).replace(/\s+/g, ' ').trim().toUpperCase();

    if (matchType === 'KEYWORD') {
      const check = validateKeywordRulePattern(
        cleanPattern,
        options.company?.tenVietTat,
        options.company?.tenCongTy
      );
      if (!check.valid) {
        skippedRows.push({
          rowNumber: excelRowNum,
          pattern: cleanPattern,
          maDoiTuong,
          reason: check.reason || 'Từ khóa không hợp lệ.',
        });
        continue;
      }
    } else if (cleanPattern.replace(/[^A-Z0-9]/g, '').length < 4) {
      skippedRows.push({
        rowNumber: excelRowNum,
        pattern: cleanPattern,
        maDoiTuong,
        reason: 'Số tài khoản đối ứng quá ngắn (tối thiểu 4 ký tự).',
      });
      continue;
    }

    let tkNoGoiY = cols.tkNoCol !== -1 ? parseAccountCode(row[cols.tkNoCol]) : '';
    let tkCoGoiY = cols.tkCoCol !== -1 ? parseAccountCode(row[cols.tkCoCol]) : '';
    if (!tkNoGoiY && !tkCoGoiY && cols.tkCombinedCol !== -1) {
      const combined = parseCombinedAccounts(row[cols.tkCombinedCol]);
      tkNoGoiY = combined.tkNo;
      tkCoGoiY = combined.tkCo;
    }

    if (dedupedByPattern.has(cleanPattern)) {
      duplicateInFileCount++;
    }

    if (options.partners.length > 0 && !partnerByCode.has(maDoiTuong.toUpperCase())) {
      unmatchedCodeSet.add(maDoiTuong);
    }

    dedupedByPattern.set(cleanPattern, {
      pattern: cleanPattern,
      matchType,
      maDoiTuong,
      tkNoGoiY,
      tkCoGoiY,
    });
  }

  const validItems = Array.from(dedupedByPattern.values());
  let newCount = 0;
  let updateCount = 0;
  for (const item of validItems) {
    if (existingPatternSet.has(item.pattern.toUpperCase())) {
      updateCount++;
    } else {
      newCount++;
    }
  }

  return {
    fileName: file.name,
    sheetName,
    totalDataRows,
    validItems,
    newCount,
    updateCount,
    duplicateInFileCount,
    restoredLeadingZeroCount,
    unmatchedPartnerCodes: Array.from(unmatchedCodeSet),
    skippedRows,
  };
}
