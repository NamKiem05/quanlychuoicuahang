import type { ToastVariant } from "@/lib/toast";

// Result messages of the account actions, shown on the list and on the account page (?message=key).
export const accountMessages: Record<string, { text: string; variant: ToastVariant }> = {
  "invalid-account-action": { text: "Thao tác tài khoản không hợp lệ.", variant: "error" },
  "account-self-protected": { text: "Bạn không thể khóa chính tài khoản quản trị của mình.", variant: "error" },
  "account-admin-protected": { text: "Tài khoản quản trị nền tảng được bảo vệ, không thao tác được tại đây.", variant: "error" },
  "account-update-failed": { text: "Chưa cập nhật được tài khoản. Hãy thử lại.", variant: "error" },
  "account-suspended": { text: "Đã khóa tài khoản. Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.", variant: "success" },
  "account-reactivated": { text: "Đã mở khóa tài khoản.", variant: "success" },
  "account-mfa-removed": { text: "Đã gỡ xác thực hai lớp. Người dùng đăng nhập lại bằng mật khẩu và nên bật lại trên điện thoại mới.", variant: "success" },
  "account-mfa-none": { text: "Tài khoản này chưa bật xác thực hai lớp.", variant: "error" },
  "email-changed": { text: "Đã đổi email đăng nhập và đăng xuất tài khoản trên mọi thiết bị. Hãy hướng dẫn chủ quán dùng Quên mật khẩu với email mới.", variant: "success" },
  "email-changed-sessions-kept": { text: "Đã đổi email đăng nhập nhưng chưa đăng xuất được các thiết bị cũ. Hãy thử khóa rồi mở khóa tài khoản.", variant: "error" },
  "email-change-unconfirmed": { text: "Hãy xác minh đúng chủ tài khoản và đánh dấu ô xác nhận trước khi đổi email.", variant: "error" },
  "email-change-invalid": { text: "Email mới chưa hợp lệ.", variant: "error" },
  "email-change-same": { text: "Email mới trùng với email hiện tại.", variant: "error" },
  "email-change-taken": { text: "Email này đã thuộc một tài khoản khác.", variant: "error" },
  created: { text: "Đã tạo tài khoản. Email chưa được xác minh và chưa có email xác minh tự động.", variant: "success" },
  updated: { text: "Đã cập nhật thông tin.", variant: "success" },
  invalid: { text: "Thông tin chưa hợp lệ.", variant: "error" },
  failed: { text: "Chưa cập nhật được thông tin.", variant: "error" },
};
