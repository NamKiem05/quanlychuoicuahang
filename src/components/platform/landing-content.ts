export const signupHref = "/login?mode=signup";

export const navigation = [
  ["Trang chủ", "#platform-home"], ["Giải pháp", "#giai-phap"], ["Tính năng", "#tinh-nang"],
  ["Bảng giá", "#bang-gia"], ["Khách hàng", "#khach-hang"], ["Tài nguyên", "#cau-hoi"], ["Liên hệ", "#lien-he"],
];

export const features = [
  { icon: "store", href: "/dashboard/store", title: "Quản lý cửa hàng", description: "Cập nhật thông tin cửa hàng, thêm nhân viên và phân quyền theo vai trò.", sample: ["Nhân viên", "Quản lý", "Thu ngân", "Bếp"] },
  { icon: "menu", href: "/dashboard/menu", title: "Sản phẩm và thực đơn", description: "Thêm, sửa, xóa món và cập nhật danh mục, hình ảnh, giá bán.", sample: ["Thực đơn", "Phở bò · 55.000đ", "Cơm gà · 49.000đ", "Bún thịt nướng · 48.000đ"] },
  { icon: "orders", href: "/dashboard/orders", title: "Quản lý đơn hàng", description: "Tiếp nhận đơn mới, cập nhật trạng thái và tra cứu lịch sử giao dịch.", sample: ["Đơn hàng", "Chờ xác nhận", "Đang chuẩn bị", "Hoàn tất"] },
  { icon: "web", href: "/dashboard/appearance", title: "Website bán hàng riêng", description: "Chọn giao diện, tùy chỉnh nội dung và chia sẻ website để khách đặt món trên điện thoại.", sample: ["Website cửa hàng", "Giao diện", "Thực đơn", "Thông tin liên hệ"] },
  { icon: "payment", href: "/dashboard/payment", title: "Thanh toán", description: "Thiết lập phương thức thanh toán như chuyển khoản QR và theo dõi trạng thái thanh toán của đơn.", sample: ["Thanh toán đơn", "Chuyển khoản QR", "Chờ thanh toán", "Đã thanh toán"] },
  { icon: "chart", href: "/dashboard", title: "Báo cáo và thống kê", description: "Theo dõi doanh thu, số đơn hàng và tình hình bán hàng theo thời gian.", sample: ["Báo cáo bán hàng", "Doanh thu", "Số đơn", "Món bán chạy"] },
  { icon: "spark", href: "/dashboard/menu/import", title: "AI hỗ trợ nhập thực đơn", description: "Khi được bật cho cửa hàng, AI đọc ảnh thực đơn và tạo bản nháp để bạn kiểm tra trước khi lưu.", sample: ["Nhập thực đơn từ ảnh", "Ảnh thực đơn", "Bản nháp món", "Kiểm tra trước khi lưu"] },
] as const;

export const faqs = [
  { question: "GrowDesk là gì?", answer: "GrowDesk là nền tảng tạo website bán hàng và quản lý thực đơn, đơn hàng, doanh thu cho cửa hàng và quán ăn." },
  { question: "Tôi có cần biết lập trình để sử dụng không?", answer: "Bạn có thể chọn giao diện, cập nhật thông tin cửa hàng và đăng thực đơn ngay trong khu vực quản lý." },
  { question: "Tôi có thể tạo website riêng cho cửa hàng không?", answer: "Bạn có thể tạo website cho cửa hàng, tùy chỉnh giao diện và chia sẻ đường dẫn để khách đặt món." },
  { question: "GrowDesk có hỗ trợ quản lý nhiều cửa hàng không?", answer: "Tài khoản có quyền ở nhiều cửa hàng có thể chọn cửa hàng cần quản lý khi đăng nhập." },
  { question: "Có thể sử dụng trên điện thoại không?", answer: "Bạn có thể truy cập GrowDesk bằng trình duyệt trên điện thoại để kiểm tra và xử lý đơn hàng." },
  { question: "Tôi có thể nâng cấp gói dịch vụ không?", answer: "Bạn có thể xem các lựa chọn nâng cấp và chi phí trong mục gói dịch vụ của cửa hàng." },
  { question: "Làm thế nào để đăng ký sử dụng?", answer: "Chọn nút đăng ký, tạo tài khoản và làm theo hướng dẫn để thiết lập cửa hàng." },
];
