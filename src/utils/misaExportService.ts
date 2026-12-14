import * as XLSX from 'xlsx';
import type {
  Company,
  MisaExportConfig,
  Partner,
  ReconciledRow,
  ValidationSummary,
} from '../types';
import { isOrganizationMst } from './normalizeVN';

export interface MisaExportResult {
  nextBaoCoNumber: number;
  nextBaoNoNumber: number;
  baoCoCount: number;
  baoNoCount: number;
  newCustomerCount: number;
  newVendorCount: number;
  downloadedFiles: string[];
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

export function exportMisaAmisWorkbooks(params: {
  company: Company;
  rows: ReconciledRow[];
  newSessionPartners: Partner[];
  config: MisaExportConfig;
  validation: ValidationSummary;
}): MisaExportResult {
  const { company, rows, newSessionPartners, config, validation } = params;

  const tyGia = Number(config.tyGia) || 1;
  const loaiTien = (config.loaiTien || 'VND').trim().toUpperCase();

  // Assign voucher numbers sequentially for Credit (Bao Co) and Debit (Bao No)
  let nextCo = Math.max(1, Math.floor(config.soBatDauBaoCo));
  let nextNo = Math.max(1, Math.floor(config.soBatDauBaoNo));
  const rowVoucherMap = new Map<string, string>();

  const baoCoRows: (string | number)[][] = [];
  const baoNoRows: (string | number)[][] = [];

  for (const row of rows) {
    if (row.credit > 0) {
      const voucherNo = formatVoucherNo(config.tienToBaoCo || 'NTT', nextCo++);
      rowVoucherMap.set(row.id, voucherNo);
      const soTien = Math.round(row.credit);
      const quyDoi = Math.round(soTien * tyGia);
      const lyDoThu =
        row.matchTier === 'TIER1_NON_INVOICE' && row.nonInvoiceCategory === 'LAI'
          ? 'Thu lãi tiền gửi ngân hàng'
          : row.matchTier === 'TIER1_NON_INVOICE' && row.nonInvoiceCategory === 'NOP_TIEN'
          ? 'Nộp tiền mặt vào ngân hàng'
          : 'Thu tiền khách hàng';

      baoCoRows.push([
        row.transactionDate,             // 0: Ngày hạch toán (*)
        row.transactionDate,             // 1: Ngày chứng từ (*)
        voucherNo,                       // 2: Số chứng từ (*)
        lyDoThu,                         // 3: Lý do thu
        row.maDoiTuong,                  // 4: Mã đối tượng
        row.tenDoiTuong,                 // 5: Tên đối tượng
        row.diaChiDoiTuong,              // 6: Địa chỉ
        config.soTaiKhoan,               // 7: Nộp vào TK
        config.tenNganHang,              // 8: Mở tại ngân hàng
        row.description,                 // 9: Diễn giải
        loaiTien,                        // 10: Loại tiền
        tyGia,                           // 11: Tỷ giá
        row.description,                 // 12: Diễn giải hạch toán
        row.tkNo,                        // 13: TK Nợ (*)
        row.tkCo,                        // 14: TK Có (*)
        soTien,                          // 15: Số tiền
        quyDoi,                          // 16: Số tiền quy đổi
        row.maDoiTuong,                  // 17: Mã đối tượng hạch toán
        row.khoanMucCp || '',            // 18: Khoản mục CP
      ]);
    } else if (row.debit > 0) {
      const voucherNo = formatVoucherNo(config.tienToBaoNo || 'UNC', nextNo++);
      rowVoucherMap.set(row.id, voucherNo);
      const soTien = Math.round(row.debit);
      const quyDoi = Math.round(soTien * tyGia);

      baoNoRows.push([
        config.phuongThucThanhToan || 'Ủy nhiệm chi', // 0: Phương thức thanh toán
        row.transactionDate,             // 1: Ngày hạch toán (*)
        row.transactionDate,             // 2: Ngày chứng từ (*)
        voucherNo,                       // 3: Số chứng từ (*)
        config.soTaiKhoan,               // 4: Tài khoản chi (*)
        config.tenNganHang,              // 5: Tên ngân hàng chi
        row.maDoiTuong,                  // 6: Mã đối tượng
        row.tenDoiTuong,                 // 7: Tên đối tượng
        row.diaChiDoiTuong,              // 8: Địa chỉ
        row.counterpartyAccount || '',   // 9: Tài khoản nhận
        row.counterpartyBank || '',      // 10: Tên ngân hàng nhận
        row.description,                 // 11: Nội dung thanh toán
        loaiTien,                        // 12: Loại tiền
        tyGia,                           // 13: Tỷ giá
        row.description,                 // 14: Diễn giải hạch toán
        row.tkNo,                        // 15: TK Nợ (*)
        row.tkCo,                        // 16: TK Có (*)
        soTien,                          // 17: Số tiền
        quyDoi,                          // 18: Số tiền quy đổi
        row.maDoiTuong,                  // 19: Mã đối tượng hạch toán
        row.khoanMucCp || '',            // 20: Khoản mục CP
      ]);
    }
  }

  // Sheet 1: MISA_DM_KhachHang (new KH or KH_NCC created in session)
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
  const khNewPartners = newSessionPartners.filter(
    (p) => p.loai === 'KH' || p.loai === 'KH_NCC'
  );
  const exportedAsBothCodes = new Set<string>(
    khNewPartners
      .filter((p) => p.loai === 'KH_NCC')
      .map((p) => p.maDoiTuong.toUpperCase())
  );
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

  // Sheet 2: MISA_DM_NhaCungCap (new NCC created in session, excluding KH_NCC already in KH sheet)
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
  const nccNewPartners = newSessionPartners.filter(
    (p) => p.loai === 'NCC' && !exportedAsBothCodes.has(p.maDoiTuong.toUpperCase())
  );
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

  // Sheet 3: MISA_ThuTienGui_BaoCo
  const baoCoHeaders = [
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
  ];
  const wsBaoCo = buildTypedSheet(
    baoCoHeaders,
    baoCoRows,
    new Set([0, 1, 2, 4, 7, 13, 14, 17]),
    new Set([11, 15, 16]),
    [16, 16, 16, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 14]
  );

  // Sheet 4: MISA_ChiTienGui_BaoNo
  const baoNoHeaders = [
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
  ];
  const wsBaoNo = buildTypedSheet(
    baoNoHeaders,
    baoNoRows,
    new Set([1, 2, 3, 4, 6, 9, 15, 16, 19]),
    new Set([13, 17, 18]),
    [20, 16, 16, 16, 18, 22, 16, 32, 28, 18, 22, 40, 10, 10, 40, 10, 10, 16, 16, 18, 14]
  );

  // Sheet 5: BaoCao_DoiChieu
  const reportHeaders = [
    'STT',
    'Ngày giao dịch',
    'Số tham chiếu NH',
    'Số chứng từ MISA',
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
    if (row.matchTier === 'TIER3_BATCH_SUGGESTED') statusParts.push('Chờ xác nhận khớp gộp');
    const statusText = statusParts.length > 0 ? statusParts.join(' | ') : 'Hợp lệ';

    const diffNotes: string[] = [];
    if (row.matchNote) diffNotes.push(row.matchNote);
    if (row.taxRiskWarning) diffNotes.push(row.taxRiskWarning);
    if (validation.hasBalanceError && row.rowIndex === 1) {
      diffNotes.push(`Chênh lệch số dư cuối kỳ: ${validation.balanceVariance.toLocaleString('vi-VN')} đ`);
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

  const wsReport = buildTypedSheet(
    reportHeaders,
    reportRows,
    new Set([1, 2, 3, 7, 9, 10, 11, 12]),
    new Set([0, 5, 6]),
    [6, 14, 16, 16, 42, 16, 16, 14, 30, 15, 10, 10, 20, 26, 26, 42]
  );

  const safeShort = company.tenVietTat.replace(/[^A-Za-z0-9_-]/g, '') || 'DN';
  const safePeriod = (config.kyDoiChieu || 'KyHienTai').replace(/[^A-Za-z0-9_-]/g, '_');
  const downloadedFiles: string[] = [];

  if (config.exportMode === 'COMBINED') {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsKh, 'MISA_DM_KhachHang');
    XLSX.utils.book_append_sheet(wb, wsNcc, 'MISA_DM_NhaCungCap');
    XLSX.utils.book_append_sheet(wb, wsBaoCo, 'MISA_ThuTienGui_BaoCo');
    XLSX.utils.book_append_sheet(wb, wsBaoNo, 'MISA_ChiTienGui_BaoNo');
    XLSX.utils.book_append_sheet(wb, wsReport, 'BaoCao_DoiChieu');

    const fileName = `MISA_AMIS_${safeShort}_${safePeriod}.xlsx`;
    XLSX.writeFile(wb, fileName);
    downloadedFiles.push(fileName);
  } else {
    const sheets: { name: string; ws: XLSX.WorkSheet; count: number }[] = [
      { name: 'MISA_DM_KhachHang', ws: wsKh, count: khRows.length },
      { name: 'MISA_DM_NhaCungCap', ws: wsNcc, count: nccRows.length },
      { name: 'MISA_ThuTienGui_BaoCo', ws: wsBaoCo, count: baoCoRows.length },
      { name: 'MISA_ChiTienGui_BaoNo', ws: wsBaoNo, count: baoNoRows.length },
      { name: 'BaoCao_DoiChieu', ws: wsReport, count: reportRows.length },
    ];

    for (const item of sheets) {
      // Skip empty new-partner sheets when exporting individual files
      if (
        (item.name === 'MISA_DM_KhachHang' || item.name === 'MISA_DM_NhaCungCap') &&
        item.count === 0
      ) {
        continue;
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, item.ws, item.name);
      const fileName = `${item.name}_${safeShort}_${safePeriod}.xlsx`;
      XLSX.writeFile(wb, fileName);
      downloadedFiles.push(fileName);
    }
  }

  return {
    nextBaoCoNumber: nextCo,
    nextBaoNoNumber: nextNo,
    baoCoCount: baoCoRows.length,
    baoNoCount: baoNoRows.length,
    newCustomerCount: khRows.length,
    newVendorCount: nccRows.length,
    downloadedFiles,
  };
}
