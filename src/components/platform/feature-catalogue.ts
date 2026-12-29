import type { PlanFeature } from "@/lib/merchant-plans";
import type { IconName } from "./landing-preview";

/**
 * What /tinh-nang lists. Only features stores can use today. `plan` names the paid feature the database
 * checks, so the page can say which plan on sale includes it; without it every plan has the feature.
 */
export type CatalogueFeature = { name: string; description: string; plan?: PlanFeature };
export type FeatureGroup = { id: string; icon: IconName; title: string; intro: string; features: CatalogueFeature[] };

export const featureGroups: FeatureGroup[] = [
  {
    id: "nhan-don", icon: "orders", title: "Nhận đơn và gọi món",
    intro: "Khách đặt trên mạng hay ngồi tại bàn, đơn đều về một nơi.",
    features: [
      { name: "Website đặt món riêng", description: "Quán có địa chỉ web riêng để gửi cho khách. Khách xem món, chọn size hoặc topping và đặt mà không cần tạo tài khoản." },
      { name: "Gọi món tại bàn bằng mã QR", description: "Mỗi bàn một mã. Khách quét, xem thực đơn và gọi món ngay trên điện thoại của mình." },
      { name: "Nhân viên gọi món", description: "Nhân viên chọn bàn hoặc đơn mang về, thêm món và gửi thẳng xuống bếp." },
      { name: "Màn hình bếp", description: "Phiếu hiện ở bếp ngay khi quầy xác nhận đơn. Bếp đánh dấu món đã xong để quầy biết." },
      { name: "Báo đơn mới", description: "Điện thoại báo khi có đơn mới, kể cả lúc đã khóa máy." },
      { name: "Bật, tắt nhận đơn", description: "Bán quá đông thì tạm dừng đơn online hoặc gọi món tại bàn bằng một công tắc. Giờ nhận đơn đặt riêng cho từng ngày." },
    ],
  },
  {
    id: "thuc-don", icon: "cloche", title: "Thực đơn",
    intro: "Đổi giá một lần, website và mã QR trên bàn đổi theo.",
    features: [
      { name: "Món, danh mục và tùy chọn", description: "Thêm ảnh, giá bán, mô tả, kích cỡ và topping cho từng món, rồi sắp xếp thứ tự hiển thị." },
      { name: "Báo hết món", description: "Bếp hoặc quản lý đánh dấu hết món, khách không đặt được nữa. Sáng hôm sau món tự mở bán lại." },
      { name: "Nhập thực đơn từ Excel", description: "Điền file mẫu, tải lên, xem trước và sửa trước khi thêm vào thực đơn." },
      { name: "Đọc thực đơn từ ảnh", description: "Chụp thực đơn giấy, GrowDesk đọc tên món và giá thành bản nháp để bạn kiểm tra.", plan: "ai_menu_import" },
    ],
  },
  {
    id: "thanh-toan-giao-hang", icon: "payment", title: "Thanh toán và giao hàng",
    intro: "Tiền chuyển khoản về thẳng tài khoản ngân hàng của quán, GrowDesk không giữ tiền.",
    features: [
      { name: "Chuyển khoản bằng mã QR", description: "Mỗi đơn có mã QR riêng, điền sẵn số tiền và nội dung chuyển khoản." },
      { name: "Tự xác nhận đã nhận tiền", description: "Khi quán kết nối SePay, đơn chuyển khoản tự chuyển sang đã thanh toán. Chưa kết nối thì xác nhận bằng tay." },
      { name: "Giao hàng của quán", description: "Đặt bán kính và phí giao. Đơn được giao cho người giao hàng của quán theo dõi tới khi xong." },
      { name: "Hoàn tiền có chứng từ", description: "Khách gửi tài khoản nhận hoàn tiền, chủ quán chuyển và lưu ảnh giao dịch kèm theo đơn." },
    ],
  },
  {
    id: "bao-cao", icon: "chart", title: "Doanh thu và lợi nhuận",
    intro: "Biết hôm nay bán được bao nhiêu và còn lại bao nhiêu.",
    features: [
      { name: "Tổng quan bán hàng", description: "Doanh thu, số đơn và món bán chạy theo khoảng ngày bạn chọn." },
      { name: "Báo cáo cuối ngày", description: "Tiền thu theo từng ca và từng hình thức thanh toán, dùng để đối soát két tiền và tài khoản." },
      { name: "Đối soát ca", description: "Mỗi người mở và đóng ca của mình. Chủ quán xem được chênh lệch giữa tiền đếm và tiền trên đơn.", plan: "cash_shifts" },
      { name: "Lợi nhuận, giá vốn và chi phí", description: "Ghi chi phí, tính giá vốn từ công thức món và xem món nào lãi, món nào không.", plan: "finance" },
      { name: "Kho nguyên liệu", description: "Nhập, xuất và kiểm kê nguyên liệu.", plan: "inventory" },
    ],
  },
  {
    id: "khach-hang", icon: "star", title: "Khách hàng và thương hiệu",
    intro: "Giữ khách cũ quay lại và để quán có dáng vẻ riêng.",
    features: [
      { name: "Đánh giá sau khi mua", description: "Khách chấm sao và viết nhận xét cho đơn đã hoàn tất. Quán trả lời ngay dưới đánh giá." },
      { name: "Danh sách khách hàng", description: "Xem khách đã mua gì, mua bao nhiêu lần và xuất danh sách ra file.", plan: "customers" },
      { name: "Mã khuyến mãi", description: "Tạo mã giảm giá cho khách nhập khi đặt món.", plan: "promotions" },
      { name: "Giao diện và banner", description: "Chọn kiểu trang, màu thương hiệu và ảnh banner cho website của quán.", plan: "appearance" },
    ],
  },
  {
    id: "nhan-vien", icon: "account", title: "Nhân viên và an toàn",
    intro: "Mỗi người chỉ thấy phần việc của mình.",
    features: [
      { name: "Phân quyền theo vai trò", description: "Quản lý, thu ngân, phục vụ, bếp và giao hàng, mỗi vai trò có quyền riêng." },
      { name: "Hoạt động nhân viên và lịch sử thay đổi", description: "Chủ quán xem ai đã làm gì, ai đã sửa giá hay thông tin của quán." },
      { name: "Xác thực hai lớp", description: "Có thể bật thêm mã từ ứng dụng xác thực khi đăng nhập." },
      { name: "Dùng trên điện thoại và máy tính", description: "Mở bằng trình duyệt, hoặc thêm trang quản lý ra màn hình chính như một ứng dụng." },
    ],
  },
];

/** Rows of the comparison on /bang-gia that every plan has. */
export const includedEverywhere = [
  "Website đặt món riêng", "Gọi món tại bàn bằng mã QR", "Màn hình bếp", "Quản lý thực đơn và đơn hàng",
  "Chuyển khoản bằng mã QR", "Báo đơn mới", "Báo cáo cuối ngày", "Đánh giá của khách",
];
