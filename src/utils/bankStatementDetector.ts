export type StandardStatementField =
  | 'transactionDate'      // Ngày giao dịch / Ngày hạch toán
  | 'refNo'                // Số chứng từ / Mã giao dịch / Số tham chiếu
  | 'description'          // Diễn giải / Nội dung giao dịch
  | 'debit'                // Phát sinh Nợ (Chi ra / Ghi nợ)
  | 'credit'               // Phát sinh Có (Thu vào / Ghi có)
  | 'amount'               // Cột Số tiền gộp (khi sao kê không tách Nợ/Có)
  | 'dcFlag'               // Cờ Nợ/Có (D/C) đi kèm cột Số tiền gộp
  | 'balance'              // Số dư sau giao dịch
  | 'counterpartyAccount'  // STK đối ứng / TK thụ hưởng / TK người chuyển
  | 'counterpartyName'     // Tên đối ứng / Người thụ hưởng / Đơn vị chuyển
  | 'counterpartyBank';    // Ngân hàng đối ứng

export interface BankProfile {
  bankCode: string;
  bankName: string;
  fileSignatures: string[];
  numberLocale: 'EN' | 'VN' | 'AUTO';
  columnAliases: Record<StandardStatementField, string[]>;
  skipRowKeywords: string[];
}

export interface DetectionResult {
  detectedBankCode: string;
  detectedBankName: string;
  headerRowIndex: number;
  columnMap: Partial<Record<StandardStatementField, number>>;
  confidence: number;
  warnings: string[];
}

export function normalizeHeader(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^a-z0-9\s/().-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMMON_SKIP_KEYWORDS = [
  'so du dau ky', 'so du cuoi ky', 'tong cong', 'tong phat sinh',
  'cong phat sinh', 'tong so tien', 'opening balance', 'closing balance',
  'ending balance', 'beginning balance', 'total debit', 'total credit',
  'subtotal', 'grand total', 'nguoi lap bieu', 'kiem soat', 'giam doc',
];

export const GENERIC_COLUMN_ALIASES: Record<StandardStatementField, string[]> = {
  transactionDate: [
    'ngay giao dich', 'ngay gd', 'ngay hach toan', 'ngay hieu luc',
    'ngay gia tri', 'ngay chung tu', 'ngay ct', 'thoi gian giao dich',
    'ngay/thang', 'transaction date', 'trans date', 'posting date',
    'value date', 'effective date', 'ngay',
  ],
  refNo: [
    'so tham chieu', 'ma giao dich', 'so giao dich', 'so chung tu',
    'so ct', 'so but toan', 'ma tham chieu', 'so lenh', 'so ft',
    'so trace', 'doc no', 'ref no', 'reference', 'transaction id',
    'trans id', 'ft no', 'trace',
  ],
  description: [
    'dien giai', 'noi dung giao dich', 'noi dung thanh toan', 'noi dung chi tiet',
    'noi dung', 'chi tiet giao dich', 'mo ta giao dich', 'mo ta', 'ly do',
    'transactions in detail', 'description', 'narrative', 'remarks',
    'details', 'content',
  ],
  debit: [
    'phat sinh no', 'so tien ghi no', 'ghi no', 'so tien rut',
    'so tien chi', 'tien chi', 'rut ra', 'chi ra', 'debit amount',
    'debit', 'withdrawal', 'dr', 'no',
  ],
  credit: [
    'phat sinh co', 'so tien ghi co', 'ghi co', 'so tien gui',
    'so tien thu', 'tien thu', 'gui vao', 'thu vao', 'credit amount',
    'credit', 'deposit', 'cr', 'co',
  ],
  amount: ['so tien giao dich', 'so tien quy doi', 'so tien', 'amount', 'transaction amount'],
  dcFlag: ['no/co', 'loai giao dich', 'dr/cr', 'd/c', 'debit/credit', 'cr/dr'],
  balance: ['so du sau giao dich', 'so du sau gd', 'so du luy ke', 'so du hien tai', 'so du', 'running balance', 'balance'],
  counterpartyAccount: [
    'so tai khoan doi ung', 'stk doi ung', 'tai khoan doi ung', 'tk doi ung',
    'so tk thu huong', 'tk thu huong', 'so tai khoan thu huong', 'tai khoan nhan',
    'tai khoan chuyen', 'stk nguoi chuyen', 'stk nguoi nhan',
    'counterparty account', 'beneficiary account', 'offset account',
  ],
  counterpartyName: [
    'ten tai khoan doi ung', 'ten doi ung', 'don vi doi ung', 'ten nguoi thu huong',
    'nguoi thu huong', 'ten don vi thu huong', 'ten nguoi chuyen', 'ten nguoi gui',
    'ten don vi chuyen/nhan', 'doi tac', 'counterparty name', 'beneficiary name', 'remitter',
  ],
  counterpartyBank: [
    'ngan hang doi ung', 'ten ngan hang doi ung', 'ngan hang thu huong',
    'ngan hang chuyen', 'ngan hang nhan', 'counterparty bank', 'beneficiary bank',
  ],
};

export const BANK_PROFILES: BankProfile[] = [
  {
    bankCode: 'VCB',
    bankName: 'Vietcombank (VCB DigiBiz / iB@nking)',
    fileSignatures: ['vietcombank', 'ngoai thuong viet nam', 'vcb digibiz', 'sao ke tai khoan'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay hieu luc', 'ngay gd', 'ngay giao dich', 'effective date', 'date'],
      refNo: ['so ct', 'so chung tu', 'doc no', 'so tham chieu', 'teller'],
      debit: ['so tien ghi no', 'ghi no', 'debit', 'phat sinh no'],
      credit: ['so tien ghi co', 'ghi co', 'credit', 'phat sinh co'],
      description: ['noi dung chi tiet', 'dien giai', 'transactions in detail', 'noi dung'],
      balance: ['so du', 'balance'],
      counterpartyAccount: ['tai khoan doi ung', 'so tai khoan doi ung', 'tk doi ung'],
      counterpartyName: ['ten tai khoan doi ung', 'ten doi ung', 'don vi doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'ACB',
    bankName: 'ACB (ACB ONE BIZ)',
    fileSignatures: ['ngan hang tmcp a chau', 'asia commercial', 'acb one', 'acb.com.vn'],
    numberLocale: 'AUTO',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay hieu luc', 'ngay gia tri', 'transaction date'],
      refNo: ['ma giao dich', 'so giao dich', 'so chung tu', 'transaction no'],
      debit: ['rut ra', 'phat sinh no', 'ghi no', 'debit', 'chi'],
      credit: ['gui vao', 'phat sinh co', 'ghi co', 'credit', 'thu'],
      description: ['dien giai', 'noi dung giao dich', 'noi dung', 'description'],
      balance: ['so du', 'so du sau giao dich', 'balance'],
      counterpartyAccount: ['so tai khoan doi ung', 'tk doi ung', 'tai khoan thu huong'],
      counterpartyName: ['ten tai khoan doi ung', 'ten don vi doi ung', 'ten doi ung'],
      counterpartyBank: ['ngan hang doi ung', 'ten ngan hang doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'BIDV',
    bankName: 'BIDV (BIDV iBank)',
    fileSignatures: ['dau tu va phat trien viet nam', 'bidv', 'ibank'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay hach toan', 'ngay gd', 'trans date'],
      refNo: ['so tham chieu', 'so chung tu', 'ma giao dich', 'ref no'],
      debit: ['phat sinh no', 'ghi no', 'debit', 'so tien no'],
      credit: ['phat sinh co', 'ghi co', 'credit', 'so tien co'],
      description: ['mo ta', 'noi dung giao dich', 'dien giai', 'description', 'remark'],
      balance: ['so du', 'so du sau gd', 'balance'],
      counterpartyAccount: ['tai khoan doi ung', 'so tk doi ung', 'stk doi ung'],
      counterpartyName: ['ten tai khoan doi ung', 'ten khach hang doi ung', 'ten doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'SACOMBANK',
    bankName: 'Sacombank (iBanking Doanh nghiệp)',
    fileSignatures: ['sai gon thuong tin', 'sacombank', 'stb'],
    numberLocale: 'AUTO',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay hieu luc', 'ngay gia tri', 'ngay gd'],
      refNo: ['so chung tu', 'so tham chieu', 'ma giao dich', 'so but toan'],
      debit: ['phat sinh no', 'ghi no', 'rut ra', 'debit'],
      credit: ['phat sinh co', 'ghi co', 'gui vao', 'credit'],
      description: ['dien giai', 'noi dung giao dich', 'noi dung', 'mo ta'],
      balance: ['so du', 'so du luy ke', 'balance'],
      counterpartyAccount: ['tai khoan doi ung', 'so tai khoan doi ung', 'tk thu huong'],
      counterpartyName: ['ten tai khoan doi ung', 'ten nguoi thu huong', 'doi tac'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'TCB',
    bankName: 'Techcombank (BusinessOne)',
    fileSignatures: ['ky thuong viet nam', 'techcombank', 'businessone', 'f@st ebank'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay gia tri', 'ngay hach toan', 'transaction date', 'value date'],
      refNo: ['so but toan', 'so tham chieu', 'ma giao dich', 'transaction no', 'ft'],
      debit: ['no', 'ghi no', 'phat sinh no', 'debit'],
      credit: ['co', 'ghi co', 'phat sinh co', 'credit'],
      description: ['chi tiet giao dich', 'dien giai', 'noi dung', 'details', 'description'],
      balance: ['so du', 'balance'],
      counterpartyAccount: ['so tai khoan doi tac', 'tai khoan doi ung', 'counterparty account'],
      counterpartyName: ['ten doi tac', 'doi tac', 'ten tai khoan doi ung', 'counterparty'],
      counterpartyBank: ['ngan hang doi tac', 'ngan hang doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'MB',
    bankName: 'MB Bank (BIZ MBBank)',
    fileSignatures: ['quan doi', 'mb bank', 'mbbank', 'biz mbbank'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay hach toan', 'ngay gd', 'posting date'],
      refNo: ['so but toan', 'ma giao dich', 'so tham chieu', 'so ft', 'reference'],
      debit: ['phat sinh no', 'ghi no', 'chi', 'debit'],
      credit: ['phat sinh co', 'ghi co', 'thu', 'credit'],
      description: ['noi dung', 'noi dung giao dich', 'dien giai', 'description'],
      balance: ['so du', 'so du sau giao dich', 'balance'],
      counterpartyAccount: ['tai khoan doi ung', 'so tai khoan doi ung', 'tk doi ung'],
      counterpartyName: ['ten tai khoan doi ung', 'ten doi ung'],
      counterpartyBank: ['ngan hang doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'CTG',
    bankName: 'VietinBank (eFAST)',
    fileSignatures: ['cong thuong viet nam', 'vietinbank', 'efast'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay hach toan', 'ngay gd', 'transaction date'],
      refNo: ['so giao dich', 'so tham chieu', 'so chung tu', 'transaction id'],
      debit: ['no', 'phat sinh no', 'ghi no', 'debit'],
      credit: ['co', 'phat sinh co', 'ghi co', 'credit'],
      description: ['mo ta giao dich', 'noi dung giao dich', 'dien giai', 'description'],
      balance: ['so du', 'balance'],
      counterpartyAccount: ['so tk doi ung', 'tai khoan doi ung', 'tk doi ung'],
      counterpartyName: ['ten tk doi ung', 'ten doi ung', 'don vi doi ung'],
      counterpartyBank: ['ngan hang doi ung'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
  {
    bankCode: 'VPB',
    bankName: 'VPBank (NEOBiz)',
    fileSignatures: ['viet nam thinh vuong', 'vpbank', 'neobiz'],
    numberLocale: 'EN',
    columnAliases: {
      ...GENERIC_COLUMN_ALIASES,
      transactionDate: ['ngay giao dich', 'ngay gia tri', 'transaction date'],
      refNo: ['ma giao dich', 'so tham chieu', 'reference number'],
      debit: ['ghi no', 'phat sinh no', 'debit'],
      credit: ['ghi co', 'phat sinh co', 'credit'],
      description: ['noi dung giao dich', 'dien giai', 'description'],
      balance: ['so du', 'balance'],
      counterpartyAccount: ['tai khoan doi ung', 'so tai khoan doi ung'],
      counterpartyName: ['ten tai khoan doi ung', 'ten nguoi thu huong'],
    },
    skipRowKeywords: COMMON_SKIP_KEYWORDS,
  },
];

const GENERIC_PROFILE: BankProfile = {
  bankCode: 'GENERIC',
  bankName: 'Ngân hàng Việt Nam (Nhận diện tự động chung)',
  fileSignatures: [],
  numberLocale: 'AUTO',
  columnAliases: GENERIC_COLUMN_ALIASES,
  skipRowKeywords: COMMON_SKIP_KEYWORDS,
};

function scoreHeaderMatch(normalizedCell: string, aliases: string[]): number {
  if (!normalizedCell) return 0;
  for (const alias of aliases) {
    if (normalizedCell === alias) return 100;
    const segments = normalizedCell.split(/[/()|-]/).map((s) => s.trim()).filter(Boolean);
    if (segments.includes(alias)) return 95;
    if (alias.length >= 4 && normalizedCell.includes(alias)) return 80;
  }
  return 0;
}

export function detectBankStatementStructure(rows: unknown[][]): DetectionResult {
  const maxScanRows = Math.min(rows.length, 25);
  const topText = rows.slice(0, Math.min(rows.length, 15)).flat().map(normalizeHeader).join(' ');

  let selectedProfile = GENERIC_PROFILE;
  for (const profile of BANK_PROFILES) {
    if (profile.fileSignatures.some((sig) => topText.includes(sig))) {
      selectedProfile = profile;
      break;
    }
  }

  let bestRowIndex = 0;
  let bestMap: Partial<Record<StandardStatementField, number>> = {};
  let bestScore = -1;

  const fieldsOrder: StandardStatementField[] = [
    'transactionDate', 'description', 'debit', 'credit', 'amount', 'dcFlag',
    'refNo', 'balance', 'counterpartyAccount', 'counterpartyName', 'counterpartyBank',
  ];

  for (let r = 0; r < maxScanRows; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.filter((c) => normalizeHeader(c)).length < 3) continue;

    const currentMap: Partial<Record<StandardStatementField, number>> = {};
    const usedColIndices = new Set<number>();
    let rowTotalScore = 0;

    for (const field of fieldsOrder) {
      let bestColForField = -1;
      let bestColScore = 0;

      for (let c = 0; c < row.length; c++) {
        if (usedColIndices.has(c)) continue;
        const score = scoreHeaderMatch(normalizeHeader(row[c]), selectedProfile.columnAliases[field]);
        if (score > bestColScore) {
          bestColScore = score;
          bestColForField = c;
        }
      }

      if (bestColForField !== -1 && bestColScore >= 80) {
        currentMap[field] = bestColForField;
        usedColIndices.add(bestColForField);
        const weight =
          field === 'transactionDate' || field === 'description' || field === 'debit' || field === 'credit'
            ? 2
            : 1;
        rowTotalScore += bestColScore * weight;
      }
    }

    if (rowTotalScore > bestScore) {
      bestScore = rowTotalScore;
      bestRowIndex = r;
      bestMap = currentMap;
    }
  }

  const warnings: string[] = [];
  if (bestMap.transactionDate === undefined) warnings.push('Chưa nhận diện được cột Ngày giao dịch.');
  if (bestMap.description === undefined) warnings.push('Chưa nhận diện được cột Diễn giải / Nội dung.');
  const hasDebitCredit = bestMap.debit !== undefined && bestMap.credit !== undefined;
  const hasSingleAmount = bestMap.amount !== undefined;
  if (!hasDebitCredit && !hasSingleAmount) {
    warnings.push('Chưa nhận diện được cặp cột Phát sinh Nợ/Có hoặc cột Số tiền.');
  }

  const coreMatched = [
    bestMap.transactionDate !== undefined,
    bestMap.description !== undefined,
    bestMap.debit !== undefined || hasSingleAmount,
    bestMap.credit !== undefined || hasSingleAmount,
  ].filter(Boolean).length;

  return {
    detectedBankCode: selectedProfile.bankCode,
    detectedBankName: selectedProfile.bankName,
    headerRowIndex: bestRowIndex,
    columnMap: bestMap,
    confidence: Math.round((coreMatched / 4) * 100),
    warnings,
  };
}

export function isSkippableStatementRow(row: unknown[]): boolean {
  const joined = row.map(normalizeHeader).join(' ').trim();
  if (!joined) return true;
  return COMMON_SKIP_KEYWORDS.some((kw) => joined.includes(kw));
}

export function parseBankAmount(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;

  let str = String(raw).trim();
  if (!str || str === '-') return 0;

  const isNegative = (str.startsWith('(') && str.endsWith(')')) || str.startsWith('-');
  str = str.replace(/[()VNDvnd\s]/g, '').replace(/^-/, '');

  const lastDot = str.lastIndexOf('.');
  const lastComma = str.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    str = lastComma > lastDot ? str.replace(/\./g, '').replace(',', '.') : str.replace(/,/g, '');
  } else if (lastComma !== -1) {
    const decimals = str.length - lastComma - 1;
    str = decimals === 3 ? str.replace(/,/g, '') : str.replace(',', '.');
  } else if (lastDot !== -1) {
    const decimals = str.length - lastDot - 1;
    if (decimals === 3) str = str.replace(/\./g, '');
  }

  const parsed = parseFloat(str);
  if (Number.isNaN(parsed)) return 0;
  return isNegative ? -Math.abs(parsed) : parsed;
}
