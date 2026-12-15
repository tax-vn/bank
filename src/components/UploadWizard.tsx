import { useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Plus,
  Settings2,
  Upload,
  Users,
} from 'lucide-react';
import type { BankAccount, Company, KeywordCategoryConfig } from '../types';
import { useStorage } from '../contexts/StorageContext';
import {
  parsePartnerListFromRows,
  readExcelOrCsvFile,
  type RawSheetData,
} from '../utils/excelParsers';
import { downloadSampleExcelTemplate } from '../services/storage/sampleDataService';

interface UploadWizardProps {
  company: Company;
  bankAccounts: BankAccount[];
  selectedBankAccount: BankAccount | null;
  partnerCount: number;
  ruleCount: number;
  keywordConfigs: KeywordCategoryConfig[];
  statementFile: RawSheetData | null;
  invoiceFile: RawSheetData | null;
  onSelectBankAccount: (account: BankAccount) => void;
  onBankAccountCreated: (account: BankAccount) => Promise<void>;
  onPartnersUpdated: () => Promise<void>;
  onStatementFileLoaded: (data: RawSheetData) => void;
  onInvoiceFileLoaded: (data: RawSheetData | null) => void;
  onKeywordConfigsChange: (next: KeywordCategoryConfig[]) => void;
  onProceedToMapping: () => void;
  onLoadSampleSession: () => Promise<void>;
  onOpenDrivePicker?: (target: 'STATEMENT' | 'INVOICE' | 'PARTNER') => void;
}

export function UploadWizard({
  company,
  bankAccounts,
  selectedBankAccount,
  partnerCount,
  ruleCount,
  keywordConfigs,
  statementFile,
  invoiceFile,
  onSelectBankAccount,
  onBankAccountCreated,
  onPartnersUpdated,
  onStatementFileLoaded,
  onInvoiceFileLoaded,
  onKeywordConfigsChange,
  onProceedToMapping,
  onLoadSampleSession,
  onOpenDrivePicker,
}: UploadWizardProps) {
  const {
    storageMode,
    workspaceName,
    repos: { bankAccountRepo, partnerRepo },
  } = useStorage();
  const [showQuickBankForm, setShowQuickBankForm] = useState(false);
  const [quickStk, setQuickStk] = useState('');
  const [quickBankName, setQuickBankName] = useState('');
  const [showKeywordEditor, setShowKeywordEditor] = useState(false);
  const [partnerImportMode, setPartnerImportMode] = useState<'UPSERT' | 'REPLACE'>('UPSERT');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const stmtInputRef = useRef<HTMLInputElement>(null);
  const invInputRef = useRef<HTMLInputElement>(null);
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

  const handleFileRead = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'STATEMENT' | 'INVOICE' | 'PARTNER'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const raw = await readExcelOrCsvFile(file);
      if (kind === 'STATEMENT') {
        onStatementFileLoaded(raw);
      } else if (kind === 'INVOICE') {
        onInvoiceFileLoaded(raw);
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
        await onPartnersUpdated();
        setStatusMsg(
          `Đã đồng bộ ${count} đối tượng (${partnerImportMode === 'REPLACE' ? 'Thay thế' : 'Bổ sung'}) vào ${
            storageMode === 'CLOUD' ? workspaceName : 'IndexedDB cục bộ'
          }.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc file Excel/CSV.');
    } finally {
      e.target.value = '';
    }
  };

  const canProceed = Boolean(selectedBankAccount && statementFile);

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

      {/* Bank Account Selection */}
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

      {/* File Upload Grid: Statement + Invoices */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Bank Statement Upload */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                2. File Sao kê Ngân hàng (Bắt buộc)
              </h2>
              <button
                type="button"
                onClick={() => downloadSampleExcelTemplate('SAO_KE')}
                className="flex items-center gap-1 text-[11px] text-blue-700 hover:underline"
              >
                <Download className="w-3 h-3" />
                Tải file mẫu VCB
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Hỗ trợ tự động nhận diện VCB, ACB, BIDV, Sacombank, Techcombank, MB, VietinBank, VPBank và mọi định dạng Excel/CSV. Tự động cắt bỏ tiêu đề thừa và dòng tổng cộng.
            </p>
          </div>

          <input
            ref={stmtInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => void handleFileRead(e, 'STATEMENT')}
            className="hidden"
          />

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => stmtInputRef.current?.click()}
              className={`w-full p-6 border-2 border-dashed rounded-lg text-center transition-colors ${
                statementFile
                  ? 'border-emerald-300 bg-emerald-50/40'
                  : 'border-slate-300 hover:border-blue-500 hover:bg-slate-50'
              }`}
            >
              {statementFile ? (
                <div className="space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                  <div className="text-xs font-semibold text-slate-900">{statementFile.fileName}</div>
                  <div className="text-[11px] text-slate-500">
                    Sheet &ldquo;{statementFile.selectedSheet}&rdquo; · {statementFile.rows.length} dòng thô · Bấm để chọn file khác
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="text-xs font-semibold text-slate-800">
                    Chọn file Sao kê Ngân hàng (.xlsx, .xls, .csv)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Xử lý 100% cục bộ bằng SheetJS ngay trên trình duyệt
                  </div>
                </div>
              )}
            </button>
            {onOpenDrivePicker && (
              <button
                type="button"
                onClick={() => onOpenDrivePicker('STATEMENT')}
                className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Chọn File Sao kê từ Google Drive
              </button>
            )}
          </div>
        </div>

        {/* Invoices Upload */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                3. Bảng kê Hóa đơn Mua vào / Bán ra
              </h2>
              <button
                type="button"
                onClick={() => downloadSampleExcelTemplate('HOA_DON')}
                className="flex items-center gap-1 text-[11px] text-blue-700 hover:underline"
              >
                <Download className="w-3 h-3" />
                Tải file mẫu HĐ
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Tự nhận diện bảng kê xuất từ Tổng cục Thuế, MISA AMIS, MISA SME và Smart Pro (MST, Tên đối tượng, Số HĐ, Ngày HĐ, Tổng tiền, Loại). Dùng đối chiếu 1-1 và gợi ý gộp 1-nhiều.
            </p>
          </div>

          <input
            ref={invInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => void handleFileRead(e, 'INVOICE')}
            className="hidden"
          />

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => invInputRef.current?.click()}
              className={`w-full p-6 border-2 border-dashed rounded-lg text-center transition-colors ${
                invoiceFile
                  ? 'border-emerald-300 bg-emerald-50/40'
                  : 'border-slate-300 hover:border-blue-500 hover:bg-slate-50'
              }`}
            >
              {invoiceFile ? (
                <div className="space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                  <div className="text-xs font-semibold text-slate-900">{invoiceFile.fileName}</div>
                  <div className="text-[11px] text-slate-500">
                    Sheet &ldquo;{invoiceFile.selectedSheet}&rdquo; · {invoiceFile.rows.length} dòng thô · Bấm để thay file
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="text-xs font-semibold text-slate-800">
                    Chọn file Bảng kê Hóa đơn (.xlsx, .xls, .csv)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Có thể bỏ qua nếu kỳ này chỉ hạch toán sao kê theo quy tắc
                  </div>
                </div>
              )}
            </button>
            <div className="flex items-center justify-between gap-2">
              {onOpenDrivePicker && (
                <button
                  type="button"
                  onClick={() => onOpenDrivePicker('INVOICE')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Chọn Bảng kê HĐ từ Google Drive
                </button>
              )}
              {invoiceFile && (
                <button
                  type="button"
                  onClick={() => onInvoiceFileLoaded(null)}
                  className="text-[11px] text-slate-500 hover:text-red-600 whitespace-nowrap px-2"
                >
                  Gỡ file hóa đơn này
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Quick Partner Sync & Tier 1 Keyword Customization */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-slate-600" />
            <div className="text-xs">
              <span className="font-semibold text-slate-900">Danh mục Đối tượng trên máy:</span>{' '}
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
              onChange={(e) => void handleFileRead(e, 'PARTNER')}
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
