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

export interface RawSheetData {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  rows: unknown[][];
}

export async function readExcelOrCsvFile(
  file: File,
  preferredSheet?: string
): Promise<RawSheetData> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    raw: true,
    cellDates: true,
  });
  const sheetNames = workbook.SheetNames;
  const selectedSheet =
    preferredSheet && sheetNames.includes(preferredSheet) ? preferredSheet : sheetNames[0];
  const sheet = workbook.Sheets[selectedSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  return {
    fileName: file.name,
    sheetNames,
    selectedSheet,
    rows,
  };
}

export type InvoiceField =
  | 'mst'
  | 'tenDoiTuong'
  | 'soHoaDon'
  | 'ngayHoaDon'
  | 'tongTien'
  | 'loai';

export interface InvoiceDetectionResult {
  headerRowIndex: number;
  columnMap: Partial<Record<InvoiceField, number>>;
}

const INVOICE_ALIASES: Record<InvoiceField, string[]> = {
  mst: [
    'mst',
    'ma so thue',
    'ma_so_thue',
    'mst_dt',
    'mst nguoi ban',
    'mst nguoi mua',
    'mst doi tac',
    'tax code',
  ],
  tenDoiTuong: [
    'ten doi tuong',
    'ten_dt',
    'ten don vi',
    'ten khach hang',
    'ten nha cung cap',
    'ten nguoi ban',
    'ten nguoi mua',
    'don vi',
    'khach hang',
    'nha cung cap',
  ],
  soHoaDon: [
    'so hoa don',
    'so_hd',
    'so hd',
    'so chung tu',
    'so_ct',
    'invoice no',
    'so hdon',
  ],
  ngayHoaDon: [
    'ngay hoa don',
    'ngay_hd',
    'ngay hd',
    'ngay lap',
    'ngay chung tu',
    'ngay_ct',
    'invoice date',
    'ngay',
  ],
  tongTien: [
    'tong tien thanh toan',
    'tong thanh toan',
    'tong_tien',
    'tong_tt',
    'tong tien',
    'so_tien',
    'thanh tien',
    'so tien',
    'cong tien thanh toan',
    'total amount',
  ],
  loai: ['loai', 'loai_hd', 'loai_ct', 'loai hoa don', 'phan loai', 'chieu', 'mua/ban', 'type'],
};

export function detectInvoiceColumns(rows: unknown[][]): InvoiceDetectionResult {
  const maxScan = Math.min(rows.length, 20);
  let bestRow = 0;
  let bestMap: Partial<Record<InvoiceField, number>> = {};
  let bestScore = -1;

  const fields: InvoiceField[] = [
    'mst',
    'tenDoiTuong',
    'soHoaDon',
    'ngayHoaDon',
    'tongTien',
    'loai',
  ];

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.filter((c) => normalizeHeader(c)).length < 3) continue;

    const map: Partial<Record<InvoiceField, number>> = {};
    const used = new Set<number>();
    let score = 0;

    for (const field of fields) {
      let bestC = -1;
      let bestS = 0;
      for (let c = 0; c < row.length; c++) {
        if (used.has(c)) continue;
        const cell = normalizeHeader(row[c]);
        if (!cell) continue;
        for (const alias of INVOICE_ALIASES[field]) {
          let s = 0;
          if (cell === alias) s = 100;
          else if (alias.length >= 4 && cell.includes(alias)) s = 80;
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

    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
      bestMap = map;
    }
  }

  return { headerRowIndex: bestRow, columnMap: bestMap };
}

export function extractInvoicesFromRows(
  rows: unknown[][],
  headerRowIndex: number,
  columnMap: Partial<Record<InvoiceField, number>>,
  defaultDirection: InvoiceDirection = 'BAN_RA'
): InvoiceRecord[] {
  const result: InvoiceRecord[] = [];
  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    if (isSkippableStatementRow(row)) continue;

    const tongTien =
      columnMap.tongTien !== undefined ? Math.abs(parseBankAmount(row[columnMap.tongTien])) : 0;
    const soHoaDon =
      columnMap.soHoaDon !== undefined ? cleanCodeString(row[columnMap.soHoaDon]) : '';
    const mst = columnMap.mst !== undefined ? cleanCodeString(row[columnMap.mst]) : '';
    const tenDoiTuong =
      columnMap.tenDoiTuong !== undefined ? String(row[columnMap.tenDoiTuong] ?? '').trim() : '';

    if (tongTien <= 0 && !soHoaDon && !tenDoiTuong) continue;
    if (tongTien <= 0) continue;

    const dateRes =
      columnMap.ngayHoaDon !== undefined
        ? parseFlexibleDate(row[columnMap.ngayHoaDon])
        : { display: '', timestamp: 0, valid: false };

    let loai: InvoiceDirection = defaultDirection;
    if (columnMap.loai !== undefined) {
      const rawLoai = removeDiacritics(row[columnMap.loai]).toUpperCase().trim();
      if (
        rawLoai.includes('MUA') ||
        rawLoai.includes('VAO') ||
        rawLoai.includes('NCC') ||
        rawLoai.includes('IN') ||
        rawLoai.includes('CHI')
      ) {
        loai = 'MUA_VAO';
      } else if (
        rawLoai.includes('BAN') ||
        rawLoai.includes('RA') ||
        rawLoai.includes('KH') ||
        rawLoai.includes('OUT') ||
        rawLoai.includes('THU')
      ) {
        loai = 'BAN_RA';
      }
    }

    result.push({
      id: generateId(),
      mst,
      tenDoiTuong,
      soHoaDon,
      ngayHoaDon: dateRes.display,
      ngayTimestamp: dateRes.timestamp,
      tongTien: Math.round(tongTien),
      loai,
    });
  }
  return result;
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
