import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  Download,
  FileSpreadsheet,
  HardDrive,
  Layers,
  Palette,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';

interface UserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type GuideSectionId =
  | 'OVERVIEW'
  | 'COMPANIES'
  | 'WORKFLOW'
  | 'VALIDATION'
  | 'MISA_EXPORT'
  | 'CLOUD_FIREBASE'
  | 'BRANDING'
  | 'BACKUP_FAQ';

const SECTIONS: { id: GuideSectionId; label: string; icon: typeof BookOpen }[] = [
  { id: 'OVERVIEW', label: '01. Tổng quan & 2 Luồng', icon: ShieldCheck },
  { id: 'COMPANIES', label: '02. Đa công ty & Danh mục', icon: Building2 },
  { id: 'WORKFLOW', label: '03. Quy trình Đối chiếu', icon: Layers },
  { id: 'VALIDATION', label: '04. Định khoản & 3 Chốt lỗi', icon: BookOpen },
  { id: 'MISA_EXPORT', label: '05. Xuất MISA & Smart Pro', icon: FileSpreadsheet },
  { id: 'CLOUD_FIREBASE', label: '06. Online, Gmail & Firebase', icon: BarChart3 },
  { id: 'BRANDING', label: '07. Giao diện & Logo riêng', icon: Palette },
  { id: 'BACKUP_FAQ', label: '08. Sao lưu, Drive & FAQ', icon: HardDrive },
];

export function UserGuideModal({ isOpen, onClose }: UserGuideModalProps) {
  const [section, setSection] = useState<GuideSectionId>('OVERVIEW');

  if (!isOpen) return null;

  const handleDownloadHtmlGuide = async () => {
    try {
      const res = await fetch('./HUONG_DAN_SU_DUNG.html');
      if (!res.ok) throw new Error('Không tải được file hướng dẫn HTML.');
      const html = await res.text();
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'HuongDanSuDung_SoNganHangPro.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      const a = document.createElement('a');
      a.href = './HUONG_DAN_SU_DUNG.html';
      a.download = 'HuongDanSuDung_SoNganHangPro.html';
      a.click();
    }
  };

  const handlePrintCurrentGuide = () => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = './HUONG_DAN_SU_DUNG.html';
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => document.body.removeChild(iframe), 1500);
      }
    };
    document.body.appendChild(iframe);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Hướng dẫn Sử dụng Ứng dụng (Phiên bản mới nhất)
              </h2>
              <p className="text-xs text-slate-500">
                Chạy song song Lưu tại máy &amp; Online Firebase · Tải riêng HĐ Mua vào / Bán ra · Tích hợp Google Drive · Chuẩn TT99 / TT200 / TT133 (MISA AMIS, MISA SME, Smart Pro).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadHtmlGuide()}
              className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Tải file Hướng dẫn (.html)
            </button>
            <button
              type="button"
              onClick={handlePrintCurrentGuide}
              className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              In / Lưu PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Sidebar */}
          <nav className="md:w-64 border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/70 p-3 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0">
            {SECTIONS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg text-left transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-blue-800 border border-slate-200 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6 text-sm text-slate-700 space-y-4 leading-relaxed">
            {/* 01. OVERVIEW */}
            {section === 'OVERVIEW' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  01. Tổng quan &amp; 2 Luồng Lưu Trữ Song Song
                </h3>
                <p className="text-xs text-slate-600">
                  Ứng dụng chuyên biệt cho kế toán doanh nghiệp và công ty dịch vụ kế toán Việt Nam, hỗ trợ linh hoạt đồng thời <strong>2 chế độ lưu trữ</strong> mà giữ nguyên toàn bộ nghiệp vụ đối chiếu và xuất file Excel chuẩn Import:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Luồng 1 — Lưu tại máy (Cục bộ — Mặc định)
                    </div>
                    <p className="text-slate-600">
                      Mở đường link là sử dụng ngay không cần đăng nhập. Toàn bộ hồ sơ công ty, danh mục đối tượng và quy tắc được lưu trực tiếp trong trình duyệt (<strong>IndexedDB</strong>), đọc/xuất Excel hoàn toàn tại máy tính cá nhân.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/50 space-y-1.5">
                    <div className="font-semibold text-emerald-900">
                      Luồng 2 — Online dùng chung (Firebase Cloud Firestore)
                    </div>
                    <p className="text-emerald-900/80">
                      Dành cho nhóm kế toán nhiều máy cùng làm việc chung dữ liệu. Bấm <strong>Đăng nhập Online</strong> bằng tài khoản Gmail đã được quản trị viên cấp quyền để đồng bộ danh mục, quy tắc, số chứng từ tự động và quản lý kho dữ liệu Firebase.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-slate-200 bg-white">
                    <div className="font-semibold text-slate-900 mb-1">Tải riêng HĐ Mua vào &amp; Bán ra</div>
                    Nạp đồng thời 2 bảng kê hóa đơn đầu vào/đầu ra độc lập, tự động lọc hóa đơn hủy/thay thế và khóa chặt chiều thu chi.
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 bg-white">
                    <div className="font-semibold text-slate-900 mb-1">Tích hợp Google Drive</div>
                    Chọn trực tiếp file sao kê, hóa đơn, danh mục từ Drive và lưu file kết quả Excel hoặc file sao lưu <code>.json</code> lên Drive.
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 bg-white">
                    <div className="font-semibold text-slate-900 mb-1">Chuẩn MISA AMIS, SME &amp; Smart Pro</div>
                    Hỗ trợ tách sẵn Phiếu Thu/Chi tiền mặt (<code>PT/PC</code>) cho giao dịch nộp/rút tiền mặt và ép kiểu chuỗi giữ nguyên số 0 đầu MST/STK.
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>Khuyên dùng khi mới làm quen:</strong> Bấm nút <strong>“Tạo 1 công ty dữ liệu mẫu”</strong> (hoặc <em>Nạp nhanh phiên sao kê mẫu</em> ở Bước 1). Bộ dữ liệu mẫu đã tích hợp sẵn cả file Sao kê VCB, file HĐ Mua vào và file HĐ Bán ra (gồm cả dòng hóa đơn bị hủy/thay thế) để bạn kiểm thử đầy đủ quy trình.
                </div>
              </>
            )}

            {/* 02. COMPANIES */}
            {section === 'COMPANIES' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  02. Quản lý Đa Công Ty &amp; Đồng bộ Danh mục Đối tượng
                </h3>
                <ol className="list-decimal pl-5 space-y-2.5 text-xs">
                  <li>
                    <strong>Tạo hồ sơ công ty:</strong> Bấm <strong>Quản trị CT</strong> (hoặc mở danh sách công ty ở góc trên trái → <strong>+ Thêm công ty mới</strong>), nhập <code className="font-mono bg-slate-100 px-1 rounded">MST</code> (duy nhất), <em>Tên viết tắt</em> (dùng để tự loại bỏ tên công ty mình ở đầu diễn giải sao kê), <em>Tên đầy đủ</em> và chọn Chế độ kế toán <strong>Thông tư 99/2025 (Mới nhất)</strong>, <strong>TT200</strong> hoặc <strong>TT133</strong>.
                  </li>
                  <li>
                    <strong>Cô lập tuyệt đối khi đổi công ty / đổi chế độ:</strong> Mỗi khi chuyển công ty hoặc chuyển giữa <em>Lưu tại máy ↔ Online</em>, ứng dụng lập tức làm sạch phiên đối chiếu cũ để tránh lẫn lộn chứng từ giữa các doanh nghiệp.
                  </li>
                  <li>
                    <strong>Khai báo nhiều Tài khoản ngân hàng &amp; Bộ đếm chứng từ:</strong> Vào <strong>Quản trị CT → Tài khoản Ngân hàng</strong>. Nhập chính xác <strong>Số tài khoản</strong>, tiền tố &amp; số chứng từ tiếp theo cho Báo Có (<code className="font-mono">NTT</code>), Báo Nợ (<code className="font-mono">UNC</code>) cùng số tiếp theo cho Phiếu Thu (<code className="font-mono">PT</code>) và Phiếu Chi (<code className="font-mono">PC</code>).
                  </li>
                  <li>
                    <strong>Đồng bộ Danh mục Đối tượng (Từ máy tính hoặc Google Drive):</strong> Tự nhận diện file danh mục xuất từ <strong>MISA AMIS, MISA SME</strong> và <strong>Smart Pro (<code>DMDT</code>)</strong> theo chế độ <em>Cập nhật bổ sung (Upsert)</em> hoặc <em>Thay thế toàn bộ</em>.
                  </li>
                </ol>
              </>
            )}

            {/* 03. WORKFLOW */}
            {section === 'WORKFLOW' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  03. Quy trình Đối chiếu Sao kê 5 Bước (Nâng cấp 2 Bảng kê Hóa đơn)
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Bước 1 — Chọn Tài khoản &amp; Nạp File (Sao kê + 2 Ô Hóa đơn 3A / 3B)
                    </div>
                    <p className="text-slate-600">
                      Chọn tài khoản ngân hàng, tải lên <strong>File Sao kê Ngân hàng</strong> (kéo thả từ máy hoặc chọn từ Google Drive; nếu có nhiều sheet cho phép đổi sheet ngay tại ô).
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-slate-600">
                      <li>
                        <strong>Ô 3A — Bảng kê HĐ Mua vào (Đầu vào — Đối chiếu chi tiền):</strong> Có nút <em>Tải mẫu HĐ Mua vào</em>, chọn file từ máy/Drive, tự ưu tiên chọn sheet chứa chữ <code>Mua</code> và có nút <code>X</code> gỡ file.
                      </li>
                      <li>
                        <strong>Ô 3B — Bảng kê HĐ Bán ra (Đầu ra — Đối chiếu thu tiền):</strong> Có nút <em>Tải mẫu HĐ Bán ra</em>, chọn file từ máy/Drive, tự ưu tiên chọn sheet chứa chữ <code>Ban</code> và có nút <code>X</code> gỡ file.
                      </li>
                      <li>
                        <strong>Linh hoạt hoàn toàn:</strong> Có thể tải lên cả 2 file, chỉ 1 file Mua vào, chỉ 1 file Bán ra hoặc bỏ qua cả 2 nếu kỳ này chỉ hạch toán theo quy tắc.
                      </li>
                    </ul>
                  </div>

                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Bước 2 — Ánh xạ Cột Độc lập &amp; Tự động Lọc Hóa đơn Hủy / Dòng Tổng cộng
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-slate-600">
                      <li>
                        <strong>Sao kê ngân hàng:</strong> Tự nhận diện VCB, ACB, BIDV, Sacombank, Techcombank, MB Bank, VietinBank, VPBank; cắt dòng tiêu đề thừa, loại dòng số dư/tổng phát sinh và lưu cấu hình cột cho tài khoản.
                      </li>
                      <li>
                        <strong>HĐ Mua vào &amp; HĐ Bán ra cấu hình riêng:</strong> Tự quét 15 dòng đầu để bỏ tiêu đề bảng kê từ <code>hoadondientu.gdt.gov.vn</code>, MISA meInvoice, Viettel S-Invoice, VNPT, HTKK; ưu tiên đúng <em>MST/Tên người bán</em> (cho Mua vào) và <em>MST/Tên người mua</em> (cho Bán ra).
                      </li>
                      <li>
                        <strong>Chế độ Tự cộng Tiền hàng + Thuế GTGT:</strong> Nếu file bảng kê không có cột Tổng tiền thanh toán, chỉ cần bật tùy chọn <em>“Tự cộng Tiền chưa thuế + Tiền thuế GTGT”</em>.
                      </li>
                      <li>
                        <strong>Tự động lọc rác:</strong> Loại bỏ dòng <em>Tổng cộng</em> và các hóa đơn có trạng thái <em>Đã bị hủy / Đã bị thay thế / Xóa bỏ</em> (vẫn giữ nguyên <em>Hóa đơn thay thế</em> hợp lệ), hiển thị rõ số lượng đã loại bỏ.
                      </li>
                    </ul>
                  </div>

                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Bước 3 — Làm sạch Diễn giải, Tách Số HĐ &amp; Đối chiếu 3 Tầng Khóa Chiều Tiền
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-slate-600">
                      <li>
                        <strong>Tiền xử lý diễn giải thông minh:</strong> Tự cắt đuôi ngày giờ/mã trace ngân hàng (<code>-ddmmyy-hh:mm:ss ...</code>), xóa tên công ty mình ở đầu câu và trích xuất tên đối tác gợi ý (<code>counterpartyHint</code>).
                      </li>
                      <li>
                        <strong>Tách nhiều số HĐ &amp; Tránh bẫy Hợp đồng:</strong> Nhận diện 1 hoặc nhiều số hóa đơn (<code>HD 50</code>, <code>CAC HD 263, 264, 284</code>, <code>HD SO 10 &amp; 11</code>), tự xóa số <code>0</code> ở đầu; đồng thời tự loại trừ <code>HD VAY / VAY XE / TIN DUNG / THUE / LAO DONG / KINH TE</code> để không nhầm Hợp đồng thành Hóa đơn.
                      </li>
                      <li>
                        <strong>Tầng 1 (Không hóa đơn):</strong> Phân loại Phí, Lãi, Thuế, Trả nợ vay, BHXH, Lương, Nộp/Rút tiền mặt, Chuyển nội bộ.
                      </li>
                      <li>
                        <strong>Tầng 2 &amp; Tầng 3 (Khóa chặt chiều tiền):</strong> HĐ <strong>Mua vào</strong> chỉ khớp dòng <strong>Chi tiền (Nợ)</strong>; HĐ <strong>Bán ra</strong> chỉ khớp dòng <strong>Thu tiền (Có)</strong> — hỗ trợ khớp 1-1 chính xác và gợi ý thanh toán gộp 1-nhiều / thanh toán nhiều đợt.
                      </li>
                      <li>
                        <strong>Ánh xạ mã 3 lớp &amp; Học hàng loạt:</strong> Ưu tiên 1 (Xanh lá — MST HĐ) → Ưu tiên 2 (Xanh dương — Quy tắc công ty) → Ưu tiên 3 (Xanh nhạt/Vàng — Khớp tên đối tác gợi ý). Bấm <strong>Áp dụng cho dòng tương tự</strong> hoặc <strong>Học quy tắc hàng loạt</strong> để tự động hóa cho các kỳ sau.
                      </li>
                    </ul>
                  </div>
                </div>
              </>
            )}

            {/* 04. VALIDATION */}
            {section === 'VALIDATION' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  04. Định khoản Tự động &amp; 3 Chốt Kiểm Soát Lỗi
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Nghiệp vụ</th>
                        <th className="py-2 px-3 font-semibold text-blue-800">TT99/2025 (Mới)</th>
                        <th className="py-2 px-3 font-semibold">TT200/2014</th>
                        <th className="py-2 px-3 font-semibold">TT133/2016</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      <tr>
                        <td className="py-2 px-3 font-sans">Thu tiền khách hàng</td>
                        <td className="py-2 px-3">1121 / 131</td>
                        <td className="py-2 px-3">1121 / 131</td>
                        <td className="py-2 px-3">1121 / 131</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Trả tiền nhà cung cấp</td>
                        <td className="py-2 px-3">331 / 1121</td>
                        <td className="py-2 px-3">331 / 1121</td>
                        <td className="py-2 px-3">331 / 1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Nộp tiền mặt vào TK / Rút tiền mặt</td>
                        <td className="py-2 px-3">1121/1111 · 1111/1121</td>
                        <td className="py-2 px-3">1121/1111 · 1111/1121</td>
                        <td className="py-2 px-3">1121/1111 · 1111/1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Phí chuyển khoản / QL TK</td>
                        <td className="py-2 px-3">6427 / 1121</td>
                        <td className="py-2 px-3">6427 / 1121</td>
                        <td className="py-2 px-3">6422 / 1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Lãi tiền gửi không kỳ hạn</td>
                        <td className="py-2 px-3">1121 / 515</td>
                        <td className="py-2 px-3">1121 / 515</td>
                        <td className="py-2 px-3">1121 / 515</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Thuế, phí &amp; lệ phí môn bài</td>
                        <td className="py-2 px-3">33311, 3334, 3339</td>
                        <td className="py-2 px-3">33311, 3334, 3338</td>
                        <td className="py-2 px-3">33311, 3334, 3338</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Trả gốc nợ vay ngân hàng</td>
                        <td className="py-2 px-3">341 / 1121</td>
                        <td className="py-2 px-3">3411 / 1121</td>
                        <td className="py-2 px-3">341 / 1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">BHXH &amp; Chi trả lương</td>
                        <td className="py-2 px-3">3383, 334 / 1121</td>
                        <td className="py-2 px-3">3383, 3341 / 1121</td>
                        <td className="py-2 px-3">3383, 334 / 1121</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-slate-500">
                  Theo <strong>Thông tư 99/2025/TT-BTC</strong> (áp dụng từ 01/01/2026 thay thế TT200): TK 112 là <em>Tiền gửi không kỳ hạn</em>, TK 334 hạch toán linh hoạt không ép chi tiết cấp 2, lệ phí môn bài/phí lệ phí khác ghi vào TK 3339.
                </p>

                <div className="space-y-2 text-xs pt-1">
                  <div className="font-semibold text-slate-900">3 Chốt kiểm soát bắt buộc trên Thanh kiểm soát:</div>
                  <ol className="list-decimal pl-5 space-y-1.5 text-slate-600">
                    <li>
                      <strong>Đối chiếu số dư PDF ngân hàng:</strong> Nhập <em>Số dư đầu kỳ</em> và <em>Số dư cuối kỳ PDF</em>. Nếu <code className="font-mono">Đầu kỳ + Tổng Có - Tổng Nợ ≠ Cuối kỳ</code>, hệ thống báo đỏ ngay lập tức.
                    </li>
                    <li>
                      <strong>Kiểm tra bắt buộc mã công nợ:</strong> Mọi dòng dùng TK <code className="font-mono">131</code>, <code className="font-mono">331</code>, <code className="font-mono">141</code> nhưng trống mã hoặc sai mã sẽ bị gắn cờ đỏ (bấm vào cảnh báo để lọc nhanh).
                    </li>
                    <li>
                      <strong>Cảnh báo rủi ro khấu trừ thuế GTGT:</strong> Phát hiện các lệnh chi khớp số tiền hóa đơn mua vào nhưng tên người thụ hưởng trên sao kê lệch hoàn toàn với tên người bán trên hóa đơn.
                    </li>
                  </ol>
                </div>
              </>
            )}

            {/* 05. MISA EXPORT */}
            {section === 'MISA_EXPORT' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  05. Xuất Excel, Tách Phiếu Thu/Chi &amp; Thứ tự Import (MISA AMIS / SME / Smart Pro)
                </h3>
                <p className="text-xs text-slate-600">
                  Trong hộp thoại Xuất Excel, chọn đúng <strong>Phần mềm kế toán đích</strong>, chọn tải về máy (1 file tổng hợp hoặc từng file riêng) hoặc bấm <strong>Lưu lên Google Drive</strong>. Các giao dịch <em>Nộp tiền mặt vào ngân hàng (1121/1111)</em> và <em>Rút tiền mặt về quỹ (1111/1121)</em> được tự động hỗ trợ tách thành <strong>Phiếu Chi (PC)</strong> / <strong>Phiếu Thu (PT)</strong> để tránh trùng sổ quỹ:
                </p>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">1. MISA AMIS Kế toán (Online)</div>
                    <p className="text-slate-600">
                      Import trước <code className="font-mono">MISA_DM_KhachHang</code> &amp; <code className="font-mono">MISA_DM_NhaCungCap</code> (nếu có mới) → nạp <code className="font-mono">MISA_ThuTienGui_BaoCo</code> &amp; <code className="font-mono">MISA_ChiTienGui_BaoNo</code> tại phân hệ <em>Tiền gửi</em> → nạp thêm sheet <em>Phiếu Thu / Phiếu Chi tiền mặt</em> (nếu có phát sinh nộp/rút tiền mặt) tại phân hệ <em>Tiền mặt</em>.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">2. MISA SME.NET (Desktop)</div>
                    <p className="text-slate-600">
                      Hỗ trợ chọn cột <em>Hiển thị trên sổ</em> (<strong>Sổ tài chính</strong> hoặc <strong>Sổ quản trị</strong>). Import <code className="font-mono">SME_DM_KhachHang</code>, <code className="font-mono">SME_DM_NhaCungCap</code> trước, sau đó vào <em>Tệp → Nhập khẩu từ Excel</em> để nạp <code className="font-mono">SME_ThuTienGui</code>, <code className="font-mono">SME_ChiTienGui</code> và sheet <em>Phiếu Thu / Chi tiền mặt</em> (nếu có).
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">3. Smart Pro (Phần mềm Năng Động)</div>
                    <p className="text-slate-600">
                      Import trước <code className="font-mono">SMARTPRO_DMDT_MOI</code> vào <em>Danh mục đối tượng (DMDT)</em> nếu có đối tượng mới. Sau đó bấm <strong>F8</strong> (<em>Nhập phát sinh từ Excel</em>) để nạp trực tiếp sheet gộp <code className="font-mono">SMARTPRO_CHUNG_TU_GOC</code> (hoặc các sheet tách riêng <code>BC / BN / PT / PC</code> với mã <code>LOAI_CT</code> chuẩn).
                    </p>
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  Sau khi xuất file thành công, nhớ bấm <strong>“Cập nhật số chứng từ tiếp theo &amp; Lưu nhật ký kỳ đối chiếu”</strong> để tự động nối số chứng từ <code className="font-mono">NTT / UNC / PT / PC</code> sang kỳ sau (ở chế độ Online, số chứng từ được khóa đồng bộ bằng giao dịch nguyên tử tránh trùng số giữa nhiều kế toán).
                </div>
              </>
            )}

            {/* 06. CLOUD, GMAIL & FIREBASE DATA */}
            {section === 'CLOUD_FIREBASE' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  06. Làm việc Online, Phân quyền Gmail &amp; Quản lý Dữ liệu Firebase
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      1. Đăng nhập &amp; Đồng bộ nhóm Online
                    </div>
                    <p className="text-slate-600">
                      Bấm <strong>Đăng nhập Online</strong> trên thanh tiêu đề bằng tài khoản Gmail đã được quản trị viên thêm vào danh sách cấp quyền. Khi đang Online, bấm nút <strong>Đồng bộ</strong> để lấy dữ liệu mới nhất do đồng nghiệp vừa cập nhật, hoặc bấm <strong>Về lưu tại máy</strong> để đăng xuất quay về chế độ cục bộ.
                    </p>
                  </div>

                  <div className="p-3.5 border border-indigo-200 bg-indigo-50/40 rounded-lg space-y-1.5">
                    <div className="font-semibold text-indigo-900">
                      2. Quản lý Gmail cấp quyền (Dành cho Quản trị viên — nút “QL Gmail”)
                    </div>
                    <p className="text-indigo-950/80">
                      Quản trị viên có thể thêm Gmail thành viên kế toán hoặc Admin mới, tạm khóa / mở khóa hoặc thu hồi quyền truy cập Kho Online bất kỳ lúc nào mà không cần mở Firebase Console.
                    </p>
                  </div>

                  <div className="p-3.5 border border-teal-200 bg-teal-50/40 rounded-lg space-y-1.5">
                    <div className="font-semibold text-teal-900">
                      3. Xem &amp; Dọn dẹp Kho Dữ liệu Firebase (Bấm trực tiếp nhãn “Online: Kho Online”)
                    </div>
                    <p className="text-teal-950/80">
                      Khi đang ở chế độ Online, bấm trực tiếp vào nhãn <strong>Online: Kho Online</strong> (có biểu tượng biểu đồ) trên thanh tiêu đề để mở hộp thoại gồm 2 Tab chuyên sâu:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-teal-950/80">
                      <li>
                        <strong>Tab 1 — Tổng quan Dung lượng &amp; Công ty:</strong> Hiển thị 4 thẻ KPI dung lượng ước tính (UTF-8 + ~64B metadata) so với trần miễn phí <strong>1.024 MB (1 GiB)</strong> gói Spark (Xanh lá <code>&lt; 70%</code>, Vàng <code>70%–85%</code>, Đỏ <code>&gt; 85%</code>) cùng bảng phân bổ theo từng công ty. Hỗ trợ bấm nhanh <strong>Xem dữ liệu</strong>, <strong>Xuất JSON</strong> riêng công ty hoặc <strong>Dọn nhật ký</strong> cũ.
                      </li>
                      <li>
                        <strong>Tab 2 — Tra cứu &amp; Dọn dẹp chi tiết:</strong> Chọn công ty bất kỳ để kiểm tra thực tế 4 danh mục (<em>Đối tượng</em>, <em>Quy tắc tự học</em>, <em>Tài khoản Ngân hàng</em>, <em>Nhật ký Đối chiếu</em>), tìm kiếm, tích chọn nhiều dòng rác/trùng để xóa hàng loạt an toàn (tự động chia lô tối đa <strong>450 bản ghi/batch</strong>).
                      </li>
                      <li>
                        <strong>Tiết kiệm lượt đọc gói miễn phí:</strong> Không quét ngầm khi mở web; chỉ đếm bằng <code>getCountFromServer</code> khi bạn chủ động mở hộp thoại và lưu tạm trong phiên cho đến khi bấm <strong>Làm mới số liệu</strong>.
                      </li>
                    </ul>
                  </div>
                </div>
              </>
            )}

            {/* 07. BRANDING */}
            {section === 'BRANDING' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  07. Tùy chỉnh Màu nền, Phông chữ, Cỡ chữ &amp; Thương hiệu Riêng
                </h3>
                <ul className="list-disc pl-5 space-y-2 text-xs text-slate-600">
                  <li>
                    Bấm biểu tượng bảng màu (<strong>Giao diện</strong>) trên thanh tiêu đề để mở bảng cài đặt trực quan.
                  </li>
                  <li>
                    <strong>Màu nền &amp; Đỡ mỏi mắt:</strong> Chọn nhanh 6 tông nền thiết kế riêng cho bảng số liệu kế toán (Xám sáng, Trắng tinh khiết, Kem dịu mắt, Xanh sương nhẹ, Xanh ngọc dịu...) hoặc chọn mã màu bất kỳ.
                  </li>
                  <li>
                    <strong>Phông chữ &amp; Cỡ chữ:</strong> Chọn giữa <strong>5 phông Web hiện đại</strong> và <strong>5 phông hệ thống máy tính</strong> (<em>Segoe UI, Arial, Tahoma, Times New Roman, Calibri</em>) cùng 4 cỡ chữ từ <em>Nhỏ gọn (14px)</em> đến <em>Cỡ lớn (18px)</em>.
                  </li>
                  <li>
                    <strong>Thương hiệu riêng cho Đại lý thuế / Công ty dịch vụ kế toán:</strong> Chuyển sang tab <em>Logo &amp; Icon thương hiệu riêng</em> để đổi Tên thương hiệu, tải lên Logo ngang/vuông hiển thị trên thanh tiêu đề và tải lên Icon thương hiệu (tự cập nhật biểu tượng Favicon trên tab trình duyệt).
                  </li>
                </ul>
              </>
            )}

            {/* 08. BACKUP & FAQ */}
            {section === 'BACKUP_FAQ' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  08. Sao lưu .json, Google Drive &amp; Xử lý Lỗi Thường Gặp
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">
                      Cách chuyển dữ liệu giữa Lưu tại máy (IndexedDB) và Kho Online (Firebase)?
                    </div>
                    <p className="mt-1 text-slate-600">
                      Bấm nút <strong>Sao lưu</strong> trên thanh tiêu đề → xuất file <code className="font-mono">.json</code> (toàn bộ hoặc chọn riêng các công ty cần chuyển). Sau đó chuyển sang chế độ đích (đăng nhập Online hoặc quay về Lưu tại máy), mở lại <strong>Sao lưu → Khôi phục (.json)</strong>, chọn <em>Gộp (Merge)</em> hoặc <em>Ghi đè</em> để đồng bộ dữ liệu nhanh chóng.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">
                      Sử dụng Google Drive trong ứng dụng như thế nào?
                    </div>
                    <p className="mt-1 text-slate-600">
                      Bấm nút <strong>Drive</strong> trên thanh tiêu đề (hoặc các nút <em>Chọn từ Google Drive</em> trong bước tải sao kê/hóa đơn) để kết nối tài khoản Google Drive của bạn. Bạn có thể duyệt thư mục chọn trực tiếp file Excel/CSV hoặc lưu thẳng file sao lưu <code>.json</code> và file Excel Import MISA lên Drive.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">
                      File sao kê ngân hàng hoặc bảng kê hóa đơn điện tử có nhiều dòng tiêu đề / dòng tổng cộng?
                    </div>
                    <p className="mt-1 text-slate-600">
                      Bạn tải trực tiếp file gốc, không cần xóa dòng đầu hay dòng tổng cộng. Hệ thống tự quét 25 dòng đầu sao kê và 15 dòng đầu bảng kê hóa đơn để tìm đúng hàng tiêu đề, đồng thời tự loại bỏ dòng <em>Tổng cộng</em> và các hóa đơn <em>Đã bị hủy / Đã bị thay thế</em>.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">
                      Làm sao giữ nguyên số 0 ở đầu MST / Số tài khoản khi mở bằng Excel?
                    </div>
                    <p className="mt-1 text-slate-600">
                      File xuất ra từ ứng dụng đã ép kiểu chuỗi (<code className="font-mono">t: &apos;s&apos;, format @</code>). Hãy Import trực tiếp file <code className="font-mono">.xlsx</code> vừa tải về vào MISA AMIS / MISA SME / Smart Pro, không lưu đè thành file CSV.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
