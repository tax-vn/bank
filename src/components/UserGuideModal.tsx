import { useState } from 'react';
import {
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
  | 'BRANDING'
  | 'BACKUP_FAQ';

const SECTIONS: { id: GuideSectionId; label: string; icon: typeof BookOpen }[] = [
  { id: 'OVERVIEW', label: '01. Tổng quan & Bảo mật', icon: ShieldCheck },
  { id: 'COMPANIES', label: '02. Đa công ty & Danh mục', icon: Building2 },
  { id: 'WORKFLOW', label: '03. Quy trình 5 Bước', icon: Layers },
  { id: 'VALIDATION', label: '04. Định khoản & 3 Chốt lỗi', icon: BookOpen },
  { id: 'MISA_EXPORT', label: '05. Xuất & Import MISA AMIS', icon: FileSpreadsheet },
  { id: 'BRANDING', label: '06. Giao diện & Logo riêng', icon: Palette },
  { id: 'BACKUP_FAQ', label: '07. Sao lưu & Xử lý lỗi', icon: HardDrive },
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
      // Fallback: open printable view via anchor download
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
                Hướng dẫn Sử dụng Ứng dụng
              </h2>
              <p className="text-xs text-slate-500">
                Quy trình chuẩn dành cho kế toán doanh nghiệp &amp; đại lý thuế sử dụng MISA AMIS.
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
            {section === 'OVERVIEW' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  01. Tổng quan &amp; Nguyên tắc Bảo mật Cục bộ
                </h3>
                <p className="text-xs text-slate-600">
                  Ứng dụng được thiết kế chuyên biệt cho kế toán doanh nghiệp và công ty dịch vụ kế toán Việt Nam, giúp rút ngắn thời gian xử lý sổ phụ ngân hàng từ hàng giờ xuống còn vài phút.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                    <div className="font-semibold text-slate-900 mb-1">100% Cục bộ trên trình duyệt</div>
                    Mọi file Excel sao kê và hóa đơn được đọc/xuất ngay tại máy bằng SheetJS, tuyệt đối không gửi dữ liệu tài chính ra máy chủ ngoài.
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                    <div className="font-semibold text-slate-900 mb-1">Cơ sở dữ liệu IndexedDB</div>
                    Lưu trữ dài hạn cho nhiều công ty với hàng nghìn đối tượng, nhiều tài khoản ngân hàng và quy tắc ánh xạ riêng từng doanh nghiệp.
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                    <div className="font-semibold text-slate-900 mb-1">Chuẩn Import MISA AMIS</div>
                    Xuất sẵn 5 sheet sạch tiêu đề dòng 1, ép đúng định dạng chuỗi cho MST/STK/Số chứng từ và định dạng số cho cột tiền.
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>Khuyên dùng khi mới bắt đầu:</strong> Bạn có thể bấm nút <strong>“Tạo 1 công ty dữ liệu mẫu”</strong> (hoặc <em>Nạp nhanh phiên sao kê mẫu</em> ở Bước 1) để xem thực tế cách hệ thống nhận diện VCB, khớp 1-1, gợi ý khớp gộp 1-nhiều và bắt lỗi trước khi dùng số liệu thật.
                </div>
              </>
            )}

            {section === 'COMPANIES' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  02. Quản lý Đa Công Ty &amp; Đồng bộ Danh mục Đối tượng
                </h3>
                <ol className="list-decimal pl-5 space-y-2.5 text-xs">
                  <li>
                    <strong>Tạo hồ sơ công ty:</strong> Bấm <strong>“+ Thêm công ty”</strong> trên thanh tiêu đề, nhập <code className="font-mono bg-slate-100 px-1 rounded">MST</code> (duy nhất), Tên viết tắt, Tên đầy đủ và chọn Chế độ kế toán <strong>TT200</strong> (phí NH hạch toán <code className="font-mono">6427</code>) hoặc <strong>TT133</strong> (<code className="font-mono">6422</code>).
                  </li>
                  <li>
                    <strong>Cô lập tuyệt đối khi chuyển công ty:</strong> Dùng bộ chọn công ty góc trên trái (<code className="font-mono">Tên viết tắt — MST</code>) có ô tìm nhanh. Mỗi khi đổi công ty, phiên đối chiếu cũ lập tức được làm sạch để tránh nhầm lẫn sổ sách giữa các doanh nghiệp.
                  </li>
                  <li>
                    <strong>Khai báo nhiều Tài khoản ngân hàng:</strong> Vào <strong>Quản trị Công ty → Tài khoản Ngân hàng</strong>. Nhập chính xác <strong>Số tài khoản</strong> khớp trên MISA AMIS, tiền tố &amp; số chứng từ bắt đầu cho Báo Có (<code className="font-mono">NTT</code>) và Báo Nợ (<code className="font-mono">UNC</code>).
                  </li>
                  <li>
                    <strong>Đồng bộ <code>DM_DoiTuong.xlsx</code> 1 lần dùng cho nhiều kỳ:</strong> Hỗ trợ 2 chế độ <em>Cập nhật bổ sung (Upsert)</em> hoặc <em>Thay thế toàn bộ</em>. Danh mục MISA không cần chứa STK ngân hàng của đối tác. Các kỳ sau ứng dụng tự đọc danh mục đã lưu trên máy.
                  </li>
                </ol>
              </>
            )}

            {section === 'WORKFLOW' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  03. Quy trình Đối chiếu Sao kê 5 Bước
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Bước 1 — Chọn Tài khoản &amp; Tải file Excel/CSV</div>
                    <p className="mt-1 text-slate-600">
                      Chọn tài khoản ngân hàng, tải lên <strong>Sao kê Ngân hàng</strong> và <strong>Bảng kê Hóa đơn (Mua vào / Bán ra)</strong>. Bạn có thể tùy chỉnh bộ từ khóa Tầng 1 ngay tại đây nếu doanh nghiệp có diễn giải đặc thù.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Bước 2 — Tự động Nhận diện Cột &amp; Cắt dòng thừa</div>
                    <p className="mt-1 text-slate-600">
                      Hệ thống tự nhận diện VCB, ACB, BIDV, Sacombank, Techcombank, MB Bank, VietinBank, VPBank; tự cắt dòng tiêu đề thừa phía trên và bỏ dòng <em>Số dư đầu/cuối kỳ, Tổng phát sinh</em>. Tích lưu cấu hình để kỳ sau áp dụng tự động.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Bước 3 — Đối chiếu 3 Tầng &amp; Ánh xạ Mã 3 Lớp</div>
                    <ul className="list-disc pl-5 mt-1 space-y-1 text-slate-600">
                      <li><strong>Tầng 1:</strong> Phân loại giao dịch không hóa đơn (Phí, Lãi, Thuế, BHXH, Lương, Nộp/Rút tiền, Chuyển nội bộ).</li>
                      <li><strong>Tầng 2:</strong> Khớp 1-1 chính xác theo chiều tiền &amp; số tiền (ưu tiên chứa số hóa đơn → tên lõi → ngày hóa đơn gần nhất ≤ ngày sao kê).</li>
                      <li><strong>Tầng 3:</strong> Gợi ý tổ hợp thanh toán gộp 1-nhiều cho cùng MST — bấm <strong>“Xác nhận khớp”</strong> để áp dụng.</li>
                      <li><strong>Ánh xạ mã 3 lớp:</strong> Ưu tiên 1 (Xanh lá — MST HĐ) → Ưu tiên 2 (Xanh dương — Quy tắc công ty) → Ưu tiên 3 (Vàng — Khớp tên lõi ≥ 75% cần duyệt).</li>
                    </ul>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Mẹo dùng nút “Học quy tắc hàng loạt” &amp; “Tạo nhanh đối tượng”</div>
                    <p className="mt-1 text-slate-600">
                      Bấm <strong>“Học quy tắc hàng loạt”</strong> để ghi nhớ tên lõi/STK đối ứng từ các dòng đã khớp chuẩn cho các kỳ sau. Với đối tượng mới phát sinh, bấm <strong>“Tạo mới”</strong> ngay tại dòng để ghi vào IndexedDB và tự động đưa vào sheet tạo mới của MISA.
                    </p>
                  </div>
                </div>
              </>
            )}

            {section === 'VALIDATION' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  04. Định khoản tự động &amp; 3 Chốt Kiểm Soát Lỗi
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Nghiệp vụ</th>
                        <th className="py-2 px-3 font-semibold">Thông tư 200</th>
                        <th className="py-2 px-3 font-semibold">Thông tư 133</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      <tr>
                        <td className="py-2 px-3 font-sans">Thu tiền khách hàng</td>
                        <td className="py-2 px-3">Nợ 1121 / Có 131</td>
                        <td className="py-2 px-3">Nợ 1121 / Có 131</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Trả tiền nhà cung cấp</td>
                        <td className="py-2 px-3">Nợ 331 / Có 1121</td>
                        <td className="py-2 px-3">Nợ 331 / Có 1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Phí chuyển khoản / quản lý TK</td>
                        <td className="py-2 px-3">Nợ 6427 / Có 1121</td>
                        <td className="py-2 px-3">Nợ 6422 / Có 1121</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Lãi tiền gửi ngân hàng</td>
                        <td className="py-2 px-3">Nợ 1121 / Có 515</td>
                        <td className="py-2 px-3">Nợ 1121 / Có 515</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Thuế / BHXH / Chi lương</td>
                        <td className="py-2 px-3">333x, 3383, 3341 / 1121</td>
                        <td className="py-2 px-3">333x, 3383, 334 / 1121</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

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

            {section === 'MISA_EXPORT' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  05. Xuất Excel &amp; Thứ tự Import vào MISA AMIS Kế toán
                </h3>
                <p className="text-xs text-slate-600">
                  Bạn có thể xuất <strong>1 file tổng hợp 5 sheet</strong> hoặc <strong>từng file .xlsx riêng lẻ</strong>. Khi Import vào MISA AMIS, thực hiện theo đúng thứ tự sau để tránh lỗi thiếu mã đối tượng:
                </p>
                <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-700">
                  <li>
                    <code className="font-mono font-semibold text-slate-900">MISA_DM_KhachHang</code> (nếu có KH tạo mới trong phiên): Vào <em>Danh mục → Khách hàng → Nhập từ Excel</em>.
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">MISA_DM_NhaCungCap</code> (nếu có NCC tạo mới): Vào <em>Danh mục → Nhà cung cấp → Nhập từ Excel</em> (đã tự loại trừ mã KH kiêm NCC).
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">MISA_ThuTienGui_BaoCo</code>: Vào <em>Tiền gửi → Thu tiền → Nhập từ Excel</em>.
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">MISA_ChiTienGui_BaoNo</code>: Vào <em>Tiền gửi → Chi tiền → Nhập từ Excel</em>.
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">BaoCao_DoiChieu</code>: Lưu trữ nội bộ làm bằng chứng giải trình đối chiếu công nợ &amp; thuế.
                  </li>
                </ol>
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  Sau khi tải file thành công, nhớ bấm <strong>“Cập nhật số chứng từ tiếp theo &amp; Lưu nhật ký kỳ đối chiếu”</strong> để tự động nối số chứng từ <code className="font-mono">NTT/UNC</code> sang kỳ kế toán tiếp theo.
                </div>
              </>
            )}

            {section === 'BRANDING' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  06. Tùy chỉnh Màu nền, Phông chữ, Cỡ chữ &amp; Thương hiệu Riêng
                </h3>
                <ul className="list-disc pl-5 space-y-2 text-xs text-slate-600">
                  <li>
                    Bấm nút <strong>“Giao diện”</strong> trên thanh tiêu đề để mở bảng cài đặt trực quan.
                  </li>
                  <li>
                    <strong>Màu nền &amp; Đỡ mỏi mắt:</strong> Chọn nhanh 6 tông nền thiết kế riêng cho bảng số liệu kế toán (Xám sáng, Trắng tinh khiết, Kem dịu mắt, Xanh sương nhẹ, Xanh ngọc dịu...) hoặc chọn mã màu bất kỳ.
                  </li>
                  <li>
                    <strong>Phông chữ &amp; Cỡ chữ:</strong> Chọn 1 trong 5 bộ phông hỗ trợ tiếng Việt mượt mà và 4 cỡ chữ từ <em>Nhỏ gọn (14px)</em> đến <em>Cỡ lớn (18px)</em>.
                  </li>
                  <li>
                    <strong>Thương hiệu riêng cho Đại lý thuế / Công ty dịch vụ kế toán:</strong> Chuyển sang tab <em>Logo &amp; Icon thương hiệu riêng</em> để đổi Tên thương hiệu, tải lên Logo ngang/vuông hiển thị trên thanh tiêu đề và tải lên Icon thương hiệu (tự cập nhật biểu tượng Favicon trên tab trình duyệt).
                  </li>
                </ul>
              </>
            )}

            {section === 'BACKUP_FAQ' && (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  07. Sao lưu, Khôi phục &amp; Xử lý Lỗi Thường Gặp
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Cách chuyển dữ liệu sang máy tính khác?</div>
                    <p className="mt-1 text-slate-600">
                      Trên máy cũ vào <strong>Sao lưu / Khôi phục → Xuất toàn bộ (.json)</strong>. Sang máy mới mở ứng dụng, vào <strong>Sao lưu / Khôi phục</strong>, chọn chế độ <em>Gộp</em> hoặc <em>Ghi đè</em> và nạp file <code className="font-mono">.json</code> đó.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">File sao kê tải từ ngân hàng có logo &amp; nhiều dòng tiêu đề?</div>
                    <p className="mt-1 text-slate-600">
                      Bạn cứ tải trực tiếp file gốc, không cần xóa dòng đầu hay dòng tổng cộng. Bộ nhận diện tự quét 25 dòng đầu để xác định đúng dòng tiêu đề cột và tự lọc bỏ dòng Số dư/Tổng phát sinh.
                    </p>
                  </div>
                  <div className="p-3.5 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900">Làm sao giữ nguyên số 0 ở đầu MST / Số tài khoản khi mở bằng Excel?</div>
                    <p className="mt-1 text-slate-600">
                      File xuất ra từ ứng dụng đã ép kiểu chuỗi (<code className="font-mono">t: &apos;s&apos;, format @</code>). Bạn chỉ cần Import trực tiếp file <code className="font-mono">.xlsx</code> vừa tải về vào MISA AMIS mà không cần chuyển sang định dạng CSV.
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
