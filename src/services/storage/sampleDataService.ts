import * as XLSX from 'xlsx';
import type { BankAccount, Company, InvoiceRecord, ParsedStatementRow } from '../../types';
import type { IStorageRepositories } from './interfaces';
import { localRepositories } from './local';
import { generateId } from './local/db';
import { parseFlexibleDate } from '../../utils/normalizeVN';

export interface SampleSessionBundle {
  company: Company;
  bankAccount: BankAccount;
  rawStatementRows: unknown[][];
  rawBuyInvoiceRows: unknown[][];
  rawSellInvoiceRows: unknown[][];
  openingBalance: number;
  expectedClosingBalance: number;
}

export function buildSampleStatementRawRows(): unknown[][] {
  return [
    ['NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK) — VCB DigiBiz'],
    ['SAO KÊ TÀI KHOẢN TIỀN GỬI THANH TOÁN (TỪ 01/11/2026 ĐẾN 30/11/2026)'],
    ['Số tài khoản:', '0011004589231', '', 'Loại tiền:', 'VND'],
    ['Đơn vị:', 'CÔNG TY TNHH THIẾT BỊ & GIẢI PHÁP VIỆT HƯNG'],
    [],
    [
      'Ngày hiệu lực',
      'Số CT',
      'Nội dung chi tiết',
      'Số tiền ghi nợ',
      'Số tiền ghi có',
      'Số dư',
      'Tài khoản đối ứng',
      'Tên tài khoản đối ứng',
      'Ngân hàng đối ứng',
    ],
    ['01/11/2026', '', 'Số dư đầu kỳ', '', '', 250000000, '', '', ''],
    // 1. Exact 1-1 Credit match (KH001 Minh Anh)
    [
      '03/11/2026',
      'FT263070112',
      'CTY TNHH TM DV MINH ANH thanh toan HD 0000101',
      0,
      55000000,
      305000000,
      '19033445566011',
      'CONG TY TNHH THUONG MAI DICH VU MINH ANH',
      'Techcombank',
    ],
    // 2. Exact 1-1 Debit match (NCC001 An Phat)
    [
      '05/11/2026',
      'FT263090448',
      'TT HD 0004521 mua linh kien CTY CP THIET BI AN PHAT',
      32450000,
      0,
      272550000,
      '0451000228899',
      'CONG TY CO PHAN THIET BI AN PHAT',
      'Vietcombank',
    ],
    // 3. Tier 1: Bank fee
    [
      '05/11/2026',
      'CHG26309001',
      'Thu phi chuyen tien qua VCB DigiBiz',
      11000,
      0,
      272539000,
      '',
      '',
      '',
    ],
    // 4. Tier 3: Batch payment 1-to-Many (KH002 Sao Mai pays 2 invoices: 18,500,000 + 26,500,000 = 45,000,000)
    [
      '08/11/2026',
      'FT263120881',
      'SAO MAI LOGISTICS chuyen khoan thanh toan cong no thang 10-11',
      0,
      45000000,
      317539000,
      '0071001122334',
      'CONG TY CO PHAN SAO MAI LOGISTICS',
      'Vietcombank',
    ],
    // 5. Tier 2 Exact 1-1 Debit BUT Tax Deduction Risk! (Invoice seller is CTY TNHH VAT LIEU DONG NAM, beneficiary is NGUYEN VAN TUNG personal!)
    [
      '11/11/2026',
      'FT263150223',
      'Thanh toan tien hang HD 0008812 cho anh Tung',
      24200000,
      0,
      293339000,
      '0381000998877',
      'NGUYEN VAN TUNG',
      'MB Bank',
    ],
    // 6. Tier 1: Tax payment
    [
      '15/11/2026',
      'TAX26319001',
      'Nop thue GTGT ky Q3/2026 vao NSNN Kho bac Nha nuoc',
      18650000,
      0,
      274689000,
      '711100001056',
      'KHO BAC NHA NUOC QUAN CAU GIAY',
      'VietinBank',
    ],
    // 7. Partner mapped via Company Rule (Priority 2: KEYWORD/STK) - Advance payment without invoice
    [
      '18/11/2026',
      'FT263220319',
      'HOANG GIA CONSTRUCTION tam ung 30% hop dong lap dat',
      0,
      60000000,
      334689000,
      '115002889900',
      'CTY CP XAY DUNG HOANG GIA',
      'VietinBank',
    ],
    // 8. Partner mapped via Fuzzy Name (Priority 3 - Amber review needed!) - Unmatched invoice deposit
    [
      '20/11/2026',
      'FT263240502',
      'CTY DAI PHAT TELECOM dat coc don hang tu rack',
      0,
      15000000,
      349689000,
      '060199887766',
      'CONG TY DAI PHAT TELECOM',
      'Sacombank',
    ],
    // 9. Missing Partner Code (New customer not in DM_DoiTuong!) - Triggers ValidationBar Error!
    [
      '22/11/2026',
      'FT263260914',
      'CTY TNHH CONG NGHE TAN TIEN thanh toan HD 0000108',
      0,
      29700000,
      379389000,
      '888812345678',
      'CONG TY TNHH CONG NGHE TAN TIEN',
      'ACB',
    ],
    // 10. Tier 1: BHXH
    [
      '25/11/2026',
      'BHXH2632901',
      'Chuyen tien dong BHXH BHYT BHTN thang 11/2026',
      14800000,
      0,
      364589000,
      '902100000112',
      'BAO HIEM XA HOI QUAN CAU GIAY',
      'BIDV',
    ],
    // 11. Tier 1: Salary
    [
      '28/11/2026',
      'SAL26332001',
      'Chi luong thang 11/2026 cho can bo nhan vien theo bang luong',
      68500000,
      0,
      296089000,
      '',
      'NHAN VIEN CONG TY VIET HUNG',
      'Vietcombank',
    ],
    // 12. Tier 1: Bank Interest
    [
      '30/11/2026',
      'INT26334001',
      'Tra lai tien gui khong ky han thang 11/2026',
      0,
      485000,
      296574000,
      '',
      '',
      '',
    ],
    ['30/11/2026', '', 'Tổng phát sinh trong kỳ', 158611000, 205185000, '', '', '', ''],
    ['30/11/2026', '', 'Số dư cuối kỳ', '', '', 296574000, '', '', ''],
  ];
}

export function buildSampleBuyInvoiceRawRows(): unknown[][] {
  return [
    ['BẢNG KÊ HÓA ĐƠN MUA VÀO — CỔNG HÓA ĐƠN ĐIỆN TỬ TỔNG CỤC THUẾ'],
    ['Tên người nộp thuế: CÔNG TY TNHH THIẾT BỊ & GIẢI PHÁP VIỆT HƯNG — MST: 0109283746'],
    ['Kỳ tính thuế: Tháng 11/2026'],
    [],
    [
      'STT',
      'Ký hiệu hóa đơn',
      'Số hóa đơn',
      'Ngày lập',
      'MST người bán',
      'Tên người bán',
      'Tiền hàng chưa thuế',
      'Tiền thuế GTGT',
      'Tổng tiền thanh toán',
      'Trạng thái hóa đơn',
    ],
    [
      1,
      '1C26TAP',
      '0004521',
      '02/11/2026',
      '0107788991',
      'Công ty Cổ phần Thiết bị An Phát',
      29500000,
      2950000,
      32450000,
      'Hóa đơn mới',
    ],
    [
      2,
      '1C26TDN',
      '0008812',
      '09/11/2026',
      '0104455667',
      'Công ty TNHH Vật liệu Đông Nam',
      22000000,
      2200000,
      24200000,
      'Hóa đơn mới',
    ],
    [
      3,
      '1C26TAP',
      '0004522',
      '10/11/2026',
      '0107788991',
      'Công ty Cổ phần Thiết bị An Phát',
      15000000,
      1500000,
      16500000,
      'Đã bị hủy',
    ],
    [
      4,
      '1C26TDN',
      '0008890',
      '26/11/2026',
      '0104455667',
      'Công ty TNHH Vật liệu Đông Nam',
      18000000,
      1800000,
      19800000,
      'Hóa đơn mới',
    ],
    ['', '', '', '', '', 'Tổng cộng', 84500000, 8450000, 92950000, ''],
  ];
}

export function buildSampleSellInvoiceRawRows(): unknown[][] {
  return [
    ['BẢNG KÊ HÓA ĐƠN BÁN RA — CỔNG HÓA ĐƠN ĐIỆN TỬ TỔNG CỤC THUẾ'],
    ['Tên người nộp thuế: CÔNG TY TNHH THIẾT BỊ & GIẢI PHÁP VIỆT HƯNG — MST: 0109283746'],
    ['Kỳ tính thuế: Tháng 11/2026'],
    [],
    [
      'STT',
      'Ký hiệu hóa đơn',
      'Số hóa đơn',
      'Ngày lập',
      'MST người mua',
      'Tên người mua',
      'Tiền hàng chưa thuế',
      'Tiền thuế GTGT',
      'Tổng tiền thanh toán',
      'Trạng thái hóa đơn',
    ],
    [
      1,
      '1C26TVH',
      '0000101',
      '01/11/2026',
      '0105678910',
      'Công ty TNHH Thương mại Dịch vụ Minh Anh',
      50000000,
      5000000,
      55000000,
      'Hóa đơn mới',
    ],
    [
      2,
      '1C26TVH',
      '0000098',
      '20/10/2026',
      '0312233445',
      'Công ty Cổ phần Sao Mai Logistics',
      16818182,
      1681818,
      18500000,
      'Hóa đơn mới',
    ],
    [
      3,
      '1C26TVH',
      '0000104',
      '04/11/2026',
      '0312233445',
      'Công ty Cổ phần Sao Mai Logistics',
      24090909,
      2409091,
      26500000,
      'Hóa đơn mới',
    ],
    [
      4,
      '1C26TVH',
      '0000107',
      '20/11/2026',
      '0109988776',
      'Công ty TNHH Công nghệ Tân Tiến',
      27000000,
      2700000,
      29700000,
      'Đã bị thay thế',
    ],
    [
      5,
      '1C26TVH',
      '0000108',
      '21/11/2026',
      '0109988776',
      'Công ty TNHH Công nghệ Tân Tiến',
      27000000,
      2700000,
      29700000,
      'Hóa đơn thay thế',
    ],
    [
      6,
      '1C26TVH',
      '0000112',
      '27/11/2026',
      '0105678910',
      'Công ty TNHH Thương mại Dịch vụ Minh Anh',
      37272727,
      3727273,
      41000000,
      'Hóa đơn mới',
    ],
    ['', '', '', '', '', 'Tổng cộng', 182181818, 18218182, 200400000, ''],
  ];
}

export function buildSampleInvoiceRawRows(): unknown[][] {
  return [
    ['MST', 'Tên đối tượng', 'Số hóa đơn', 'Ngày hóa đơn', 'Tổng tiền thanh toán', 'Loại'],
    ['0105678910', 'Công ty TNHH Thương mại Dịch vụ Minh Anh', '0000101', '01/11/2026', 55000000, 'Bán ra'],
    ['0107788991', 'Công ty Cổ phần Thiết bị An Phát', '0004521', '02/11/2026', 32450000, 'Mua vào'],
    ['0312233445', 'Công ty Cổ phần Sao Mai Logistics', '0000098', '20/10/2026', 18500000, 'Bán ra'],
    ['0312233445', 'Công ty Cổ phần Sao Mai Logistics', '0000104', '04/11/2026', 26500000, 'Bán ra'],
    ['0104455667', 'Công ty TNHH Vật liệu Đông Nam', '0008812', '09/11/2026', 24200000, 'Mua vào'],
    ['0109988776', 'Công ty TNHH Công nghệ Tân Tiến', '0000108', '21/11/2026', 29700000, 'Bán ra'],
    ['0105678910', 'Công ty TNHH Thương mại Dịch vụ Minh Anh', '0000112', '27/11/2026', 41000000, 'Bán ra'],
  ];
}

export function buildSamplePartnerRawRows(): unknown[][] {
  return [
    ['Mã đối tượng', 'Tên đối tượng', 'Mã số thuế', 'Loại', 'Địa chỉ', 'Điện thoại', 'Nhóm KH, NCC'],
    ['KH001', 'Công ty TNHH Thương mại Dịch vụ Minh Anh', '0105678910', 'KH', 'Số 45 Nguyễn Chí Thanh, Đống Đa, Hà Nội', '02438889900', 'KH_DOANHNGHIEP'],
    ['KH002', 'Công ty Cổ phần Sao Mai Logistics', '0312233445', 'KH', '128 Điện Biên Phủ, Bình Thạnh, TP.HCM', '02839991122', 'KH_DOANHNGHIEP'],
    ['KH003', 'Công ty Cổ phần Xây dựng Hoàng Gia', '0106655443', 'KH', 'Tầng 5 Tòa nhà Sông Đà, Nam Từ Liêm, Hà Nội', '02437776655', 'KH_DUAN'],
    ['KH004', 'Công ty TNHH Viễn thông Đại Phát Telecom', '0318877665', 'KH_NCC', '92 Cộng Hòa, Tân Bình, TP.HCM', '02838112233', 'DOI_TAC'],
    ['NCC001', 'Công ty Cổ phần Thiết bị An Phát', '0107788991', 'NCC', 'Số 18 Thái Hà, Đống Đa, Hà Nội', '02435554433', 'NCC_THIETBI'],
    ['NCC002', 'Công ty TNHH Vật liệu Đông Nam', '0104455667', 'NCC', 'KCN Quang Minh, Mê Linh, Hà Nội', '02436667788', 'NCC_VATLIEU'],
  ];
}

export async function createSampleCompanyAndData(
  repos: IStorageRepositories = localRepositories
): Promise<SampleSessionBundle> {
  const { companyRepo, bankAccountRepo, partnerRepo, ruleRepo } = repos;
  const sampleMst = '0109283746';
  let company = await companyRepo.getByMst(sampleMst);

  if (!company) {
    company = await companyRepo.create({
      mst: sampleMst,
      tenCongTy: 'Công ty TNHH Thiết Bị & Giải Pháp Việt Hưng',
      tenVietTat: 'VIETHUNG',
      cheDoKeToan: 'TT99',
    });
  }

  const existingAccounts = await bankAccountRepo.listByCompany(company.id);
  let vcbAccount = existingAccounts.find((a) => a.soTaiKhoan === '0011004589231');
  if (!vcbAccount) {
    vcbAccount = await bankAccountRepo.create({
      companyId: company.id,
      soTaiKhoan: '0011004589231',
      tenNganHang: 'Ngân hàng TMCP Ngoại Thương Việt Nam (Vietcombank)',
      loaiTien: 'VND',
      tyGiaMacDinh: 1,
      tienToBaoCo: 'NTT',
      soTiepTheoBaoCo: 1,
      tienToBaoNo: 'UNC',
      soTiepTheoBaoNo: 1,
      phuongThucThanhToanMacDinh: 'Ủy nhiệm chi',
    });
  }

  const hasAcb = existingAccounts.some((a) => a.soTaiKhoan === '1688990022');
  if (!hasAcb) {
    await bankAccountRepo.create({
      companyId: company.id,
      soTaiKhoan: '1688990022',
      tenNganHang: 'Ngân hàng TMCP Á Châu (ACB)',
      loaiTien: 'VND',
      tyGiaMacDinh: 1,
      tienToBaoCo: 'NTT_ACB',
      soTiepTheoBaoCo: 1,
      tienToBaoNo: 'UNC_ACB',
      soTiepTheoBaoNo: 1,
      phuongThucThanhToanMacDinh: 'Ủy nhiệm chi',
    });
  }

  // Upsert 6 core partners (intentionally omit "Công ty TNHH Công nghệ Tân Tiến" to showcase Missing Partner + Quick Create!)
  await partnerRepo.bulkUpsert(company.id, [
    {
      maDoiTuong: 'KH001',
      mst: '0105678910',
      tenDoiTuong: 'Công ty TNHH Thương mại Dịch vụ Minh Anh',
      loai: 'KH',
      diaChi: 'Số 45 Nguyễn Chí Thanh, Đống Đa, Hà Nội',
      dienThoai: '02438889900',
      nhomKhNcc: 'KH_DOANHNGHIEP',
    },
    {
      maDoiTuong: 'KH002',
      mst: '0312233445',
      tenDoiTuong: 'Công ty Cổ phần Sao Mai Logistics',
      loai: 'KH',
      diaChi: '128 Điện Biên Phủ, Bình Thạnh, TP.HCM',
      dienThoai: '02839991122',
      nhomKhNcc: 'KH_DOANHNGHIEP',
    },
    {
      maDoiTuong: 'KH003',
      mst: '0106655443',
      tenDoiTuong: 'Công ty Cổ phần Xây dựng Hoàng Gia',
      loai: 'KH',
      diaChi: 'Tầng 5 Tòa nhà Sông Đà, Nam Từ Liêm, Hà Nội',
      dienThoai: '02437776655',
      nhomKhNcc: 'KH_DUAN',
    },
    {
      maDoiTuong: 'KH004',
      mst: '0318877665',
      tenDoiTuong: 'Công ty TNHH Viễn thông Đại Phát Telecom',
      loai: 'KH_NCC',
      diaChi: '92 Cộng Hòa, Tân Bình, TP.HCM',
      dienThoai: '02838112233',
      nhomKhNcc: 'DOI_TAC',
    },
    {
      maDoiTuong: 'NCC001',
      mst: '0107788991',
      tenDoiTuong: 'Công ty Cổ phần Thiết bị An Phát',
      loai: 'NCC',
      diaChi: 'Số 18 Thái Hà, Đống Đa, Hà Nội',
      dienThoai: '02435554433',
      nhomKhNcc: 'NCC_THIETBI',
    },
    {
      maDoiTuong: 'NCC002',
      mst: '0104455667',
      tenDoiTuong: 'Công ty TNHH Vật liệu Đông Nam',
      loai: 'NCC',
      diaChi: 'KCN Quang Minh, Mê Linh, Hà Nội',
      dienThoai: '02436667788',
      nhomKhNcc: 'NCC_VATLIEU',
    },
  ]);

  // Seed 1 company mapping rule so Priority 2 (Blue) is demonstrated on Hoang Gia Construction
  await ruleRepo.bulkUpsertRules(company.id, [
    {
      pattern: 'HOANG GIA CONSTRUCTION',
      matchType: 'KEYWORD',
      maDoiTuong: 'KH003',
      tkNoGoiY: '1121',
      tkCoGoiY: '131',
    },
  ]);

  return {
    company,
    bankAccount: vcbAccount,
    rawStatementRows: buildSampleStatementRawRows(),
    rawBuyInvoiceRows: buildSampleBuyInvoiceRawRows(),
    rawSellInvoiceRows: buildSampleSellInvoiceRawRows(),
    openingBalance: 250000000,
    expectedClosingBalance: 296574000,
  };
}

export function downloadSampleExcelTemplate(
  type:
    | 'SAO_KE'
    | 'HOA_DON'
    | 'HOA_DON_MUA_VAO'
    | 'HOA_DON_BAN_RA'
    | 'DM_DOI_TUONG'
    | 'SMARTPRO_DMDT'
): void {
  const wb = XLSX.utils.book_new();
  if (type === 'SAO_KE') {
    const ws = XLSX.utils.aoa_to_sheet(buildSampleStatementRawRows());
    XLSX.utils.book_append_sheet(wb, ws, 'SaoKe_VCB');
    XLSX.writeFile(wb, 'Mau_SaoKe_VCB_Thang11.xlsx');
  } else if (type === 'HOA_DON_MUA_VAO') {
    const ws = XLSX.utils.aoa_to_sheet(buildSampleBuyInvoiceRawRows());
    XLSX.utils.book_append_sheet(wb, ws, 'HD_MuaVao');
    XLSX.writeFile(wb, 'Mau_BangKe_HD_MuaVao.xlsx');
  } else if (type === 'HOA_DON_BAN_RA') {
    const ws = XLSX.utils.aoa_to_sheet(buildSampleSellInvoiceRawRows());
    XLSX.utils.book_append_sheet(wb, ws, 'HD_BanRa');
    XLSX.writeFile(wb, 'Mau_BangKe_HD_BanRa.xlsx');
  } else if (type === 'HOA_DON') {
    const ws = XLSX.utils.aoa_to_sheet(buildSampleInvoiceRawRows());
    XLSX.utils.book_append_sheet(wb, ws, 'BangKe_HoaDon');
    XLSX.writeFile(wb, 'Mau_HoaDon_Thang11.xlsx');
  } else if (type === 'SMARTPRO_DMDT') {
    const spRows = [
      ['MA_DT', 'TEN_DT', 'MA_SO_THUE', 'DIA_CHI', 'DIEN_THOAI', 'LOAI_DT', 'TK_CONG_NO', 'NHOM_DT'],
      ['KH001', 'Công ty TNHH Thương mại Dịch vụ Minh Anh', '0105678910', 'Số 45 Nguyễn Chí Thanh, Đống Đa, Hà Nội', '02438889900', 'KH', '131', 'KH_DN'],
      ['NCC001', 'Công ty Cổ phần Thiết bị An Phát', '0107788991', 'Số 18 Thái Hà, Đống Đa, Hà Nội', '02435554433', 'NCC', '331', 'NCC_TB'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(spRows);
    XLSX.utils.book_append_sheet(wb, ws, 'DMDT_SmartPro');
    XLSX.writeFile(wb, 'Mau_DMDT_SmartPro.xlsx');
  } else {
    const ws = XLSX.utils.aoa_to_sheet(buildSamplePartnerRawRows());
    XLSX.utils.book_append_sheet(wb, ws, 'DM_DoiTuong');
    XLSX.writeFile(wb, 'Mau_DM_DoiTuong_MISA.xlsx');
  }
}

export function buildSampleParsedObjects(): {
  invoices: InvoiceRecord[];
  statements: ParsedStatementRow[];
} {
  const invRaw = buildSampleInvoiceRawRows().slice(1);
  const invoices: InvoiceRecord[] = invRaw.map((r) => {
    const d = parseFlexibleDate(r[3]);
    return {
      id: generateId(),
      mst: String(r[0]),
      tenDoiTuong: String(r[1]),
      soHoaDon: String(r[2]),
      ngayHoaDon: d.display,
      ngayTimestamp: d.timestamp,
      tongTien: Number(r[4]),
      loai: String(r[5]).includes('Mua') ? 'MUA_VAO' : 'BAN_RA',
    };
  });
  return { invoices, statements: [] };
}
