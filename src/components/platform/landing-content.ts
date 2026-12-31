export const signupHref = "/login?mode=signup";

export const navigation = [
  ["Tổng quan", "#platform-home"], ["Tính năng", "#tinh-nang"], ["Giải pháp", "#giai-phap"], ["Bảng giá", "#bang-gia"],
];

/** Label of the main button: it promises a free trial only when a plan on sale has one. */
export function signupLabelFor(plans: { trial_days: number }[]) {
  return plans.some((plan) => plan.trial_days > 0) ? "Trải nghiệm miễn phí" : "Đăng ký ngay";
}

/** Homepage sections that also have a page of their own. */
export const landingPages: Record<string, string> = { "#tinh-nang": "/tinh-nang", "#bang-gia": "/bang-gia" };

export const faqs = [
  { question: "GrowDesk là gì?", answer: "GrowDesk là nền tảng tạo website bán hàng và quản lý thực đơn, đơn hàng, doanh thu cho cửa hàng và quán ăn." },
  { question: "Tôi có thể tạo website riêng cho cửa hàng không?", answer: "Bạn có thể tạo website cho cửa hàng, tùy chỉnh giao diện và chia sẻ đường dẫn để khách đặt món." },
  { question: "GrowDesk có hỗ trợ quản lý nhiều cửa hàng không?", answer: "Tài khoản có quyền ở nhiều cửa hàng có thể chọn cửa hàng cần quản lý khi đăng nhập." },
  { question: "Có thể sử dụng trên điện thoại không?", answer: "Bạn có thể truy cập GrowDesk bằng trình duyệt trên điện thoại để kiểm tra và xử lý đơn hàng." },
  { question: "Làm thế nào để đăng ký sử dụng?", answer: "Chọn nút đăng ký, tạo tài khoản và làm theo hướng dẫn để thiết lập cửa hàng." },
];
