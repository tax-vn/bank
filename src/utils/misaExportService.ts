import * as XLSX from 'xlsx';
import type {
  BankAccount,
  Company,
  MisaExportConfig,
  Partner,
  ReconciledRow,
  ValidationSummary,
} from '../types';
import { isOrganizationMst } from './normalizeVN';

export interface GeneratedWorkbookFile {
  fileName: string;
  blob: Blob;
}

export interface MisaExportResult {
  nextBaoCoNumber: number;
  nextBaoNoNumber: number;
  nextPhieuThuNumber: number;
  nextPhieuChiNumber: number;
  nextChuyenNoiBoNumber: number;
  baoCoCount: number;
  baoNoCount: number;
  phieuThuCount: number;
  phieuChiCount: number;
  chuyenNoiBoCount: number;
  newCustomerCount: number;
  newVendorCount: number;
  downloadedFiles: string[];
  generatedFiles: GeneratedWorkbookFile[];
}

export type ExportVoucherKind =
  | 'BAO_CO'
  | 'BAO_NO'
  | 'PHIEU_THU'
  | 'PHIEU_CHI'
  | 'CHUYEN_NOI_BO'
  | 'NONE';

/**
 * Phân loại dòng sao kê sang đúng loại chứng từ kế toán:
 * - Chuyển tiền nội bộ giữa các TK ngân hàng (Nợ 112x / Có 112x) -> Chuyển tiền nội bộ (CTNB)
 * - Rút tiền gửi NH nhập quỹ tiền mặt (Nợ 111x / Có 112x, phát sinh Nợ trên sổ NH) -> Phiếu Thu tiền mặt (PT)
 * - Nộp tiền mặt vào TK ngân hàng (Nợ 112x / Có 111x, phát sinh Có trên sổ NH) -> Phiếu Chi tiền mặt (PC)
 * - Các giao dịch Thu/Chi tiền gửi còn lại -> Báo Có (NTT) / Báo Nợ (UNC)
 */
export function classifyRowForExport(
  row: ReconciledRow,
  splitCashVouchers = true,
  splitInternalTransfers = true
): ExportVoucherKind {
  const isCredit = row.credit > 0;
  const isDebit = row.debit > 0;
  if (!isCredit && !isDebit) return 'NONE';

  const tkNo = (row.tkNo || '').trim();
  const tkCo = (row.tkCo || '').trim();

  if (splitInternalTransfers && tkNo.startsWith('112') && tkCo.startsWith('112')) {
    return 'CHUYEN_NOI_BO';
  }

  if (splitCashVouchers) {
    if (isDebit && tkNo.startsWith('111')) {
      return 'PHIEU_THU';
    }
    if (isCredit && tkCo.startsWith('111')) {
      return 'PHIEU_CHI';
    }
  }

  return isCredit ? 'BAO_CO' : 'BAO_NO';
}

function normalizeBankAccountNumber(raw: string): string {
  return (raw || '').replace(/[\s.-]/g, '').toUpperCase();
}

export function resolveInternalTransferAccounts(
  row: ReconciledRow,
  config: MisaExportConfig,
  companyBankAccounts: BankAccount[] = []
): {
  tkDi: string;
  tenNhDi: string;
  tkDen: string;
  tenNhDen: string;
  soTien: number;
} {
  const currentStk = (config.soTaiKhoan || '').trim();
  const currentBank = (config.tenNganHang || '').trim();
  const currentNorm = normalizeBankAccountNumber(currentStk);

  const otherCompanyAccounts = companyBankAccounts.filter((acc) => {
    const norm = normalizeBankAccountNumber(acc.soTaiKhoan);
    return norm.length > 0 && norm !== currentNorm;
  });

  let cpStk = (row.counterpartyAccount || '').trim();
  let cpBank = (row.counterpartyBank || '').trim();

  if (cpStk) {
    const cpNorm = normalizeBankAccountNumber(cpStk);
    const matchedAcc = otherCompanyAccounts.find((acc) => {
      const accNorm = normalizeBankAccountNumber(acc.soTaiKhoan);
      return (
        accNorm === cpNorm ||
        (accNorm.length >= 6 && cpNorm.includes(accNorm)) ||
        (cpNorm.length >= 6 && accNorm.includes(cpNorm))
      );
    });
    if (matchedAcc) {
      if (normalizeBankAccountNumber(matchedAcc.soTaiKhoan) === cpNorm) {
        cpStk = matchedAcc.soTaiKhoan.trim();
      }
      if (!cpBank) {
        cpBank = matchedAcc.tenNganHang.trim();
      }
    }
  } else if (otherCompanyAccounts.length > 0 && row.description) {
    const descNorm = normalizeBankAccountNumber(row.description);
    const matchedAcc = otherCompanyAccounts.find((acc) => {
      const accNorm = normalizeBankAccountNumber(acc.soTaiKhoan);
      return accNorm.length >= 6 && descNorm.includes(accNorm);
    });
    if (matchedAcc) {
      cpStk = matchedAcc.soTaiKhoan.trim();
      if (!cpBank) {
        cpBank = matchedAcc.tenNganHang.trim();
      }
    }
  }

  // Chiều phát sinh Nợ (Chi ra khỏi TK hiện tại): TK đi = TK hiện tại, TK đến = TK đối ứng
  if (row.debit > 0) {
    return {
      tkDi: currentStk,
      tenNhDi: currentBank,
      tkDen: cpStk,
      tenNhDen: cpBank,
      soTien: Math.round(row.debit),
    };
  }

  // Chiều phát sinh Có (Thu về TK hiện tại): TK đi = TK đối ứng, TK đến = TK hiện tại
  return {
    tkDi: cpStk,
    tenNhDi: cpBank,
    tkDen: currentStk,
    tenNhDen: currentBank,
    soTien: Math.round(row.credit),
  };
}

function formatVoucherNo(prefix: string, seq: number): string {
  return `${prefix.trim().toUpperCase()}${String(seq).padStart(4, '0')}`;
}

function partnerSourceLabel(source: ReconciledRow['partnerSource'], confidence?: number): string {
  switch (source) {
    case 'MST_INVOICE':
      return 'Ưu tiên 1: MST Hóa đơn';
    case 'RULE_COMPANY':
      return 'Ưu tiên 2: Quy tắc công ty';
    case 'HINT_NAME_AUTO':
      return `Ưu tiên 3A: Khớp tên đối tác (${confidence ?? 100}%)`;
    case 'FUZZY_NAME':
      return `Ưu tiên 3: Tên gần đúng (${confidence ?? 0}%)`;
    case 'MANUAL':
      return 'Kế toán chọn/tạo tay';
    default:
      return 'Không có mã';
  }
}

function buildTypedSheet(
  headers: string[],
  rows: (string | number)[][],
  textColIndices: Set<number>,
  numberColIndices: Set<number>,
  colWidths?: number[]
): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  const totalRows = rows.length + 1;
  const totalCols = headers.length;

  // Row 0: Clean headers (no merged cells)
  for (let c = 0; c < totalCols; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    ws[addr] = { v: headers[c], t: 's' };
  }

  // Data rows
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < totalCols; c++) {
      const addr = XLSX.utils.encode_cell({ r: r + 1, c });
      const val = row[c] ?? '';

      if (numberColIndices.has(c)) {
        const num = typeof val === 'number' ? val : Number(val) || 0;
        ws[addr] = { v: num, t: 'n', z: '#,##0' };
      } else if (textColIndices.has(c)) {
        ws[addr] = { v: String(val), t: 's', z: '@' };
      } else {
        ws[addr] = { v: String(val), t: 's' };
      }
    }
  }

  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(0, totalRows - 1), c: Math.max(0, totalCols - 1) },
  });

  if (colWidths) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  }

  return ws;
}

function buildReconciliationReportSheet(
  rows: ReconciledRow[],
  rowVoucherMap: Map<string, string>,
  validation: ValidationSummary
): { ws: XLSX.WorkSheet; count: number } {
  const reportHeaders = [
    'STT',
    'Ngày giao dịch',
    'Số tham chiếu NH',
    'Số chứng từ KT',
    'Diễn giải sao kê',
    'Phát sinh Nợ (Chi)',
    'Phát sinh Có (Thu)',
    'Mã đối tượng',
    'Tên đối tượng',
    'MST đối tượng',
    'TK Nợ',
    'TK Có',
    'Số hóa đơn đối chiếu',
    'Nguồn ánh xạ mã',
    'Trạng thái kiểm soát',
    'Ghi chú chênh lệch',
  ];

  const missingSet = new Set(validation.missingPartnerRows);
  const reportRows: (string | number)[][] = rows.map((row) => {
    const invNos = row.matchedInvoices.map((i) => i.soHoaDon).join(', ');
    const statusParts: string[] = [];
    if (missingSet.has(row.id)) statusParts.push('LỖI: Thiếu/Sai mã công nợ');
    if (row.taxRiskWarning) statusParts.push('CẢNH BÁO: Rủi ro khấu trừ thuế');
    if (row.needsPartnerReview) statusParts.push('Cần duyệt mã gợi ý');
    if (row.matchTier === 'TIER2_AMBIGUOUS_AMOUNT') statusParts.push('Trùng tiền — Chờ chọn đúng HĐ');
    if (row.matchTier === 'TIER2_VARIANCE_SUGGESTED')
      statusParts.push(
        row.varianceKind === 'PARTIAL_PAYMENT'
          ? 'Gợi ý trả 1 phần — Chờ duyệt'
          : row.varianceKind === 'INCOMPLETE_INVOICE_LIST'
          ? 'Gợi ý khớp thiếu HĐ — Chờ duyệt'
          : 'Gợi ý lệch phí/làm tròn — Chờ duyệt'
      );
    if (row.matchTier === 'TIER3_BATCH_SUGGESTED') statusParts.push('Chờ xác nhận khớp gộp');
    const statusText = statusParts.length > 0 ? statusParts.join(' | ') : 'Hợp lệ';

    const diffNotes: string[] = [];
    if (row.matchNote) diffNotes.push(row.matchNote);
    if (row.taxRiskWarning) diffNotes.push(row.taxRiskWarning);
    if (validation.hasBalanceError && row.rowIndex === 1) {
      diffNotes.push(
        `Chênh lệch số dư cuối kỳ: ${validation.balanceVariance.toLocaleString('vi-VN')} đ`
      );
    }

    return [
      row.rowIndex,
      row.transactionDate,
      row.refNo,
      rowVoucherMap.get(row.id) || '',
      row.description,
      row.debit,
      row.credit,
      row.maDoiTuong,
      row.tenDoiTuong,
      row.mstDoiTuong,
      row.tkNo,
      row.tkCo,
      invNos,
      partnerSourceLabel(row.partnerSource, row.partnerConfidence),
      statusText,
      diffNotes.join(' ; '),
    ];
  });

  const ws = buildTypedSheet(
    reportHeaders,
    reportRows,
    new Set([1, 2, 3, 7, 9, 10, 11, 12]),
    new Set([0, 5, 6]),
    [6, 14, 16, 16, 42, 16, 16, 14, 30, 15, 10, 10, 20, 26, 26, 42]
  );

  return { ws, count: reportRows.length };
}

function getReasonForReceipt(row: ReconciledRow): string {
  if (row.matchTier === 'TIER1_NON_INVOICE' && row.nonInvoiceCategory === 'LAI') {
    return 'Thu lãi tiền gửi ngân hàng';
  }
  if (row.matchTier === 'TIER1_NON_INVOICE' && row.nonInvoiceCategory === 'NOP_TIEN') {
    return 'Nộp tiền mặt vào ngân hàng';
  }
  return 'Thu tiền khách hàng';
}

function writeWorkbookOrSeparateFiles(
  sheets: { name: string; ws: XLSX.WorkSheet; count: number; optionalEmpty?: boolean }[],
  exportMode: 'COMBINED' | 'SEPARATE',
  combinedFileName: string,
  suffix: string,
  skipBrowserDownload = false
): { downloadedFiles: string[]; generatedFiles: GeneratedWorkbookFile[] } {
  const downloadedFiles: string[] = [];
  const generatedFiles: GeneratedWorkbookFile[] = [];
  const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  if (exportMode === 'COMBINED') {
    const wb = XLSX.utils.book_new();
    for (const s of sheets) {
      XLSX.utils.book_append_sheet(wb, s.ws, s.name);
    }
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    generatedFiles.push({
      fileName: combinedFileName,
      blob: new Blob([buf], { type: xlsxMime }),
    });
    if (!skipBrowserDownload) {
      XLSX.writeFile(wb, combinedFileName);
    }
    downloadedFiles.push(combinedFileName);
  } else {
    for (const s of sheets) {
      if (s.optionalEmpty && s.count === 0) continue;
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, s.ws, s.name);
      const fileName = `${s.name}_${suffix}.xlsx`;
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      generatedFiles.push({
        fileName,
        blob: new Blob([buf], { type: xlsxMime }),
      });
      if (!skipBrowserDownload) {
        XLSX.writeFile(wb, fileName);
      }
      downloadedFiles.push(fileName);
    }
  }

  return { downloadedFiles, generatedFiles };
}

export function exportAccountingWorkbooks(params: {
  company: Company;
  rows: ReconciledRow[];
  newSessionPartners: Partner[];
  config: MisaExportConfig;
  validation: ValidationSummary;
  companyBankAccounts?: BankAccount[];
  skipBrowserDownload?: boolean;
}): MisaExportResult {
  const {
    company,
    rows,
    newSessionPartners,
    config,
    validation,
    companyBankAccounts = [],
    skipBrowserDownload = false,
  } = params;
  const target = config.softwareTarget || 'MISA_AMIS';
  const splitCashVouchers = config.splitCashVouchers !== false;
  const splitInternalTransfers = config.splitInternalTransfers !== false;

  const tyGia = Number(config.tyGia) || 1;
  const loaiTien = (config.loaiTien || 'VND').trim().toUpperCase();

  let nextCo = Math.max(1, Math.floor(config.soBatDauBaoCo));
  let nextNo = Math.max(1, Math.floor(config.soBatDauBaoNo));
  let nextPt = Math.max(1, Math.floor(config.soBatDauPhieuThu ?? 1));
  let nextPc = Math.max(1, Math.floor(config.soBatDauPhieuChi ?? 1));
  let nextCtnb = Math.max(1, Math.floor(config.soBatDauChuyenNoiBo ?? 1));

  const rowVoucherMap = new Map<string, string>();
  const rowKindMap = new Map<string, ExportVoucherKind>();

  let baoCoCount = 0;
  let baoNoCount = 0;
  let phieuThuCount = 0;
  let phieuChiCount = 0;
  let chuyenNoiBoCount = 0;

  // Assign voucher numbers deterministically across all software targets
  for (const row of rows) {
    const kind = classifyRowForExport(row, splitCashVouchers, splitInternalTransfers);
    rowKindMap.set(row.id, kind);
    if (kind === 'BAO_CO') {
      rowVoucherMap.set(row.id, formatVoucherNo(config.tienToBaoCo || 'NTT', nextCo++));
      baoCoCount++;
    } else if (kind === 'BAO_NO') {
      rowVoucherMap.set(row.id, formatVoucherNo(config.tienToBaoNo || 'UNC', nextNo++));
      baoNoCount++;
    } else if (kind === 'PHIEU_THU') {
      rowVoucherMap.set(row.id, formatVoucherNo(config.tienToPhieuThu || 'PT', nextPt++));
      phieuThuCount++;
    } else if (kind === 'PHIEU_CHI') {
      rowVoucherMap.set(row.id, formatVoucherNo(config.tienToPhieuChi || 'PC', nextPc++));
      phieuChiCount++;
    } else if (kind === 'CHUYEN_NOI_BO') {
      rowVoucherMap.set(
        row.id,
        formatVoucherNo(config.tienToChuyenNoiBo || 'CTNB', nextCtnb++)
      );
      chuyenNoiBoCount++;
    }
  }

  const khNewPartners = newSessionPartners.filter(
    (p) => p.loai === 'KH' || p.loai === 'KH_NCC'
  );
  const exportedAsBothCodes = new Set<string>(
    khNewPartners
      .filter((p) => p.loai === 'KH_NCC')
      .map((p) => p.maDoiTuong.toUpperCase())
  );
  const nccNewPartners = newSessionPartners.filter(
    (p) => p.loai === 'NCC' && !exportedAsBothCodes.has(p.maDoiTuong.toUpperCase())
  );

  const safeShort = company.tenVietTat.replace(/[^A-Za-z0-9_-]/g, '') || 'DN';
  const safePeriod = (config.kyDoiChieu || 'KyHienTai').replace(/[^A-Za-z0-9_-]/g, '_');
  const suffix = `${safeShort}_${safePeriod}`;

  const report = buildReconciliationReportSheet(rows, rowVoucherMap, validation);

  // =========================================================================
  // TARGET 1: MISA AMIS KẾ TOÁN (7 sheets: KH, NCC, Báo Có, Báo Nợ, Phiếu Thu, Phiếu Chi, Báo cáo ĐC)
  // =========================================================================
  if (target === 'MISA_AMIS') {
    const khHeaders = [
      'Là tổ chức/cá nhân',
      'Mã khách hàng (*)',
      'Tên khách hàng (*)',
      'Mã số thuế',
      'Địa chỉ',
      'Điện thoại',
      'Nhóm KH, NCC',
      'TK công nợ phải thu',
      'Là nhà cung cấp',
    ];
    const khRows: (string | number)[][] = khNewPartners.map((p) => [
      isOrganizationMst(p.mst) ? 'Tổ chức' : 'Cá nhân',
      p.maDoiTuong,
      p.tenDoiTuong,
      p.mst,
      p.diaChi,
      p.dienThoai || '',
      p.nhomKhNcc || '',
      '131',
      p.loai === 'KH_NCC' ? 'Có' : 'Không',
    ]);
    const wsKh = buildTypedSheet(
      khHeaders,
      khRows,
      new Set([1, 3, 5, 7]),
      new Set(),
      [18, 18, 36, 16, 36, 15, 16, 18, 16]
    );

    const nccHeaders = [
      'Là tổ chức/cá nhân',
      'Mã nhà cung cấp (*)',
      'Tên nhà cung cấp (*)',
      'Mã số thuế',
      'Địa chỉ',
      'Điện thoại',
      'Nhóm KH, NCC',
      'TK công nợ phải trả',
      'Là khách hàng',
    ];
    const nccRows: (string | number)[][] = nccNewPartners.map((p) => [
      isOrganizationMst(p.mst) ? 'Tổ chức' : 'Cá nhân',
      p.maDoiTuong,
      p.tenDoiTuong,
      p.mst,
      p.diaChi,
      p.dienThoai || '',
      p.nhomKhNcc || '',
      '331',
      'Không',
    ]);
    const wsNcc = buildTypedSheet(
      nccHeaders,
      nccRows,
      new Set([1, 3, 5, 7]),
      new Set(),
      [18, 18, 36, 16, 36, 15, 16, 18, 16]
    );

    const baoCoRows: (string | number)[][] = [];
    const baoNoRows: (string | number)[][] = [];
    const phieuThuRows: (string | number)[][] = [];
    const phieuChiRows: (string | number)[][] = [];
    const chuyenNoiBoRows: (string | number)[][] = [];

    for (const row of rows) {
      const kind = rowKindMap.get(row.id) || 'NONE';
      const voucherNo = rowVoucherMap.get(row.id) || '';

      if (kind === 'BAO_CO') {
        const soTien = Math.round(row.credit);
        const quyDoi = Math.round(soTien * tyGia);
        baoCoRows.push([
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          getReasonForReceipt(row),
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          config.soTaiKhoan,
          config.tenNganHang,
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'BAO_NO') {
        const soTien = Math.round(row.debit);
        const quyDoi = Math.round(soTien * tyGia);
        baoNoRows.push([
          config.phuongThucThanhToan || 'Ủy nhiệm chi',
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          config.soTaiKhoan,
          config.tenNganHang,
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.counterpartyAccount || '',
          row.counterpartyBank || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'PHIEU_THU') {
        const soTien = Math.round(row.debit);
        const quyDoi = Math.round(soTien * tyGia);
        phieuThuRows.push([
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          'Rút tiền gửi ngân hàng về nhập quỹ',
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.tenDoiTuong || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          config.soTaiKhoan,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'PHIEU_CHI') {
        const soTien = Math.round(row.credit);
        const quyDoi = Math.round(soTien * tyGia);
        phieuChiRows.push([
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          'Gửi tiền vào ngân hàng',
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.tenDoiTuong || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          config.soTaiKhoan,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'CHUYEN_NOI_BO') {
        const resolved = resolveInternalTransferAccounts(row, config, companyBankAccounts);
        const quyDoi = Math.round(resolved.soTien * tyGia);
        chuyenNoiBoRows.push([
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          resolved.tkDi,
          resolved.tenNhDi,
          resolved.tkDen,
          resolved.tenNhDen,
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          resolved.soTien,
          quyDoi,
          row.khoanMucCp || '',
        ]);
      }
    }

    const wsBaoCo = buildTypedSheet(
      [
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do thu',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Nộp vào TK',
        'Mở tại ngân hàng',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải hạch toán',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Mã đối tượng hạch toán',
        'Khoản mục CP',
      ],
      baoCoRows,
      new Set([0, 1, 2, 4, 7, 13, 14, 17]),
      new Set([11, 15, 16]),
      [16, 16, 16, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 14]
    );

    const wsBaoNo = buildTypedSheet(
      [
        'Phương thức thanh toán',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Tài khoản chi (*)',
        'Tên ngân hàng chi',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Tài khoản nhận',
        'Tên ngân hàng nhận',
        'Nội dung thanh toán',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải hạch toán',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Mã đối tượng hạch toán',
        'Khoản mục CP',
      ],
      baoNoRows,
      new Set([1, 2, 3, 4, 6, 9, 15, 16, 19]),
      new Set([13, 17, 18]),
      [20, 16, 16, 16, 18, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 14]
    );

    const wsPhieuThu = buildTypedSheet(
      [
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do thu',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Người nộp',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải hạch toán',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'TK ngân hàng',
        'Mã đối tượng hạch toán',
        'Khoản mục CP',
      ],
      phieuThuRows,
      new Set([0, 1, 2, 4, 12, 13, 16, 17]),
      new Set([10, 14, 15]),
      [16, 16, 16, 32, 16, 30, 26, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 18, 14]
    );

    const wsPhieuChi = buildTypedSheet(
      [
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do chi',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Người nhận',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải hạch toán',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'TK ngân hàng',
        'Mã đối tượng hạch toán',
        'Khoản mục CP',
      ],
      phieuChiRows,
      new Set([0, 1, 2, 4, 12, 13, 16, 17]),
      new Set([10, 14, 15]),
      [16, 16, 16, 28, 16, 30, 26, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 18, 14]
    );

    const wsChuyenNoiBo = buildTypedSheet(
      [
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Tài khoản đi (*)',
        'Tên ngân hàng đi',
        'Tài khoản đến (*)',
        'Tên ngân hàng đến',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải hạch toán',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Khoản mục CP',
      ],
      chuyenNoiBoRows,
      new Set([0, 1, 2, 3, 5, 11, 12]),
      new Set([9, 13, 14]),
      [16, 16, 16, 20, 24, 20, 24, 40, 10, 10, 40, 10, 10, 16, 16, 14]
    );

    const { downloadedFiles, generatedFiles } = writeWorkbookOrSeparateFiles(
      [
        { name: 'MISA_DM_KhachHang', ws: wsKh, count: khRows.length, optionalEmpty: true },
        { name: 'MISA_DM_NhaCungCap', ws: wsNcc, count: nccRows.length, optionalEmpty: true },
        { name: 'MISA_ThuTienGui_BaoCo', ws: wsBaoCo, count: baoCoRows.length },
        { name: 'MISA_ChiTienGui_BaoNo', ws: wsBaoNo, count: baoNoRows.length },
        {
          name: 'MISA_PhieuThu_TienMat',
          ws: wsPhieuThu,
          count: phieuThuRows.length,
          optionalEmpty: !splitCashVouchers,
        },
        {
          name: 'MISA_PhieuChi_TienMat',
          ws: wsPhieuChi,
          count: phieuChiRows.length,
          optionalEmpty: !splitCashVouchers,
        },
        {
          name: 'MISA_ChuyenTien_NoiBo',
          ws: wsChuyenNoiBo,
          count: chuyenNoiBoRows.length,
          optionalEmpty: !splitInternalTransfers,
        },
        { name: 'BaoCao_DoiChieu', ws: report.ws, count: report.count },
      ],
      config.exportMode,
      `MISA_AMIS_${suffix}.xlsx`,
      suffix,
      skipBrowserDownload
    );

    return {
      nextBaoCoNumber: nextCo,
      nextBaoNoNumber: nextNo,
      nextPhieuThuNumber: nextPt,
      nextPhieuChiNumber: nextPc,
      nextChuyenNoiBoNumber: nextCtnb,
      baoCoCount,
      baoNoCount,
      phieuThuCount,
      phieuChiCount,
      chuyenNoiBoCount,
      newCustomerCount: khRows.length,
      newVendorCount: nccRows.length,
      downloadedFiles,
      generatedFiles,
    };
  }

  // =========================================================================
  // TARGET 2: MISA SME.NET (7 sheets chuẩn desktop MISA SME)
  // =========================================================================
  if (target === 'MISA_SME') {
    const soSach = config.misaSmeSoSach || 'Sổ tài chính';

    const smeKhRows: (string | number)[][] = khNewPartners.map((p) => [
      p.maDoiTuong,
      p.tenDoiTuong,
      p.nhomKhNcc || '',
      p.diaChi,
      p.mst,
      p.dienThoai || '',
      '131',
      isOrganizationMst(p.mst) ? 'Tổ chức' : 'Cá nhân',
      p.loai === 'KH_NCC' ? 'Có' : 'Không',
    ]);
    const wsSmeKh = buildTypedSheet(
      [
        'Mã khách hàng (*)',
        'Tên khách hàng (*)',
        'Nhóm KH, NCC',
        'Địa chỉ',
        'Mã số thuế',
        'Điện thoại',
        'TK công nợ phải thu',
        'Là tổ chức/cá nhân',
        'Là nhà cung cấp',
      ],
      smeKhRows,
      new Set([0, 4, 5, 6]),
      new Set(),
      [18, 36, 18, 36, 16, 15, 18, 18, 16]
    );

    const smeNccRows: (string | number)[][] = nccNewPartners.map((p) => [
      p.maDoiTuong,
      p.tenDoiTuong,
      p.nhomKhNcc || '',
      p.diaChi,
      p.mst,
      p.dienThoai || '',
      '331',
      isOrganizationMst(p.mst) ? 'Tổ chức' : 'Cá nhân',
      'Không',
    ]);
    const wsSmeNcc = buildTypedSheet(
      [
        'Mã nhà cung cấp (*)',
        'Tên nhà cung cấp (*)',
        'Nhóm KH, NCC',
        'Địa chỉ',
        'Mã số thuế',
        'Điện thoại',
        'TK công nợ phải trả',
        'Là tổ chức/cá nhân',
        'Là khách hàng',
      ],
      smeNccRows,
      new Set([0, 4, 5, 6]),
      new Set(),
      [18, 36, 18, 36, 16, 15, 18, 18, 16]
    );

    const smeThuRows: (string | number)[][] = [];
    const smeChiRows: (string | number)[][] = [];
    const smePhieuThuRows: (string | number)[][] = [];
    const smePhieuChiRows: (string | number)[][] = [];
    const smeChuyenNoiBoRows: (string | number)[][] = [];

    for (const row of rows) {
      const kind = rowKindMap.get(row.id) || 'NONE';
      const voucherNo = rowVoucherMap.get(row.id) || '';

      if (kind === 'BAO_CO') {
        const soTien = Math.round(row.credit);
        const quyDoi = Math.round(soTien * tyGia);
        smeThuRows.push([
          soSach,
          row.tkCo.startsWith('131') ? 'Thu tiền khách hàng' : 'Thu khác',
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          getReasonForReceipt(row),
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          config.soTaiKhoan,
          config.tenNganHang,
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'BAO_NO') {
        const soTien = Math.round(row.debit);
        const quyDoi = Math.round(soTien * tyGia);
        smeChiRows.push([
          soSach,
          config.phuongThucThanhToan || 'Ủy nhiệm chi',
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          config.soTaiKhoan,
          config.tenNganHang,
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.counterpartyAccount || '',
          row.counterpartyBank || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'PHIEU_THU') {
        const soTien = Math.round(row.debit);
        const quyDoi = Math.round(soTien * tyGia);
        smePhieuThuRows.push([
          soSach,
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          'Rút tiền gửi ngân hàng về nhập quỹ',
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.tenDoiTuong || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          config.soTaiKhoan,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'PHIEU_CHI') {
        const soTien = Math.round(row.credit);
        const quyDoi = Math.round(soTien * tyGia);
        smePhieuChiRows.push([
          soSach,
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          'Gửi tiền vào ngân hàng',
          row.maDoiTuong,
          row.tenDoiTuong,
          row.diaChiDoiTuong,
          row.tenDoiTuong || '',
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          soTien,
          quyDoi,
          config.soTaiKhoan,
          row.maDoiTuong,
          row.khoanMucCp || '',
        ]);
      } else if (kind === 'CHUYEN_NOI_BO') {
        const resolved = resolveInternalTransferAccounts(row, config, companyBankAccounts);
        const quyDoi = Math.round(resolved.soTien * tyGia);
        smeChuyenNoiBoRows.push([
          soSach,
          row.transactionDate,
          row.transactionDate,
          voucherNo,
          resolved.tkDi,
          resolved.tenNhDi,
          resolved.tkDen,
          resolved.tenNhDen,
          row.description,
          loaiTien,
          tyGia,
          row.description,
          row.tkNo,
          row.tkCo,
          resolved.soTien,
          quyDoi,
          row.khoanMucCp || '',
        ]);
      }
    }

    const wsSmeThu = buildTypedSheet(
      [
        'Hiển thị trên sổ',
        'Hình thức thu',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do thu',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Nộp vào TK (*)',
        'Mở tại ngân hàng',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải (Hạch toán)',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Đối tượng',
        'Khoản mục CP',
      ],
      smeThuRows,
      new Set([2, 3, 4, 6, 9, 15, 16, 19]),
      new Set([13, 17, 18]),
      [16, 20, 16, 16, 16, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 16, 14]
    );

    const wsSmeChi = buildTypedSheet(
      [
        'Hiển thị trên sổ',
        'Phương thức thanh toán',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Tài khoản chi (*)',
        'Tên ngân hàng chi',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Tài khoản nhận',
        'Tên ngân hàng nhận',
        'Nội dung thanh toán',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải (Hạch toán)',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Đối tượng',
        'Khoản mục CP',
      ],
      smeChiRows,
      new Set([2, 3, 4, 5, 7, 10, 16, 17, 20]),
      new Set([14, 18, 19]),
      [16, 20, 16, 16, 16, 18, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 16, 14]
    );

    const wsSmePhieuThu = buildTypedSheet(
      [
        'Hiển thị trên sổ',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do nộp',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Người nộp',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải (Hạch toán)',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'TK ngân hàng',
        'Đối tượng',
        'Khoản mục CP',
      ],
      smePhieuThuRows,
      new Set([1, 2, 3, 5, 13, 14, 17, 18]),
      new Set([11, 15, 16]),
      [16, 16, 16, 16, 32, 16, 30, 26, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 16, 14]
    );

    const wsSmePhieuChi = buildTypedSheet(
      [
        'Hiển thị trên sổ',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Lý do chi',
        'Mã đối tượng',
        'Tên đối tượng',
        'Địa chỉ',
        'Người nhận',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải (Hạch toán)',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'TK ngân hàng',
        'Đối tượng',
        'Khoản mục CP',
      ],
      smePhieuChiRows,
      new Set([1, 2, 3, 5, 13, 14, 17, 18]),
      new Set([11, 15, 16]),
      [16, 16, 16, 16, 28, 16, 30, 26, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 16, 14]
    );

    const wsSmeChuyenNoiBo = buildTypedSheet(
      [
        'Hiển thị trên sổ',
        'Ngày hạch toán (*)',
        'Ngày chứng từ (*)',
        'Số chứng từ (*)',
        'Tài khoản đi (*)',
        'Tên ngân hàng đi',
        'Tài khoản đến (*)',
        'Tên ngân hàng đến',
        'Diễn giải',
        'Loại tiền',
        'Tỷ giá',
        'Diễn giải (Hạch toán)',
        'TK Nợ (*)',
        'TK Có (*)',
        'Số tiền',
        'Số tiền quy đổi',
        'Khoản mục CP',
      ],
      smeChuyenNoiBoRows,
      new Set([1, 2, 3, 4, 6, 12, 13]),
      new Set([10, 14, 15]),
      [16, 16, 16, 16, 20, 24, 20, 24, 40, 10, 10, 40, 10, 10, 16, 16, 14]
    );

    const { downloadedFiles, generatedFiles } = writeWorkbookOrSeparateFiles(
      [
        { name: 'SME_DM_KhachHang', ws: wsSmeKh, count: smeKhRows.length, optionalEmpty: true },
        { name: 'SME_DM_NhaCungCap', ws: wsSmeNcc, count: smeNccRows.length, optionalEmpty: true },
        { name: 'SME_ThuTienGui', ws: wsSmeThu, count: smeThuRows.length },
        { name: 'SME_ChiTienGui', ws: wsSmeChi, count: smeChiRows.length },
        {
          name: 'SME_PhieuThu',
          ws: wsSmePhieuThu,
          count: smePhieuThuRows.length,
          optionalEmpty: !splitCashVouchers,
        },
        {
          name: 'SME_PhieuChi',
          ws: wsSmePhieuChi,
          count: smePhieuChiRows.length,
          optionalEmpty: !splitCashVouchers,
        },
        {
          name: 'SME_ChuyenTienNoiBo',
          ws: wsSmeChuyenNoiBo,
          count: smeChuyenNoiBoRows.length,
          optionalEmpty: !splitInternalTransfers,
        },
        { name: 'BaoCao_DoiChieu', ws: report.ws, count: report.count },
      ],
      config.exportMode,
      `MISA_SME_${suffix}.xlsx`,
      suffix,
      skipBrowserDownload
    );

    return {
      nextBaoCoNumber: nextCo,
      nextBaoNoNumber: nextNo,
      nextPhieuThuNumber: nextPt,
      nextPhieuChiNumber: nextPc,
      nextChuyenNoiBoNumber: nextCtnb,
      baoCoCount,
      baoNoCount,
      phieuThuCount,
      phieuChiCount,
      chuyenNoiBoCount,
      newCustomerCount: smeKhRows.length,
      newVendorCount: smeNccRows.length,
      downloadedFiles,
      generatedFiles,
    };
  }

  // =========================================================================
  // TARGET 3: SMART PRO (8 sheets: DMDT, CHUNG_TU_GOC, BAO_CO, BAO_NO, PHIEU_THU, PHIEU_CHI, CHUYEN_NOI_BO, BaoCao)
  // =========================================================================
  const loaiCtBc = (config.smartProLoaiCtBaoCo || 'BC').trim().toUpperCase();
  const loaiCtBn = (config.smartProLoaiCtBaoNo || 'BN').trim().toUpperCase();
  const loaiCtPt = (config.smartProLoaiCtPhieuThu || 'PT').trim().toUpperCase();
  const loaiCtPc = (config.smartProLoaiCtPhieuChi || 'PC').trim().toUpperCase();
  const loaiCtCtnb = (config.smartProLoaiCtChuyenNoiBo || 'CTNB').trim().toUpperCase();

  const spHeaders = [
    'LOAI_CT',
    'NGAY_CT',
    'SO_CT',
    'CHUNG_TU_GOC',
    'NGAY_HD',
    'SO_HD',
    'DIEN_GIAI',
    'TK_NO',
    'TK_CO',
    'MA_DT_NO',
    'MA_DT_CO',
    'TEN_DT',
    'MST_DT',
    'SO_TIEN',
    'LOAI_TIEN',
    'TY_GIA',
    'SO_TIEN_NT',
    'SO_TK_NH',
    'TEN_NH',
    'KMCP',
  ];

  const spAllRows: (string | number)[][] = [];
  const spBcRows: (string | number)[][] = [];
  const spBnRows: (string | number)[][] = [];
  const spPtRows: (string | number)[][] = [];
  const spPcRows: (string | number)[][] = [];
  const spCtnbRows: (string | number)[][] = [];

  for (const row of rows) {
    const kind = rowKindMap.get(row.id) || 'NONE';
    if (kind === 'NONE') continue;

    const isCredit = row.credit > 0;
    const voucherNo = rowVoucherMap.get(row.id) || '';
    const rawAmount = Math.round(isCredit ? row.credit : row.debit);
    const vndAmount = Math.round(rawAmount * tyGia);
    const ntAmount = loaiTien === 'VND' ? 0 : rawAmount;
    const firstInv = row.matchedInvoices[0];
    const invNos = row.matchedInvoices.map((i) => i.soHoaDon).join(', ');

    // Smart Pro tách MA_DT_NO và MA_DT_CO theo tài khoản công nợ (131/331/141)
    const maDtNo =
      row.tkNo.startsWith('131') || row.tkNo.startsWith('331') || row.tkNo.startsWith('141')
        ? row.maDoiTuong
        : '';
    const maDtCo =
      row.tkCo.startsWith('131') || row.tkCo.startsWith('331') || row.tkCo.startsWith('141')
        ? row.maDoiTuong
        : '';

    const loaiCt =
      kind === 'CHUYEN_NOI_BO'
        ? loaiCtCtnb
        : kind === 'PHIEU_THU'
        ? loaiCtPt
        : kind === 'PHIEU_CHI'
        ? loaiCtPc
        : kind === 'BAO_CO'
        ? loaiCtBc
        : loaiCtBn;

    const spRow: (string | number)[] = [
      loaiCt,                         // 0: LOAI_CT
      row.transactionDate,            // 1: NGAY_CT
      voucherNo,                      // 2: SO_CT
      row.refNo || voucherNo,         // 3: CHUNG_TU_GOC
      firstInv?.ngayHoaDon || '',     // 4: NGAY_HD
      invNos,                         // 5: SO_HD
      row.description,                // 6: DIEN_GIAI
      row.tkNo,                       // 7: TK_NO
      row.tkCo,                       // 8: TK_CO
      maDtNo,                         // 9: MA_DT_NO
      maDtCo,                         // 10: MA_DT_CO
      row.tenDoiTuong,                // 11: TEN_DT
      row.mstDoiTuong,                // 12: MST_DT
      vndAmount,                      // 13: SO_TIEN
      loaiTien,                       // 14: LOAI_TIEN
      tyGia,                          // 15: TY_GIA
      ntAmount,                       // 16: SO_TIEN_NT
      config.soTaiKhoan,              // 17: SO_TK_NH
      config.tenNganHang,             // 18: TEN_NH
      row.khoanMucCp || '',           // 19: KMCP
    ];

    spAllRows.push(spRow);
    if (kind === 'BAO_CO') spBcRows.push(spRow);
    else if (kind === 'BAO_NO') spBnRows.push(spRow);
    else if (kind === 'PHIEU_THU') spPtRows.push(spRow);
    else if (kind === 'PHIEU_CHI') spPcRows.push(spRow);
    else if (kind === 'CHUYEN_NOI_BO') spCtnbRows.push(spRow);
  }

  const spTextCols = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 14, 17]);
  const spNumCols = new Set([13, 15, 16]);
  const spWidths = [10, 14, 16, 18, 14, 18, 42, 10, 10, 14, 14, 30, 16, 16, 10, 10, 16, 18, 24, 14];

  const wsSpAll = buildTypedSheet(spHeaders, spAllRows, spTextCols, spNumCols, spWidths);
  const wsSpBc = buildTypedSheet(spHeaders, spBcRows, spTextCols, spNumCols, spWidths);
  const wsSpBn = buildTypedSheet(spHeaders, spBnRows, spTextCols, spNumCols, spWidths);
  const wsSpPt = buildTypedSheet(spHeaders, spPtRows, spTextCols, spNumCols, spWidths);
  const wsSpPc = buildTypedSheet(spHeaders, spPcRows, spTextCols, spNumCols, spWidths);
  const wsSpCtnb = buildTypedSheet(spHeaders, spCtnbRows, spTextCols, spNumCols, spWidths);

  const spDmdtRows: (string | number)[][] = newSessionPartners.map((p) => [
    p.maDoiTuong,
    p.tenDoiTuong,
    p.mst,
    p.diaChi,
    p.dienThoai || '',
    p.loai,
    p.loai === 'NCC' ? '331' : '131',
    p.nhomKhNcc || '',
  ]);
  const wsSpDmdt = buildTypedSheet(
    ['MA_DT', 'TEN_DT', 'MA_SO_THUE', 'DIA_CHI', 'DIEN_THOAI', 'LOAI_DT', 'TK_CONG_NO', 'NHOM_DT'],
    spDmdtRows,
    new Set([0, 2, 4, 5, 6]),
    new Set(),
    [16, 36, 16, 36, 15, 12, 14, 18]
  );

  const { downloadedFiles, generatedFiles } = writeWorkbookOrSeparateFiles(
    [
      { name: 'SMARTPRO_DMDT_MOI', ws: wsSpDmdt, count: spDmdtRows.length, optionalEmpty: true },
      { name: 'SMARTPRO_CHUNG_TU_GOC', ws: wsSpAll, count: spAllRows.length },
      { name: 'SMARTPRO_BAO_CO', ws: wsSpBc, count: spBcRows.length },
      { name: 'SMARTPRO_BAO_NO', ws: wsSpBn, count: spBnRows.length },
      {
        name: 'SMARTPRO_PHIEU_THU',
        ws: wsSpPt,
        count: spPtRows.length,
        optionalEmpty: !splitCashVouchers,
      },
      {
        name: 'SMARTPRO_PHIEU_CHI',
        ws: wsSpPc,
        count: spPcRows.length,
        optionalEmpty: !splitCashVouchers,
      },
      {
        name: 'SMARTPRO_CHUYEN_NOI_BO',
        ws: wsSpCtnb,
        count: spCtnbRows.length,
        optionalEmpty: !splitInternalTransfers,
      },
      { name: 'BaoCao_DoiChieu', ws: report.ws, count: report.count },
    ],
    config.exportMode,
    `SMARTPRO_${suffix}.xlsx`,
    suffix,
    skipBrowserDownload
  );

  return {
    nextBaoCoNumber: nextCo,
    nextBaoNoNumber: nextNo,
    nextPhieuThuNumber: nextPt,
    nextPhieuChiNumber: nextPc,
    nextChuyenNoiBoNumber: nextCtnb,
    baoCoCount,
    baoNoCount,
    phieuThuCount,
    phieuChiCount,
    chuyenNoiBoCount,
    newCustomerCount: khNewPartners.length,
    newVendorCount: nccNewPartners.length,
    downloadedFiles,
    generatedFiles,
  };
}

// Keep backwards-compatible alias
export const exportMisaAmisWorkbooks = exportAccountingWorkbooks;
