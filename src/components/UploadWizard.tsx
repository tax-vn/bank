import { useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Plus,
  Settings2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { BankAccount, Company, KeywordCategoryConfig } from '../types';
import { useStorage } from '../contexts/StorageContext';
import {
  parsePartnerListFromRows,
  readExcelOrCsvFile,
  switchRawSheet,
  type RawSheetData,
} from '../utils/excelParsers';
import { buildAutoPartnerKeywordRules } from '../utils/partnerKeywordGenerator';
import { downloadSampleExcelTemplate } from '../services/storage/sampleDataService';
import type { DriveSpreadsheetTarget } from './GoogleDriveModal';

interface UploadWizardProps {
  company: Company;
  bankAccounts: BankAccount[];
  selectedBankAccount: BankAccount | null;
  partnerCount: number;
  ruleCount: number;
  keywordConfigs: KeywordCategoryConfig[];
  statementFile: RawSheetData | null;
  buyInvoiceFile: RawSheetData | null;
  sellInvoiceFile: RawSheetData | null;
  onSelectBankAccount: (account: BankAccount) => void;
  onBankAccountCreated: (account: BankAccount) => Promise<void>;
  onPartnersUpdated: () => Promise<void>;
  onStatementFileLoaded: (data: RawSheetData) => void;
  onBuyInvoiceFileLoaded: (data: RawSheetData | null) => void;
  onSellInvoiceFileLoaded: (data: RawSheetData | null) => void;
  onKeywordConfigsChange: (next: KeywordCategoryConfig[]) => void;
  onProceedToMapping: () => void;
  onLoadSampleSession: () => Promise<void>;
  onOpenDrivePicker?: (target: DriveSpreadsheetTarget) => void;
}

type UploadKind = 'STATEMENT' | 'INVOICE_BUY' | 'INVOICE_SELL' | 'PARTNER';

function countNonEmptyRows(rows: unknown[][]): number {
  let n = 0;
  for (const row of rows) {
    if (Array.isArray(row) && row.some((c) => String(c ?? '').trim() !== '')) {
      n++;
    }
  }
  return n;
}

export function UploadWizard({
  company,
  bankAccounts,
  selectedBankAccount,
  partnerCount,
  ruleCount,
  keywordConfigs,
  statementFile,
  buyInvoiceFile,
  sellInvoiceFile,
  onSelectBankAccount,
  onBankAccountCreated,
  onPartnersUpdated,
  onStatementFileLoaded,
  onBuyInvoiceFileLoaded,
  onSellInvoiceFileLoaded,
  onKeywordConfigsChange,
  onProceedToMapping,
  onLoadSampleSession,
  onOpenDrivePicker,
}: UploadWizardProps) {
  const {
    storageMode,
    workspaceName,
    repos: { bankAccountRepo, partnerRepo, ruleRepo },
  } = useStorage();
  const [showQuickBankForm, setShowQuickBankForm] = useState(false);
  const [quickStk, setQuickStk] = useState('');
  const [quickBankName, setQuickBankName] = useState('');
  const [showKeywordEditor, setShowKeywordEditor] = useState(false);
  const [partnerImportMode, setPartnerImportMode] = useState<'UPSERT' | 'REPLACE'>('UPSERT');
  const [autoGenPartnerKeywords, setAutoGenPartnerKeywords] = useState(true);
  const [dragActiveSlot, setDragActiveSlot] = useState<UploadKind | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const stmtInputRef = useRef<HTMLInputElement>(null);
  const buyInvInputRef = useRef<HTMLInputElement>(null);
  const sellInvInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);

  const handleQuickAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!quickStk.trim() || !quickBankName.trim()) {
      setErrorMsg('Nhập đủ Số tài khoản và Tên ngân hàng.');
      return;
    }
    try {
      const created = await bankAccountRepo.create({
        companyId: company.id,
        soTaiKhoan: quickStk,
        tenNganHang: quickBankName,
      });
      setQuickStk('');
      setQuickBankName('');
      setShowQuickBankForm(false);
      await onBankAccountCreated(created);
      setStatusMsg(`Đã thêm tài khoản ${created.soTaiKhoan} (${created.tenNganHang}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi thêm tài khoản.');
    }
  };

  const processSelectedFile = async (file: File, kind: UploadKind) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const hint =
        kind === 'INVOICE_BUY'
          ? 'MUA_VAO'
          : kind === 'INVOICE_SELL'
          ? 'BAN_RA'
          : undefined;
      const raw = await readExcelOrCsvFile(file, hint);
      if (kind === 'STATEMENT') {
        onStatementFileLoaded(raw);
      } else if (kind === 'INVOICE_BUY') {
        onBuyInvoiceFileLoaded(raw);
      } else if (kind === 'INVOICE_SELL') {
        onSellInvoiceFileLoaded(raw);
      } else {
        const parsed = parsePartnerListFromRows(raw.rows);
        if (parsed.length === 0) {
          setErrorMsg('File danh mục đối tượng không có dữ liệu hợp lệ.');
          return;
        }
        const count =
          partnerImportMode === 'REPLACE'
            ? await partnerRepo.replaceAll(company.id, parsed)
            : await partnerRepo.bulkUpsert(company.id, parsed);

        let kwMsg = '';
        if (autoGenPartnerKeywords) {
          const [allPts, existingRules] = await Promise.all([
            partnerRepo.listByCompany(company.id),
            ruleRepo.listByCompany(company.id),
          ]);
          const generated = buildAutoPartnerKeywordRules({
            allPartners: allPts,
            targetPartnerCodes:
              partnerImportMode === 'REPLACE' ? undefined : parsed.map((p) => p.maDoiTuong),
            existingRules,
            company,
          });
          if (generated.newRules.length > 0) {
            const savedKw = await ruleRepo.bulkUpsertRules(company.id, generated.newRules);
            kwMsg = ` Tự động tạo ${savedKw} từ khóa đối chiếu cho ${generated.partnersCoveredCount} đối tượng.`;
          }
        }

        await onPartnersUpdated();
        setStatusMsg(
          `Đã đồng bộ ${count} đối tượng (${partnerImportMode === 'REPLACE' ? 'Thay thế' : 'Bổ sung'}) vào ${
            storageMode === 'CLOUD' ? workspaceName : 'IndexedDB cục bộ'
          }.${kwMsg}`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc file Excel/CSV.');
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: UploadKind
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await processSelectedFile(file, kind);
    } finally {
      e.target.value = '';
    }
  };

  const handleDropFile = async (e: React.DragEvent, kind: UploadKind) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActiveSlot(null);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processSelectedFile(file, kind);
  };

  const canProceed = Boolean(selectedBankAccount && statementFile);

  const renderInvoiceSlot = (opts: {
    slotCode: '3A' | '3B';
    kind: 'INVOICE_BUY' | 'INVOICE_SELL';
    title: string;
    subtitle: string;
    templateLabel: string;
    templateType: 'HOA_DON_MUA_VAO' | 'HOA_DON_BAN_RA';
    uploadLabel: string;
    driveLabel: string;
    file: RawSheetData | null;
    inputRef: React.RefObject<HTMLInputElement | null>;
    accent: 'rose' | 'emerald';
    onFileChange: (next: RawSheetData | null) => void;
  }) => {
    const isBuy = opts.kind === 'INVOICE_BUY';
    const isDragging = dragActiveSlot === opts.kind;
    const nonEmptyCount = opts.file ? countNonEmptyRows(opts.file.rows) : 0;

    return (
      <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 flex flex-col justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {isBuy ? (
                <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
              ) : (
                <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <h3 className="text-xs font-semibold text-slate-900 truncate">
                {opts.slotCode}. {opts.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => downloadSampleExcelTemplate(opts.templateType)}
              className="flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" />
              {opts.templateLabel}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">{opts.subtitle}</p>
        </div>

        <input
          ref={opts.inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => void handleFileInputChange(e, opts.kind)}
          className="hidden"
        />

        <div className="space-y-2">
          {opts.file ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActiveSlot(opts.kind);
              }}
              onDragLeave={() => setDragActiveSlot(null)}
              onDrop={(e) => void handleDropFile(e, opts.kind)}
              className={`relative p-3.5 border-2 border-dashed rounded-lg transition-colors ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/60'
                  : 'border-emerald-300 bg-emerald-50/40'
              }`}
            >
              <button
                type="button"
                onClick={() => opts.onFileChange(null)}
                title="Gỡ file này để chọn lại"
                className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-slate-600 hover:text-red-700 bg-white/90 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-md transition-colors"
              >
                <X className="w-3 h-3" />
                Gỡ file
              </button>

              <div className="flex items-start gap-2.5 pr-16">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1.5 flex-1">
                  <div
                    className="text-xs font-semibold text-slate-900 truncate"
                    title={opts.file.fileName}
                  >
                    {opts.file.fileName}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600">
                    {opts.file.sheetNames.length > 1 ? (
                      <label className="inline-flex items-center gap-1">
                        <span>Sheet:</span>
                        <select
                          value={opts.file.selectedSheet}
                          onChange={(e) => {
                            if (!opts.file) return;
                            opts.onFileChange(switchRawSheet(opts.file, e.target.value));
                          }}
                          className="h-6 px-1.5 text-[11px] font-medium bg-white border border-slate-300 rounded text-slate-800 max-w-[160px]"
                        >
                          {opts.file.sheetNames.map((sn) => (
                            <option key={sn} value={sn}>
                              {sn}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span>
                        Sheet: <strong className="text-slate-800">{opts.file.selectedSheet}</strong>
                      </span>
                    )}
                    <span className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {nonEmptyCount} dòng dữ liệu
                    </span>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => opts.inputRef.current?.click()}
                      className="text-[11px] font-medium text-blue-700 hover:underline"
                    >
                      Chọn file khác từ máy tính
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => opts.inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActiveSlot(opts.kind);
              }}
              onDragLeave={() => setDragActiveSlot(null)}
              onDrop={(e) => void handleDropFile(e, opts.kind)}
              className={`w-full px-4 py-5 border-2 border-dashed rounded-lg text-center transition-colors bg-white ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/50'
                  : 'border-slate-300 hover:border-blue-500 hover:bg-slate-50'
              }`}
            >
              <div className="space-y-1.5">
                <Upload className="w-6 h-6 text-slate-400 mx-auto" />
                <div className="text-xs font-semibold text-slate-800">{opts.uploadLabel}</div>
                <div className="text-[11px] text-slate-400">
                  Kéo thả hoặc chọn file (.xlsx, .xls, .csv) · Không bắt buộc
                </div>
              </div>
            </button>
          )}

          {onOpenDrivePicker && (
            <button
              type="button"
              onClick={() => onOpenDrivePicker(opts.kind)}
              className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{opts.driveLabel}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Bước 1: Chọn Tài khoản &amp; Tải dữ liệu Kỳ đối chiếu
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Công ty <span className="font-semibold text-slate-800">{company.tenCongTy}</span>
            {' · '}MST <span className="font-mono tabular-nums">{company.mst}</span>
            {' · '}Chế độ {company.cheDoKeToan}
            {' · '}{partnerCount} đối tượng &amp; {ruleCount} quy tắc ({storageMode === 'CLOUD' ? workspaceName : 'trên máy'})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onLoadSampleSession()}
            className="h-9 px-3.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Nạp nhanh phiên sao kê mẫu (Tháng 11)
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="px-4 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
          {statusMsg}
        </div>
      )}

      {/* 1. Bank Account Selection */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              1. Chọn Tài khoản Ngân hàng đối chiếu
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowQuickBankForm((v) => !v)}
            className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm nhanh tài khoản ngân hàng
          </button>
        </div>

        {showQuickBankForm && (
          <form
            onSubmit={handleQuickAddBank}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Số tài khoản (MISA / Smart Pro) *
              </label>
              <input
                type="text"
                value={quickStk}
                onChange={(e) => setQuickStk(e.target.value)}
                placeholder="VD: 0011004589231"
                className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded bg-white"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Tên ngân hàng *
              </label>
              <input
                type="text"
                value={quickBankName}
                onChange={(e) => setQuickBankName(e.target.value)}
                placeholder="VD: Vietcombank CN Hà Nội"
                className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded bg-white"
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <button
                type="submit"
                className="flex-1 h-8 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
              >
                Lưu TK
              </button>
              <button
                type="button"
                onClick={() => setShowQuickBankForm(false)}
                className="h-8 px-2.5 text-xs text-slate-600 border border-slate-200 bg-white rounded"
              >
                Hủy
              </button>
            </div>
          </form>
        )}

        {bankAccounts.length === 0 ? (
          <div className="p-6 border border-dashed border-slate-300 rounded-lg text-center text-xs text-slate-500">
            Công ty chưa có tài khoản ngân hàng nào. Bấm &ldquo;Thêm nhanh tài khoản ngân hàng&rdquo; ở trên để tạo.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {bankAccounts.map((acc) => {
              const selected = selectedBankAccount?.id === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectBankAccount(acc)}
                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                    selected
                      ? 'border-blue-700 bg-blue-50/50 ring-1 ring-blue-700'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {acc.soTaiKhoan}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">{acc.loaiTien}</span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1 truncate">{acc.tenNganHang}</div>
                  <div className="text-[11px] text-slate-500 mt-2 font-mono">
                    Báo Có: {acc.tienToBaoCo}
                    {String(acc.soTiepTheoBaoCo).padStart(4, '0')} · Báo Nợ: {acc.tienToBaoNo}
                    {String(acc.soTiepTheoBaoNo).padStart(4, '0')}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Bank Statement Upload */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              2. File Sao kê Ngân hàng (Bắt buộc)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hỗ trợ tự động nhận diện VCB, ACB, BIDV, Sacombank, Techcombank, MB, VietinBank, VPBank và mọi định dạng Excel/CSV. Tự động cắt bỏ tiêu đề thừa và dòng tổng cộng.
            </p>
          </div>
          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('SAO_KE')}
            className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Tải file mẫu VCB
          </button>
        </div>

        <input
          ref={stmtInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => void handleFileInputChange(e, 'STATEMENT')}
          className="hidden"
        />

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
          <div className={onOpenDrivePicker ? 'md:col-span-9' : 'md:col-span-12'}>
            {statementFile ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActiveSlot('STATEMENT');
                }}
                onDragLeave={() => setDragActiveSlot(null)}
                onDrop={(e) => void handleDropFile(e, 'STATEMENT')}
                className={`p-4 border-2 border-dashed rounded-lg transition-colors flex flex-wrap items-center justify-between gap-3 ${
                  dragActiveSlot === 'STATEMENT'
                    ? 'border-blue-500 bg-blue-50/50'
                    : 'border-emerald-300 bg-emerald-50/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {statementFile.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 mt-0.5">
                      {statementFile.sheetNames.length > 1 ? (
                        <label className="inline-flex items-center gap-1">
                          <span>Sheet:</span>
                          <select
                            value={statementFile.selectedSheet}
                            onChange={(e) =>
                              onStatementFileLoaded(switchRawSheet(statementFile, e.target.value))
                            }
                            className="h-6 px-1.5 text-[11px] font-medium bg-white border border-slate-300 rounded text-slate-800"
                          >
                            {statementFile.sheetNames.map((sn) => (
                              <option key={sn} value={sn}>
                                {sn}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span>
                          Sheet &ldquo;{statementFile.selectedSheet}&rdquo;
                        </span>
                      )}
                      <span className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums">
                        {countNonEmptyRows(statementFile.rows)} dòng dữ liệu
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => stmtInputRef.current?.click()}
                  className="h-8 px-3 text-xs font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg whitespace-nowrap shrink-0"
                >
                  Đổi file sao kê
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => stmtInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActiveSlot('STATEMENT');
                }}
                onDragLeave={() => setDragActiveSlot(null)}
                onDrop={(e) => void handleDropFile(e, 'STATEMENT')}
                className={`w-full p-5 border-2 border-dashed rounded-lg text-center transition-colors ${
                  dragActiveSlot === 'STATEMENT'
                    ? 'border-blue-500 bg-blue-50/50'
                    : 'border-slate-300 hover:border-blue-500 hover:bg-slate-50'
                }`}
              >
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <FileSpreadsheet className="w-7 h-7 text-slate-400 shrink-0" />
                  <div className="text-center sm:text-left">
                    <div className="text-xs font-semibold text-slate-800">
                      Kéo thả hoặc chọn file Sao kê Ngân hàng (.xlsx, .xls, .csv)
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Xử lý 100% cục bộ bằng SheetJS ngay trên trình duyệt
                    </div>
                  </div>
                </div>
              </button>
            )}
          </div>

          {onOpenDrivePicker && (
            <div className="md:col-span-3 flex items-stretch">
              <button
                type="button"
                onClick={() => onOpenDrivePicker('STATEMENT')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span>Chọn Sao kê từ Google Drive</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Dual Independent Invoice Uploads (3A Buy + 3B Sell) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              3. Bảng kê Hóa đơn Mua vào / Bán ra (Tùy chọn — Tải đồng thời 2 file độc lập)
            </h2>
            <span className="text-[11px] text-slate-500">
              Có thể nạp cả 2 file, chỉ 1 file hoặc bỏ qua nếu chỉ đối chiếu theo quy tắc
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Tương thích trực tiếp file xuất từ cổng{' '}
            <span className="font-mono text-slate-700">hoadondientu.gdt.gov.vn</span>, MISA meInvoice, Viettel S-Invoice, VNPT Invoice, HTKK, MISA AMIS/SME và Smart Pro. Tự động chọn đúng sheet Mua/Bán và lọc bỏ hóa đơn hủy/thay thế.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderInvoiceSlot({
            slotCode: '3A',
            kind: 'INVOICE_BUY',
            title: 'Bảng kê Hóa đơn Mua vào (Đầu vào — Đối chiếu chi tiền)',
            subtitle: 'Chỉ dùng để đối chiếu với các giao dịch Phát sinh Nợ (Chi tiền ra) trên sao kê.',
            templateLabel: 'Tải mẫu HĐ Mua vào',
            templateType: 'HOA_DON_MUA_VAO',
            uploadLabel: 'Chọn file HĐ Mua vào',
            driveLabel: 'Chọn HĐ Mua vào từ Google Drive',
            file: buyInvoiceFile,
            inputRef: buyInvInputRef,
            accent: 'rose',
            onFileChange: onBuyInvoiceFileLoaded,
          })}

          {renderInvoiceSlot({
            slotCode: '3B',
            kind: 'INVOICE_SELL',
            title: 'Bảng kê Hóa đơn Bán ra (Đầu ra — Đối chiếu thu tiền)',
            subtitle: 'Chỉ dùng để đối chiếu với các giao dịch Phát sinh Có (Thu tiền vào) trên sao kê.',
            templateLabel: 'Tải mẫu HĐ Bán ra',
            templateType: 'HOA_DON_BAN_RA',
            uploadLabel: 'Chọn file HĐ Bán ra',
            driveLabel: 'Chọn HĐ Bán ra từ Google Drive',
            file: sellInvoiceFile,
            inputRef: sellInvInputRef,
            accent: 'emerald',
            onFileChange: onSellInvoiceFileLoaded,
          })}
        </div>
      </section>

      {/* Quick Partner Sync & Tier 1 Keyword Customization */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-slate-600" />
            <div className="text-xs">
              <span className="font-semibold text-slate-900">
                Danh mục Đối tượng ({storageMode === 'CLOUD' ? workspaceName : 'trên máy'}):
              </span>{' '}
              <span className="font-mono font-semibold text-blue-700 tabular-nums">
                {partnerCount}
              </span>{' '}
              <span className="text-slate-500">
                đối tượng đã lưu sẵn cho {company.tenVietTat} (tự động dùng lại qua các kỳ)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => downloadSampleExcelTemplate('DM_DOI_TUONG')}
              className="text-[11px] text-slate-600 hover:text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Mẫu DM MISA
            </button>
            <button
              type="button"
              onClick={() => downloadSampleExcelTemplate('SMARTPRO_DMDT')}
              className="text-[11px] text-slate-600 hover:text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Mẫu DMDT Smart Pro
            </button>
            <select
              value={partnerImportMode}
              onChange={(e) => setPartnerImportMode(e.target.value as 'UPSERT' | 'REPLACE')}
              className="h-8 px-2 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="UPSERT">Cập nhật bổ sung (Upsert)</option>
              <option value="REPLACE">Thay thế toàn bộ</option>
            </select>
            <input
              ref={partnerInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleFileInputChange(e, 'PARTNER')}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => partnerInputRef.current?.click()}
              className="h-8 px-3 text-xs font-medium text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              Cập nhật nhanh DM_DoiTuong
            </button>
            {onOpenDrivePicker && (
              <button
                type="button"
                onClick={() => onOpenDrivePicker('PARTNER')}
                className="inline-flex items-center gap-1 h-8 px-3 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded-md whitespace-nowrap shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Nạp DM từ Drive
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowKeywordEditor((v) => !v)}
              className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Từ khóa Tầng 1
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoGenPartnerKeywords}
            onChange={(e) => setAutoGenPartnerKeywords(e.target.checked)}
            className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
          />
          <span>
            Tự động tạo bộ từ khóa nhận diện cho từng KH / NCC khi nạp danh mục (lọc trùng toàn danh mục, không ghi đè quy tắc cũ)
          </span>
        </label>

        {showKeywordEditor && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3">
            {keywordConfigs.map((cfg, idx) => (
              <div key={cfg.category} className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-700">
                  {cfg.label} ({cfg.category})
                </label>
                <input
                  type="text"
                  value={cfg.keywords.join(', ')}
                  onChange={(e) => {
                    const updated = [...keywordConfigs];
                    updated[idx] = {
                      ...cfg,
                      keywords: e.target.value
                        .split(',')
                        .map((s) => s.trim().toUpperCase())
                        .filter(Boolean),
                    };
                    onKeywordConfigsChange(updated);
                  }}
                  className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Primary Action Footer */}
      <div className="flex items-center justify-end gap-3 pt-1">
        <button
          type="button"
          disabled={!canProceed}
          onClick={onProceedToMapping}
          className="h-10 px-6 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Tiếp tục: Kiểm tra Nhận diện Cột &amp; Đối chiếu
        </button>
      </div>
    </div>
  );
}
