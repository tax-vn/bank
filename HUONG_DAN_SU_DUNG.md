# Hướng Dẫn Sử Dụng — Sổ Ngân Hàng Pro

Ứng dụng web kế toán chạy **100% cục bộ trên trình duyệt**, hỗ trợ quản lý **đa công ty** (cô lập hoàn toàn dữ liệu theo từng Mã số thuế trong IndexedDB), áp dụng đầy đủ chế độ kế toán **Thông tư 99/2025/TT-BTC (mới nhất), TT200, TT133**, tự động nhận diện sao kê ngân hàng Việt Nam, đối chiếu hóa đơn 3 tầng, ánh xạ mã đối tượng 3 lớp và xuất/nhập file Excel chuẩn cho **MISA AMIS, MISA SME.NET và Smart Pro**.

---

## 1. Bảo mật & Lưu trữ cục bộ (Local-First)

- Toàn bộ file Excel sao kê, hóa đơn, danh mục đối tượng và quy tắc ánh xạ được xử lý ngay trong bộ nhớ trình duyệt bằng **SheetJS** và lưu dài hạn trong **IndexedDB (`KeToanDoiChieuDB`)**.
- **Không gửi bất kỳ dữ liệu tài chính nào ra máy chủ bên ngoài.**
- Lưu ý quan trọng: Nếu bạn xóa dữ liệu duyệt web (Clear Site Data) hoặc đổi sang máy tính khác, dữ liệu cục bộ sẽ không tự đồng bộ. Hãy sử dụng tính năng **Sao lưu / Khôi phục (`.json`)** định kỳ (hệ thống sẽ tự nhắc nhẹ khi phát sinh từ 5 thay đổi trở lên).

---

## 2. Khởi tạo Đa Công Ty & Danh mục ban đầu

### 2.1. Tạo công ty mới hoặc chạy dữ liệu mẫu
1. Khi mở ứng dụng lần đầu, bấm **“Tạo 1 công ty dữ liệu mẫu”** để hệ thống khởi tạo sẵn 1 doanh nghiệp mẫu (`VIETHUNG — 0109283746`, chế độ `TT99`), 2 tài khoản ngân hàng, danh mục đối tượng và chạy thử trọn bộ phiên đối chiếu Tháng 11.
2. Để làm việc với doanh nghiệp thực tế, bấm **“+ Thêm công ty”** trên thanh điều hướng:
   - Nhập **Mã số thuế** (duy nhất), **Tên viết tắt**, **Tên đầy đủ** và chọn chế độ kế toán **Thông tư 99/2025/TT-BTC (Mới nhất)** (`1121` tiền gửi KKH, `6427`, `334`, `3339`), **Thông tư 200** (`6427`, `3341`, `3338`) hoặc **Thông tư 133** (`6422`, `334`, `3338`).
3. Để chuyển đổi công ty khác, bấm vào bộ chọn công ty góc trên trái (`Tên viết tắt — MST`). Khi chuyển công ty, ứng dụng tự động xóa trắng phiên đối chiếu đang mở và tải đúng dữ liệu cô lập của công ty mới.

### 2.2. Khai báo Tài khoản Ngân hàng & Số chứng từ nối tiếp
Vào **Quản trị Công ty → Tài khoản Ngân hàng**:
- Nhập **Số tài khoản** khớp chính xác từng ký tự trên phần mềm MISA AMIS / MISA SME / Smart Pro.
- Cài đặt **Loại tiền**, **Tỷ giá mặc định**, **Tiền tố & Số tiếp theo** cho Báo Có (VD: `NTT` / `1`) và Báo Nợ (VD: `UNC` / `1`), cùng **Phương thức thanh toán mặc định** (VD: `Ủy nhiệm chi`).

### 2.3. Đồng bộ Danh mục Đối tượng (MISA AMIS / MISA SME / Smart Pro `DMDT`)
Vào **Quản trị Công ty → Danh mục Đối tượng** (hoặc cập nhật nhanh ngay tại Bước 1):
- Tự động nhận diện file danh mục xuất từ **MISA AMIS**, **MISA SME** (`Mã khách hàng`, `Mã nhà cung cấp`, `Là khách hàng`, `Là nhà cung cấp`) và **Smart Pro** (`MA_DT`, `TEN_DT`, `MA_SO_THUE`, `TK_CONG_NO`, `LOAI_DT`).
- Hỗ trợ 2 chế độ nạp file Excel:
  - **Cập nhật bổ sung (Upsert theo `Mã đối tượng`):** Giữ đối tượng cũ, cập nhật/thêm mới.
  - **Thay thế toàn bộ:** Xóa danh mục cũ của công ty đang chọn và nạp lại hoàn toàn từ file mới.
- *Lưu ý:* Danh mục đối tượng **không cần có số tài khoản ngân hàng** của khách hàng/nhà cung cấp.
- Từ các kỳ kế toán sau, bạn không cần tải lại danh mục nữa — chỉ cần tải lên **Sao kê** và **Bảng kê Hóa đơn** của kỳ hiện tại.

---

## 3. Quy trình Đối chiếu 5 Bước

### Bước 1: Chọn Tài khoản & Tải dữ liệu kỳ làm việc
1. Chọn tài khoản ngân hàng cần đối chiếu của công ty hiện tại.
2. Tải lên **File Sao kê Ngân hàng** (`.xlsx`, `.xls`, `.csv`) xuất từ ngân hàng.
3. Tải lên **Bảng kê Hóa đơn Mua vào / Bán ra** (có các cột: `MST`, `Tên đối tượng`, `Số hóa đơn`, `Ngày hóa đơn`, `Tổng tiền thanh toán`, `Loại`).
4. (Tùy chọn) Bấm **“Từ khóa Tầng 1”** để tùy chỉnh danh sách từ khóa phân loại Phí, Lãi, Thuế, BHXH, Lương, Nộp tiền, Rút tiền, Chuyển nội bộ.

### Bước 2: Kiểm tra Nhận diện Cột tự động
- Hệ thống tự động nhận diện ngân hàng (**Vietcombank, ACB, BIDV, Sacombank, Techcombank, MB Bank, VietinBank, VPBank** và nhận diện chung), tự cắt bỏ các dòng tiêu đề/thông tin thừa phía trên và tự động bỏ qua các dòng *Số dư đầu kỳ, Số dư cuối kỳ, Tổng phát sinh, Chữ ký*.
- Kiểm tra lại các cột đã ghép sẵn (ưu tiên kết hợp cấu hình đã lưu của kỳ trước nếu có), tích chọn **“Lưu cấu hình ghép cột cho tài khoản này”**, sau đó bấm **“Chạy Đối chiếu Tự động 3 Tầng”**.

### Bước 3: Rà soát Kết quả Đối chiếu 3 Tầng & Ánh xạ Mã Đối tượng 3 Lớp
- **Động cơ Đối chiếu 3 tầng:**
  - **Tầng 1 (Không hóa đơn):** Tự động nhận diện Phí ngân hàng, Lãi tiền gửi, Nộp thuế NSNN, BHXH, Lương, Nộp/Rút tiền mặt, Chuyển nội bộ.
  - **Tầng 2 (Khớp 1-1 chính xác):** Khớp cùng chiều tiền (Thu ↔ Bán ra, Chi ↔ Mua vào) và đúng số tiền; nếu trùng số tiền sẽ tự chấm điểm theo *Số hóa đơn trong diễn giải → Tên lõi đối tượng → Ngày hóa đơn gần nhất trước hoặc bằng ngày sao kê*.
  - **Tầng 3 (Gợi ý thanh toán gộp 1-nhiều):** Tự tìm tổ hợp hóa đơn chưa thanh toán của cùng MST cộng lại bằng đúng số tiền chuyển khoản. Bấm nút **“Xác nhận khớp”** tại dòng để áp dụng.
- **Ánh xạ Mã Đối tượng 3 lớp:**
  1. **Cao — Xanh lá (`MST HĐ`):** Khớp trực tiếp theo MST của hóa đơn đã đối chiếu.
  2. **Cao — Xanh dương (`Quy tắc`):** Khớp theo bảng `mappingRules` riêng của công ty (Từ khóa diễn giải hoặc STK đối ứng nếu sao kê ngân hàng có xuất).
  3. **Cần duyệt — Vàng (`Tên gần đúng ≥ 75%`):** Gợi ý theo tên lõi doanh nghiệp đã chuẩn hóa; bấm **“Duyệt mã”** hoặc **“Đổi mã”**.
- **Thao tác nhanh tại dòng:**
  - Bấm vào Mã đối tượng hoặc nút **“Chọn mã” / “Tạo mới”** để tìm nhanh theo Mã/Tên/MST (kèm tùy chọn **Lưu làm quy tắc trên máy**) hoặc **Tạo nhanh đối tượng mới** (tự động ghi vào IndexedDB và đưa vào sheet danh mục tạo mới khi xuất MISA).
  - Bấm **“Học quy tắc hàng loạt”** trên thanh công cụ để trích xuất tên viết tắt lõi hoặc STK đối ứng từ các dòng đã khớp chuẩn Ưu tiên 1 cho các kỳ sau.

### Bước 4: Định khoản tự động & 3 Chốt Kiểm Soát Lỗi Bắt Buộc
- Hệ thống tự động gợi ý tài khoản theo chế độ kế toán công ty (`TT99` / `TT200` / `TT133`):
  - Thu khách hàng: `1121 / 131` · Trả nhà cung cấp: `331 / 1121`
  - Phí ngân hàng: `6427 / 1121` (TT99 & TT200) hoặc `6422 / 1121` (TT133)
  - Lãi tiền gửi: `1121 / 515` · Thuế: `33311`, `3334`, `3335`, và lệ phí môn bài/phí lệ phí `3339` (TT99) hoặc `3338` (TT200/TT133)
  - BHXH: `3383 / 1121` · Chi trả lương: `334 / 1121` (TT99 & TT133) hoặc `3341 / 1121` (TT200)
- Bạn có thể sửa trực tiếp **Diễn giải**, **TK Nợ**, **TK Có** ngay trên từng ô của bảng.
- Kiểm tra **Thanh kiểm soát lỗi bắt buộc (`ValidationBar`)** phía trên bảng:
  1. **Đối chiếu số dư sao kê:** Nhập `Số dư đầu kỳ` và `Số dư cuối kỳ (theo PDF ngân hàng)`. Chênh lệch phải bằng `0`.
  2. **Bắt buộc mã công nợ:** Mọi dòng có tài khoản bắt đầu bằng `131`, `331`, `141` đều phải có Mã đối tượng hợp lệ tồn tại trong danh mục.
  3. **Cảnh báo rủi ro khấu trừ thuế:** Kiểm tra kỹ các dòng chi tiền khớp số tiền hóa đơn mua vào nhưng tên người thụ hưởng trên sao kê lệch hoàn toàn với tên người bán trên hóa đơn.

### Bước 5: Xuất File Excel & Import vào MISA AMIS, MISA SME & Smart Pro
1. Bấm **“Xuất MISA / Smart Pro”**, chọn **Phần mềm kế toán đích** (`MISA AMIS`, `MISA SME.NET`, hoặc `Smart Pro`) và chọn chế độ xuất **1 file tổng hợp 5 sheet** hoặc **từng file `.xlsx` riêng lẻ**:
   - **MISA AMIS Kế toán:** `MISA_DM_KhachHang`, `MISA_DM_NhaCungCap`, `MISA_ThuTienGui_BaoCo`, `MISA_ChiTienGui_BaoNo`, `BaoCao_DoiChieu`.
   - **MISA SME.NET:** `SME_DM_KhachHang`, `SME_DM_NhaCungCap`, `SME_ThuTienGui`, `SME_ChiTienGui` (hỗ trợ cột `Hiển thị trên sổ`: `Sổ tài chính` / `Sổ quản trị`), `BaoCao_DoiChieu`.
   - **Smart Pro (Năng Động):** `SMARTPRO_DMDT_MOI` (nạp vào danh mục `DMDT` trước nếu có đối tượng mới), `SMARTPRO_CHUNG_TU_GOC` (nạp bằng phím **F8** → *Nhập phát sinh từ Excel*), tách sẵn `SMARTPRO_BAO_CO` (`BC`), `SMARTPRO_BAO_NO` (`BN`) và `BaoCao_DoiChieu`.
2. Sau khi xuất file thành công, bấm **“Cập nhật số chứng từ tiếp theo & Lưu nhật ký kỳ đối chiếu”** để kỳ sau tự động đánh số nối tiếp.

---

## 4. Tùy biến Giao diện & Thương hiệu riêng

Bấm nút **“Giao diện”** trên thanh tiêu đề để:
- Chọn **6 tông màu nền dịu mắt** hoặc chọn mã màu nền tùy ý.
- Chuyển đổi **5 phông Web hiện đại** (`Plus Jakarta Sans`, `Be Vietnam Pro`, `Manrope`, `IBM Plex Sans`, `DM Sans`), **5 phông hệ thống máy tính** (`Segoe UI`, `Arial`, `Tahoma`, `Times New Roman`, `Calibri`) và **4 mức cỡ chữ** (`14px` – `18px`).
- Tải lên **Logo thương hiệu riêng**, **Icon tab trình duyệt (Favicon)** và đổi **Tên đại lý thuế / công ty dịch vụ kế toán** hiển thị trên thanh điều hướng.

---

## 5. Sao lưu, Khôi phục & Xử lý lỗi thường gặp

- **Sao lưu định kỳ:** Vào **Sao lưu / Khôi phục** → chọn **Xuất toàn bộ** hoặc **Chỉ xuất công ty đang mở** để tải file `.json` lưu trữ an toàn trên ổ cứng/Google Drive.
- **Khôi phục sang máy mới:** Vào **Sao lưu / Khôi phục** → chọn chế độ **Gộp dữ liệu (Merge)** hoặc **Ghi đè (Overwrite)** → chọn file `.json` đã sao lưu.
- **Lỗi MISA báo thiếu đối tượng khi Import chứng từ:** Đảm bảo bạn đã Import 2 sheet `MISA_DM_KhachHang` và `MISA_DM_NhaCungCap` (nếu có đối tượng tạo mới) **trước khi** Import `MISA_ThuTienGui_BaoCo` và `MISA_ChiTienGui_BaoNo`.
- **Lỗi mất số 0 ở đầu MST hoặc STK trong Excel:** Khi xuất file từ ứng dụng, toàn bộ cột MST, STK, Số chứng từ, TK Nợ/Có đã được ép kiểu chuỗi (`@`). Không nên mở file bằng Excel rồi bấm Save lại dưới dạng CSV vì Excel có thể tự chuyển đổi lại kiểu số.
