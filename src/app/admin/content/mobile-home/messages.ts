// Notices shown after a change on the mobile home admin pages (?message=…).
export const messages: Record<string, string> = {
  created: "Đã thêm mục (bản nháp). Điền thông tin rồi xuất bản.", saved: "Đã lưu vào bản nháp. Khách chưa thấy thay đổi cho tới khi bấm Xuất bản ở trang Trang chủ app.", state: "Đã đổi trạng thái.",
  moved: "Đã đổi thứ tự.", duplicated: "Đã nhân bản thành bản nháp.", deleted: "Đã xóa mục.", ranking: "Đã lưu trọng số xếp hạng.",
  "banner-copied": "Đã tạo bản sao ở cuối danh sách và đặt ở trạng thái ẩn.",
  "item-added": "Đã thêm vào mục.", "item-saved": "Đã lưu.", "item-changed": "Đã cập nhật danh sách.",
  invalid: "Thông tin chưa hợp lệ.", limits: "Số mục tối đa là 1–100, số tối thiểu không lớn hơn số tối đa.",
  dates: "Thời điểm kết thúc phải sau thời điểm bắt đầu.", json: "Cài đặt riêng phải là JSON dạng đối tượng { … }.",
  radius: "Bán kính là 0,5–50 km.", code: "Mã mục đã được dùng cho mục khác.", target: "Đích đến chưa đúng dạng (xem gợi ý dưới ô).",
  banner: "Banner cần ảnh https://, phụ đề tối đa 160 ký tự, nhãn tối đa 30 ký tự.", missing: "Không tìm thấy món hoặc cửa hàng này.",
  duplicate: "Mục đã có món hoặc cửa hàng này.", weights: "Mỗi trọng số 0–100% và tổng phải đúng 100%.",
  "ranking-limits": "Giới hạn chưa hợp lệ: mỗi quán 1–10 món, bán kính 0,5–50 km, quán mới 1–365 ngày, quán đã xem 1–50.",
  failed: "Chưa lưu được. Kiểm tra quyền và cơ sở dữ liệu rồi thử lại.",
  published: "Đã xuất bản. App khách hàng nhận trang chủ mới trong khoảng 1 phút.",
  restored: "Đã khôi phục phiên bản vào bản nháp. Xem trước rồi bấm Xuất bản để khách thấy.",
  "restored-partial": "Đã khôi phục vào bản nháp; vài món hoặc quán chọn tay đã bị xóa khỏi hệ thống nên được bỏ qua.",
  confirm: "Hãy tick ô xác nhận trước khi thực hiện.",
  changed: "Bản nháp vừa được người khác sửa. Xem lại thay đổi rồi xuất bản lại.",
  stale: "Danh sách mục vừa thay đổi. Tải lại trang rồi sắp xếp lại.",
  content: "Nội dung tùy chỉnh cần chữ hoặc ảnh: chữ tối đa 600 ký tự, ảnh https://, nút tối đa 30 ký tự và cần đích đến.",
  promotion: "Khuyến mãi cần tiêu đề; ảnh (nếu có) là https:// hoặc tệp tải lên; mô tả tối đa 160, nhãn tối đa 30 ký tự.",
  "business-category": "Không tìm thấy ngành hàng có slug này.",
};
export const successMessages = ["banner-copied", "created", "saved", "state", "moved", "duplicated", "deleted", "ranking", "item-added", "item-saved", "item-changed", "published", "restored", "restored-partial"];
