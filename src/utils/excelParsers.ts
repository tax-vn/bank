import * as XLSX from 'xlsx';
import type {
  InvoiceDirection,
  InvoiceRecord,
  ParsedStatementRow,
  PartnerType,
} from '../types';
import {
  isSkippableStatementRow,
  normalizeHeader,
  parseBankAmount,
  type StandardStatementField,
} from './bankStatementDetector';
import { cleanCodeString, parseFlexibleDate, removeDiacritics } from './normalizeVN';
import { generateId } from '../services/storage/db';

import { normalizeInvoiceNo } from './invoiceExtractor';

export interface RawSheetData {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  rows: unknown[][];
  sheetsByName?: Record<string, unknown[][]>;
}

export type SheetPreferenceHint = InvoiceDirection | string;

function pickPreferredSheetName(sheetNames: string[], hint?: SheetPreferenceHint): string {
  if (sheetNames.length === 0) return '';
  if (!hint) return sheetNames[0];
  if (sheetNames.includes(hint)) return hint;

  if (hint === 'MUA_VAO') {
    const buyMatchers = ['MUA', 'DAU VAO', 'DAUVAO', 'VAO', 'NCC', 'PURCHASE', 'INPUT', 'BUY'];
    for (const kw of buyMatchers) {
      const found = sheetNames.find((name) =>
        removeDiacritics(name).toUpperCase().includes(kw)
      );
      if (found) return found;
    }
  } else if (hint === 'BAN_RA') {
    const sellMatchers = ['BAN', 'DAU RA', 'DAURA', 'RA', 'KHACH', 'SALE', 'OUTPUT', 'SELL'];
    for (const kw of sellMatchers) {
      const found = sheetNames.find((name) =>
        removeDiacritics(name).toUpperCase().includes(kw)
      );
      if (found) return found;
    }
  }

  return sheetNames[0];
}

export function switchRawSheet(data: RawSheetData, nextSheetName: string): RawSheetData {
  if (!data.sheetsByName || !data.sheetsByName[nextSheetName]) {
    return data;
  }
  return {
    ...data,
    selectedSheet: nextSheetName,
    rows: data.sheetsByName[nextSheetName],
  };
}

export async function readExcelOrCsvFile(
  file: File,
  preferredSheetOrHint?: SheetPreferenceHint
): Promise<RawSheetData> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    raw: true,
    cellDates: true,
  });
  const sheetNames = workbook.SheetNames;
  const sheetsByName: Record<string, unknown[][]> = {};
  for (const name of sheetNames) {
    const sheet = workbook.Sheets[name];
    sheetsByName[name] = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: true,
    });
  }

  const selectedSheet = pickPreferredSheetName(sheetNames, preferredSheetOrHint);
  const rows = sheetsByName[selectedSheet] ?? [];

  return {
    fileName: file.name,
    sheetNames,
    selectedSheet,
    rows,
    sheetsByName,
  };
}

export type InvoiceField =
  | 'mst'
  | 'tenDoiTuong'
  | 'soHoaDon'
  | 'kyHieu'
  | 'ngayHoaDon'
  | 'tongTien'
  | 'tienChuaThue'
  | 'tienThueGtgt'
  | 'trangThai';

export type InvoiceAmountMode = 'TOTAL_COLUMN' | 'SUM_NET_AND_VAT';

export interface InvoiceMappingConfig {
  headerRowIndex: number;
  columnMap: Partial<Record<InvoiceField, number>>;
  amountMode: InvoiceAmountMode;
}

export interface InvoiceDetectionResult extends InvoiceMappingConfig {
  confidence: number;
}

export interface InvoiceExtractionResult {
  invoices: InvoiceRecord[];
  excludedCancelledCount: number;
  excludedSummaryRowsCount: number;
}

interface AliasRule {
  pattern: string;
  exactScore: number;
  includesScore: number;
  avoidIfIncludes?: string[];
}

function getInvoiceAliasRules(direction: InvoiceDirection): Record<InvoiceField, AliasRule[]> {
  const isBuy = direction === 'MUA_VAO';
  const oppositePartyTokens = isBuy
    ? ['nguoi mua', 'ben mua', 'don vi mua', 'khach hang', 'mst kh', 'ten kh']
    : ['nguoi ban', 'ben ban', 'don vi ban', 'nha cung cap', 'mst ncc', 'ten ncc'];

  return {
    mst: isBuy
      ? [
          { pattern: 'mst nguoi ban', exactScore: 130, includesScore: 120 },
          { pattern: 'ma so thue nguoi ban', exactScore: 130, includesScore: 120 },
          { pattern: 'mst ben ban', exactScore: 130, includesScore: 118 },
          { pattern: 'ma so thue ben ban', exactScore: 130, includesScore: 118 },
          { pattern: 'mst don vi ban', exactScore: 128, includesScore: 116 },
          { pattern: 'ma so thue don vi ban', exactScore: 128, includesScore: 116 },
          { pattern: 'mst nha cung cap', exactScore: 126, includesScore: 115 },
          { pattern: 'ma so thue nha cung cap', exactScore: 126, includesScore: 115 },
          { pattern: 'mst ncc', exactScore: 125, includesScore: 115 },
          { pattern: 'ma so thue ncc', exactScore: 125, includesScore: 115 },
          {
            pattern: 'ma so thue',
            exactScore: 100,
            includesScore: 86,
            avoidIfIncludes: oppositePartyTokens,
          },
          {
            pattern: 'mst',
            exactScore: 100,
            includesScore: 82,
            avoidIfIncludes: oppositePartyTokens,
          },
          { pattern: 'ma_so_thue', exactScore: 98, includesScore: 84 },
          { pattern: 'mst_dt', exactScore: 98, includesScore: 84 },
          { pattern: 'mst doi tac', exactScore: 98, includesScore: 88 },
          { pattern: 'tax code', exactScore: 95, includesScore: 84 },
        ]
      : [
          { pattern: 'mst nguoi mua', exactScore: 130, includesScore: 120 },
          { pattern: 'ma so thue nguoi mua', exactScore: 130, includesScore: 120 },
          { pattern: 'mst ben mua', exactScore: 130, includesScore: 118 },
          { pattern: 'ma so thue ben mua', exactScore: 130, includesScore: 118 },
          { pattern: 'mst don vi mua', exactScore: 128, includesScore: 116 },
          { pattern: 'ma so thue don vi mua', exactScore: 128, includesScore: 116 },
          { pattern: 'mst khach hang', exactScore: 126, includesScore: 115 },
          { pattern: 'ma so thue khach hang', exactScore: 126, includesScore: 115 },
          { pattern: 'mst kh', exactScore: 125, includesScore: 115 },
          { pattern: 'ma so thue kh', exactScore: 125, includesScore: 115 },
          {
            pattern: 'ma so thue',
            exactScore: 100,
            includesScore: 86,
            avoidIfIncludes: oppositePartyTokens,
          },
          {
            pattern: 'mst',
            exactScore: 100,
            includesScore: 82,
            avoidIfIncludes: oppositePartyTokens,
          },
          { pattern: 'ma_so_thue', exactScore: 98, includesScore: 84 },
          { pattern: 'mst_dt', exactScore: 98, includesScore: 84 },
          { pattern: 'mst doi tac', exactScore: 98, includesScore: 88 },
          { pattern: 'tax code', exactScore: 95, includesScore: 84 },
        ],
    tenDoiTuong: isBuy
      ? [
          { pattern: 'ten nguoi ban', exactScore: 130, includesScore: 120 },
          { pattern: 'ten don vi ban', exactScore: 128, includesScore: 118 },
          { pattern: 'ten ben ban', exactScore: 126, includesScore: 116 },
          { pattern: 'ten nha cung cap', exactScore: 126, includesScore: 116 },
          { pattern: 'ten ncc', exactScore: 124, includesScore: 114 },
          { pattern: 'nguoi ban', exactScore: 110, includesScore: 96, avoidIfIncludes: ['mst', 'ma so thue', 'dia chi'] },
          { pattern: 'nha cung cap', exactScore: 108, includesScore: 94, avoidIfIncludes: ['mst', 'ma so thue', 'ma ncc'] },
          {
            pattern: 'ten doi tuong',
            exactScore: 100,
            includesScore: 88,
            avoidIfIncludes: oppositePartyTokens,
          },
          { pattern: 'ten_dt', exactScore: 98, includesScore: 84 },
          {
            pattern: 'ten don vi',
            exactScore: 96,
            includesScore: 84,
            avoidIfIncludes: oppositePartyTokens,
          },
        ]
      : [
          { pattern: 'ten nguoi mua', exactScore: 130, includesScore: 120 },
          { pattern: 'ten don vi mua', exactScore: 128, includesScore: 118 },
          { pattern: 'ten ben mua', exactScore: 126, includesScore: 116 },
          { pattern: 'ten khach hang', exactScore: 126, includesScore: 116 },
          { pattern: 'ten kh', exactScore: 124, includesScore: 114 },
          { pattern: 'nguoi mua', exactScore: 110, includesScore: 96, avoidIfIncludes: ['mst', 'ma so thue', 'dia chi'] },
          { pattern: 'khach hang', exactScore: 108, includesScore: 94, avoidIfIncludes: ['mst', 'ma so thue', 'ma kh'] },
          {
            pattern: 'ten doi tuong',
            exactScore: 100,
            includesScore: 88,
            avoidIfIncludes: oppositePartyTokens,
          },
          { pattern: 'ten_dt', exactScore: 98, includesScore: 84 },
          {
            pattern: 'ten don vi',
            exactScore: 96,
            includesScore: 84,
            avoidIfIncludes: oppositePartyTokens,
          },
        ],
    soHoaDon: [
      { pattern: 'so hoa don', exactScore: 125, includesScore: 110, avoidIfIncludes: ['ky hieu', 'mau so'] },
      { pattern: 'so hd', exactScore: 120, includesScore: 102, avoidIfIncludes: ['ky hieu', 'mau so'] },
      { pattern: 'so_hd', exactScore: 120, includesScore: 102 },
      { pattern: 'so hdon', exactScore: 118, includesScore: 102 },
      { pattern: 'invoice no', exactScore: 118, includesScore: 102 },
      { pattern: 'invoice number', exactScore: 118, includesScore: 102 },
      { pattern: 'so chung tu', exactScore: 96, includesScore: 84 },
      { pattern: 'so_ct', exactScore: 94, includesScore: 82 },
    ],
    kyHieu: [
      { pattern: 'ky hieu hoa don', exactScore: 125, includesScore: 112 },
      { pattern: 'ky hieu hd', exactScore: 122, includesScore: 110 },
      { pattern: 'mau so ky hieu', exactScore: 120, includesScore: 108 },
      { pattern: 'mau so - ky hieu', exactScore: 120, includesScore: 108 },
      { pattern: 'ky hieu mau so', exactScore: 118, includesScore: 105 },
      { pattern: 'ky hieu', exactScore: 112, includesScore: 98, avoidIfIncludes: ['ngay', 'so hoa don'] },
      { pattern: 'serial', exactScore: 96, includesScore: 84 },
    ],
    ngayHoaDon: [
      { pattern: 'ngay hoa don', exactScore: 125, includesScore: 112 },
      { pattern: 'ngay lap hoa don', exactScore: 125, includesScore: 112 },
      { pattern: 'ngay lap', exactScore: 120, includesScore: 106 },
      { pattern: 'ngay phat hanh', exactScore: 120, includesScore: 106 },
      { pattern: 'ngay hd', exactScore: 118, includesScore: 104 },
      { pattern: 'ngay_hd', exactScore: 118, includesScore: 104 },
      { pattern: 'invoice date', exactScore: 115, includesScore: 102 },
      { pattern: 'ngay chung tu', exactScore: 98, includesScore: 86 },
      { pattern: 'ngay_ct', exactScore: 96, includesScore: 84 },
      { pattern: 'ngay', exactScore: 88, includesScore: 0 },
    ],
    tongTien: [
      { pattern: 'tong tien thanh toan', exactScore: 132, includesScore: 122 },
      { pattern: 'tong cong tien thanh toan', exactScore: 132, includesScore: 122 },
      { pattern: 'tong thanh toan', exactScore: 126, includesScore: 114 },
      { pattern: 'thanh tien sau thue', exactScore: 126, includesScore: 114 },
      { pattern: 'so tien thanh toan', exactScore: 124, includesScore: 112 },
      { pattern: 'cong tien thanh toan', exactScore: 124, includesScore: 112 },
      { pattern: 'tong cong thanh toan', exactScore: 122, includesScore: 110 },
      {
        pattern: 'tong tien',
        exactScore: 112,
        includesScore: 96,
        avoidIfIncludes: ['chua thue', 'truoc thue', 'thue gtgt', 'tien thue', 'chiet khau'],
      },
      { pattern: 'tong_tt', exactScore: 110, includesScore: 96 },
      { pattern: 'tong_tien', exactScore: 108, includesScore: 94 },
      { pattern: 'total amount', exactScore: 108, includesScore: 96 },
      {
        pattern: 'so tien',
        exactScore: 92,
        includesScore: 82,
        avoidIfIncludes: ['chua thue', 'truoc thue', 'thue'],
      },
    ],
    tienChuaThue: [
      { pattern: 'tong tien chua thue', exactScore: 128, includesScore: 116 },
      { pattern: 'tien hang chua thue', exactScore: 128, includesScore: 116 },
      { pattern: 'doanh so mua chua thue', exactScore: 128, includesScore: 116 },
      { pattern: 'doanh so ban chua thue', exactScore: 128, includesScore: 116 },
      { pattern: 'doanh so chua thue', exactScore: 126, includesScore: 114 },
      { pattern: 'gia tri chua thue', exactScore: 124, includesScore: 112 },
      { pattern: 'thanh tien chua thue', exactScore: 124, includesScore: 112 },
      { pattern: 'tien chua thue', exactScore: 120, includesScore: 108 },
      { pattern: 'tong tien truoc thue', exactScore: 120, includesScore: 108 },
      { pattern: 'cong tien hang', exactScore: 114, includesScore: 100 },
      { pattern: 'tien hang', exactScore: 102, includesScore: 88, avoidIfIncludes: ['thue', 'thanh toan'] },
    ],
    tienThueGtgt: [
      { pattern: 'tong tien thue', exactScore: 128, includesScore: 116 },
      { pattern: 'tien thue gtgt', exactScore: 128, includesScore: 116 },
      { pattern: 'thue gtgt', exactScore: 122, includesScore: 108, avoidIfIncludes: ['thue suat', 'ma so thue', 'chua thue'] },
      { pattern: 'tien thue', exactScore: 116, includesScore: 102, avoidIfIncludes: ['chua thue', 'truoc thue', 'sau thue', 'thue suat'] },
      { pattern: 'vat', exactScore: 100, includesScore: 84, avoidIfIncludes: ['rate', 'suat'] },
    ],
    trangThai: [
      { pattern: 'trang thai hoa don', exactScore: 128, includesScore: 118 },
      { pattern: 'tinh trang hoa don', exactScore: 126, includesScore: 116 },
      { pattern: 'trang thai', exactScore: 118, includesScore: 104, avoidIfIncludes: ['ky', 'cqt', 'co quan thue'] },
      { pattern: 'tinh trang', exactScore: 114, includesScore: 100 },
      { pattern: 'status', exactScore: 106, includesScore: 90 },
    ],
  };
}

const INVOICE_FIELDS_ORDER: InvoiceField[] = [
  'mst',
  'tenDoiTuong',
  'soHoaDon',
  'kyHieu',
  'ngayHoaDon',
  'tongTien',
  'tienChuaThue',
  'tienThueGtgt',
  'trangThai',
];

function scoreRowAsInvoiceHeader(
  row: unknown[],
  aliasRules: Record<InvoiceField, AliasRule[]>
): { map: Partial<Record<InvoiceField, number>>; score: number } {
  const map: Partial<Record<InvoiceField, number>> = {};
  const used = new Set<number>();
  let score = 0;

  for (const field of INVOICE_FIELDS_ORDER) {
    let bestC = -1;
    let bestS = 0;

    for (let c = 0; c < row.length; c++) {
      if (used.has(c)) continue;
      const cell = normalizeHeader(row[c]);
      if (!cell) continue;

      for (const rule of aliasRules[field]) {
        if (
          rule.avoidIfIncludes &&
          rule.avoidIfIncludes.some((bad) => cell.includes(bad))
        ) {
          continue;
        }
        let s = 0;
        if (cell === rule.pattern) {
          s = rule.exactScore;
        } else if (rule.includesScore > 0 && rule.pattern.length >= 3 && cell.includes(rule.pattern)) {
          s = rule.includesScore;
        }
        if (s > bestS) {
          bestS = s;
          bestC = c;
        }
      }
    }

    if (bestC !== -1 && bestS >= 80) {
      map[field] = bestC;
      used.add(bestC);
      score += bestS;
    }
  }

  return { map, score };
}

export function detectInvoiceColumnsAtRow(
  rows: unknown[][],
  headerRowIndex: number,
  direction: InvoiceDirection = 'BAN_RA'
): InvoiceDetectionResult {
  const aliasRules = getInvoiceAliasRules(direction);
  const row = rows[headerRowIndex] ?? [];
  const { map, score } = scoreRowAsInvoiceHeader(row, aliasRules);
  const amountMode: InvoiceAmountMode =
    map.tongTien !== undefined
      ? 'TOTAL_COLUMN'
      : map.tienChuaThue !== undefined
      ? 'SUM_NET_AND_VAT'
      : 'TOTAL_COLUMN';

  const coreHits = [
    map.mst !== undefined,
    map.tenDoiTuong !== undefined,
    map.soHoaDon !== undefined,
    map.tongTien !== undefined || map.tienChuaThue !== undefined,
  ].filter(Boolean).length;

  return {
    headerRowIndex,
    columnMap: map,
    amountMode,
    confidence: Math.min(100, Math.round((coreHits / 4) * 80 + (score > 0 ? 20 : 0))),
  };
}

export function detectInvoiceColumns(
  rows: unknown[][],
  direction: InvoiceDirection = 'BAN_RA'
): InvoiceDetectionResult {
  const maxScan = Math.min(rows.length, 15);
  const aliasRules = getInvoiceAliasRules(direction);
  let bestRow = 0;
  let bestMap: Partial<Record<InvoiceField, number>> = {};
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.filter((c) => normalizeHeader(c)).length < 3) continue;

    const { map, score } = scoreRowAsInvoiceHeader(row, aliasRules);
    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
      bestMap = map;
    }
  }

  const amountMode: InvoiceAmountMode =
    bestMap.tongTien !== undefined
      ? 'TOTAL_COLUMN'
      : bestMap.tienChuaThue !== undefined
      ? 'SUM_NET_AND_VAT'
      : 'TOTAL_COLUMN';

  const coreHits = [
    bestMap.mst !== undefined,
    bestMap.tenDoiTuong !== undefined,
    bestMap.soHoaDon !== undefined,
    bestMap.tongTien !== undefined || bestMap.tienChuaThue !== undefined,
  ].filter(Boolean).length;

  return {
    headerRowIndex: bestRow,
    columnMap: bestMap,
    amountMode,
    confidence: bestScore > 0 ? Math.min(100, Math.round((coreHits / 4) * 80 + 20)) : 0,
  };
}

function isInvoiceSummaryOrJunkRow(row: unknown[], tenDoiTuong: string, soHoaDonRaw: string): boolean {
  if (isSkippableStatementRow(row)) return true;

  const nonEmpty = row
    .map((c) => String(c ?? '').trim())
    .filter((s) => s.length > 0);
  if (nonEmpty.length === 0) return true;

  // Bỏ qua dòng đánh số thứ tự cột kiểu (1) | (2) | (3) hoặc 1 | 2 | 3 | 4
  if (
    nonEmpty.length >= 3 &&
    nonEmpty.slice(0, 5).every((s) => /^\(?\d{1,2}\)?$/.test(s))
  ) {
    return true;
  }

  const summaryPatterns = [
    /^tong\s*cong\b/,
    /^tong\s*tien\b/,
    /^tong\s*so\b/,
    /^tong\b/,
    /^cong\s*nhom\b/,
    /^cong\s*tien\b/,
    /^cong\b/,
    /^total\b/,
    /^subtotal\b/,
    /^grand\s*total\b/,
  ];

  const probeTexts = [
    tenDoiTuong,
    soHoaDonRaw,
    ...nonEmpty.slice(0, 4),
  ]
    .map((t) => removeDiacritics(t).toLowerCase().replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  for (const text of probeTexts) {
    if (summaryPatterns.some((re) => re.test(text))) {
      return true;
    }
  }

  return false;
}

export function isCancelledOrReplacedInvoiceStatus(rawStatus: unknown): boolean {
  const s = removeDiacritics(String(rawStatus ?? ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return false;

  // Chú ý: "Hóa đơn thay thế" là hóa đơn mới hợp lệ; chỉ loại bỏ "Đã bị thay thế" / "Bị thay thế" / "Đã bị hủy" / "Xóa bỏ"
  if (
    s.includes('da bi huy') ||
    s.includes('bi huy') ||
    s.includes('da huy') ||
    s.includes('huy bo') ||
    s.includes('huy hoa don') ||
    /\bhuy\b/.test(s) ||
    s.includes('da bi thay the') ||
    s.includes('bi thay the') ||
    s.includes('xoa bo') ||
    s.includes('da xoa') ||
    s.includes('cancelled') ||
    s.includes('canceled') ||
    s.includes('voided')
  ) {
    return true;
  }

  return false;
}

export function extractInvoicesDetailed(
  rows: unknown[][],
  config: InvoiceMappingConfig,
  direction: InvoiceDirection
): InvoiceExtractionResult {
  const { headerRowIndex, columnMap, amountMode } = config;
  const invoices: InvoiceRecord[] = [];
  let excludedCancelledCount = 0;
  let excludedSummaryRowsCount = 0;

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const rawSoHoaDon =
      columnMap.soHoaDon !== undefined ? cleanCodeString(row[columnMap.soHoaDon]) : '';
    const tenDoiTuong =
      columnMap.tenDoiTuong !== undefined ? String(row[columnMap.tenDoiTuong] ?? '').trim() : '';

    if (isInvoiceSummaryOrJunkRow(row, tenDoiTuong, rawSoHoaDon)) {
      excludedSummaryRowsCount++;
      continue;
    }

    if (
      columnMap.trangThai !== undefined &&
      isCancelledOrReplacedInvoiceStatus(row[columnMap.trangThai])
    ) {
      excludedCancelledCount++;
      continue;
    }

    let tongTien = 0;
    if (amountMode === 'SUM_NET_AND_VAT') {
      const net =
        columnMap.tienChuaThue !== undefined ? parseBankAmount(row[columnMap.tienChuaThue]) : 0;
      const vat =
        columnMap.tienThueGtgt !== undefined ? parseBankAmount(row[columnMap.tienThueGtgt]) : 0;
      tongTien = net + vat;
    } else {
      tongTien =
        columnMap.tongTien !== undefined ? parseBankAmount(row[columnMap.tongTien]) : 0;
    }

    const soHoaDon = normalizeInvoiceNo(rawSoHoaDon) || rawSoHoaDon;
    const mst = columnMap.mst !== undefined ? cleanCodeString(row[columnMap.mst]) : '';
    const kyHieu =
      columnMap.kyHieu !== undefined ? cleanCodeString(row[columnMap.kyHieu]) : undefined;

    if (tongTien <= 0) continue;
    if (!soHoaDon && !tenDoiTuong && !mst) continue;

    const dateRes =
      columnMap.ngayHoaDon !== undefined
        ? parseFlexibleDate(row[columnMap.ngayHoaDon])
        : { display: '', timestamp: 0, valid: false };

    invoices.push({
      id: generateId(),
      mst,
      tenDoiTuong,
      soHoaDon,
      kyHieu: kyHieu || undefined,
      ngayHoaDon: dateRes.display,
      ngayTimestamp: dateRes.timestamp,
      tongTien: Math.round(tongTien),
      loai: direction,
    });
  }

  return {
    invoices,
    excludedCancelledCount,
    excludedSummaryRowsCount,
  };
}

export function extractInvoicesFromRows(
  rows: unknown[][],
  headerRowIndex: number,
  columnMap: Partial<Record<InvoiceField, number>>,
  defaultDirection: InvoiceDirection = 'BAN_RA',
  amountMode: InvoiceAmountMode = 'TOTAL_COLUMN'
): InvoiceRecord[] {
  return extractInvoicesDetailed(
    rows,
    { headerRowIndex, columnMap, amountMode },
    defaultDirection
  ).invoices;
}

export function extractStatementRows(
  rows: unknown[][],
  headerRowIndex: number,
  columnMap: Partial<Record<StandardStatementField, number>>
): ParsedStatementRow[] {
  const result: ParsedStatementRow[] = [];
  let seq = 0;

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    if (isSkippableStatementRow(row)) continue;

    const dateRaw =
      columnMap.transactionDate !== undefined ? row[columnMap.transactionDate] : '';
    const dateRes = parseFlexibleDate(dateRaw);
    const description =
      columnMap.description !== undefined ? String(row[columnMap.description] ?? '').trim() : '';

    let debit = 0;
    let credit = 0;

    if (columnMap.debit !== undefined || columnMap.credit !== undefined) {
      debit =
        columnMap.debit !== undefined ? Math.abs(parseBankAmount(row[columnMap.debit])) : 0;
      credit =
        columnMap.credit !== undefined ? Math.abs(parseBankAmount(row[columnMap.credit])) : 0;
    } else if (columnMap.amount !== undefined) {
      const amt = parseBankAmount(row[columnMap.amount]);
      const dcRaw =
        columnMap.dcFlag !== undefined
          ? removeDiacritics(row[columnMap.dcFlag]).toUpperCase().trim()
          : '';
      if (dcRaw === 'C' || dcRaw === 'CR' || dcRaw === 'CO' || dcRaw === 'CREDIT' || dcRaw === '+') {
        credit = Math.abs(amt);
      } else if (
        dcRaw === 'D' ||
        dcRaw === 'DR' ||
        dcRaw === 'NO' ||
        dcRaw === 'DEBIT' ||
        dcRaw === '-'
      ) {
        debit = Math.abs(amt);
      } else if (amt >= 0) {
        credit = amt;
      } else {
        debit = Math.abs(amt);
      }
    }

    // Skip empty or non-transaction rows (no date AND no money)
    if (!dateRes.valid && debit === 0 && credit === 0) continue;
    if (debit === 0 && credit === 0 && !description) continue;

    seq++;
    const refNo = columnMap.refNo !== undefined ? cleanCodeString(row[columnMap.refNo]) : '';
    const balance =
      columnMap.balance !== undefined && String(row[columnMap.balance] ?? '').trim() !== ''
        ? parseBankAmount(row[columnMap.balance])
        : undefined;
    const counterpartyAccount =
      columnMap.counterpartyAccount !== undefined
        ? cleanCodeString(row[columnMap.counterpartyAccount])
        : '';
    const counterpartyName =
      columnMap.counterpartyName !== undefined
        ? String(row[columnMap.counterpartyName] ?? '').trim()
        : '';
    const counterpartyBank =
      columnMap.counterpartyBank !== undefined
        ? String(row[columnMap.counterpartyBank] ?? '').trim()
        : '';

    result.push({
      rowIndex: seq,
      transactionDate: dateRes.display || String(dateRaw ?? '').trim(),
      dateTimestamp: dateRes.timestamp,
      refNo,
      description,
      debit: Math.round(debit),
      credit: Math.round(credit),
      balance,
      counterpartyAccount,
      counterpartyName,
      counterpartyBank,
    });
  }

  return result;
}

export interface ParsedPartnerImport {
  maDoiTuong: string;
  mst: string;
  tenDoiTuong: string;
  loai: PartnerType;
  diaChi: string;
  dienThoai?: string;
  nhomKhNcc?: string;
}

export function parsePartnerListFromRows(rows: unknown[][]): ParsedPartnerImport[] {
  const maxScan = Math.min(rows.length, 15);
  let headerIdx = 0;
  let colMa = -1;
  let colTen = -1;
  let colMst = -1;
  let colLoai = -1;
  let colDiaChi = -1;
  let colDt = -1;
  let colNhom = -1;
  let bestHits = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    let cMa = -1,
      cTen = -1,
      cMst = -1,
      cLoai = -1,
      cDc = -1,
      cDt = -1,
      cNhom = -1;
    let hits = 0;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      const hCompact = h.replace(/[^a-z0-9]/g, '');
      if (!h) continue;
      if (
        cMa === -1 &&
        (h === 'ma doi tuong' ||
          h === 'ma dt' ||
          hCompact === 'madt' ||
          hCompact === 'madtkh' ||
          hCompact === 'madtncc' ||
          h === 'ma khach hang' ||
          h === 'ma nha cung cap' ||
          h === 'ma kh' ||
          h === 'ma ncc' ||
          h.includes('ma khach hang') ||
          h.includes('ma nha cung cap') ||
          h.includes('ma doi tuong'))
      ) {
        cMa = c;
        hits += 2;
      } else if (
        cTen === -1 &&
        (h === 'ten doi tuong' ||
          h === 'ten dt' ||
          hCompact === 'tendt' ||
          h === 'ten khach hang' ||
          h === 'ten nha cung cap' ||
          h.includes('ten khach hang') ||
          h.includes('ten nha cung cap') ||
          h.includes('ten doi tuong') ||
          h === 'ten don vi')
      ) {
        cTen = c;
        hits += 2;
      } else if (
        cMst === -1 &&
        (h === 'mst' || hCompact === 'masothue' || hCompact === 'mstdt' || h.includes('ma so thue'))
      ) {
        cMst = c;
        hits += 2;
      } else if (
        cLoai === -1 &&
        (h === 'loai' ||
          hCompact === 'loaidt' ||
          hCompact === 'tkcongno' ||
          h.includes('loai doi tuong') ||
          h.includes('la nha cung cap') ||
          h.includes('la khach hang'))
      ) {
        cLoai = c;
        hits += 1;
      } else if (cDc === -1 && (h.includes('dia chi') || hCompact === 'diachi')) {
        cDc = c;
        hits += 1;
      } else if (
        cDt === -1 &&
        (h.includes('dien thoai') || hCompact === 'dienthoai' || h.includes('sdt'))
      ) {
        cDt = c;
        hits += 1;
      } else if (cNhom === -1 && (h.includes('nhom') || hCompact === 'nhomdt')) {
        cNhom = c;
        hits += 1;
      }
    }

    if (hits > bestHits && cMa !== -1 && cTen !== -1) {
      bestHits = hits;
      headerIdx = r;
      colMa = cMa;
      colTen = cTen;
      colMst = cMst;
      colLoai = cLoai;
      colDiaChi = cDc;
      colDt = cDt;
      colNhom = cNhom;
    }
  }

  if (colMa === -1 || colTen === -1) {
    throw new Error(
      'Không tìm thấy cột "Mã đối tượng / Mã khách hàng / Mã nhà cung cấp" và "Tên đối tượng" trong file.'
    );
  }

  const results: ParsedPartnerImport[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const maDoiTuong = cleanCodeString(row[colMa]);
    const tenDoiTuong = String(row[colTen] ?? '').trim();
    if (!maDoiTuong || !tenDoiTuong) continue;

    const mst = colMst !== -1 ? cleanCodeString(row[colMst]) : '';
    const diaChi = colDiaChi !== -1 ? String(row[colDiaChi] ?? '').trim() : '';
    const dienThoai = colDt !== -1 ? cleanCodeString(row[colDt]) : '';
    const nhomKhNcc = colNhom !== -1 ? String(row[colNhom] ?? '').trim() : '';

    const codeHeader = normalizeHeader(rows[headerIdx]?.[colMa]);
    let loai: PartnerType = 'KH_NCC';
    if (colLoai !== -1) {
      const rawL = removeDiacritics(row[colLoai]).toUpperCase().trim();
      const loaiHeader = normalizeHeader(rows[headerIdx]?.[colLoai]);
      if (loaiHeader.includes('la nha cung cap')) {
        loai = rawL === 'CO' || rawL === 'TRUE' || rawL === '1' ? 'KH_NCC' : 'KH';
      } else if (loaiHeader.includes('la khach hang')) {
        loai = rawL === 'CO' || rawL === 'TRUE' || rawL === '1' ? 'KH_NCC' : 'NCC';
      } else if (rawL === 'KH' || rawL === 'KHACH HANG' || rawL.startsWith('131')) {
        loai = 'KH';
      } else if (rawL === 'NCC' || rawL === 'NHA CUNG CAP' || rawL.startsWith('331')) {
        loai = 'NCC';
      } else if (rawL.includes('KH') && rawL.includes('NCC')) {
        loai = 'KH_NCC';
      }
    } else if (codeHeader.includes('ma khach hang')) {
      loai = 'KH';
    } else if (codeHeader.includes('ma nha cung cap')) {
      loai = 'NCC';
    } else if (maDoiTuong.toUpperCase().startsWith('KH')) {
      loai = 'KH';
    } else if (maDoiTuong.toUpperCase().startsWith('NCC')) {
      loai = 'NCC';
    }

    results.push({
      maDoiTuong,
      mst,
      tenDoiTuong,
      loai,
      diaChi,
      dienThoai,
      nhomKhNcc,
    });
  }

  return results;
}
