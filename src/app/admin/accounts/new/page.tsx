import Link from "next/link";
import { requirePlatformPermission } from "@/lib/platform-account";
import { createClient } from "@/lib/supabase/server";
import { createMerchantAccount } from "../actions";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "../../admin-list.css";
import Toast from "@/components/ui/toast";

export default async function NewAccount({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  await requirePlatformPermission(await createClient(), "accounts.manage");
  const query = await searchParams;
  return <main className="admin-content ui-page">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/accounts"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
    <header className="ui-page-head"><div><h1>Tạo tài khoản chủ cửa hàng</h1><p className="ui-page-meta">Người dùng tiếp tục đăng ký gói và cửa hàng bằng tài khoản này. Quyền chủ cửa hàng được gắn khi cửa hàng được tạo.</p></div></header>
    {query.message && <Toast message={query.message === "invalid" ? "Thông tin chưa hợp lệ. Hãy kiểm tra các trường." : "Không tạo được tài khoản. Email có thể đã tồn tại hoặc cấu hình quản trị chưa sẵn sàng."} variant="error" />}
    <section className="ui-card">
      <form className="al-form" action={createMerchantAccount}>
        <div className="ui-form-grid">
          <label className="ui-field"><span className="ui-required">Họ và tên</span><input className="ui-input" name="name" required minLength={2} maxLength={120} autoComplete="off" /></label>
          <label className="ui-field">Số điện thoại<input className="ui-input" name="phone" type="tel" maxLength={30} autoComplete="off" /></label>
          <label className="ui-field"><span className="ui-required">Email</span><input className="ui-input" name="email" type="email" required maxLength={254} autoComplete="off" /></label>
          <label className="ui-field"><span className="ui-required">Mật khẩu ban đầu</span><input className="ui-input" name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" /><span className="ui-hint">Ít nhất 8 ký tự</span></label>
        </div>
        <p className="ui-note">Email và số điện thoại chưa được đánh dấu xác minh, và hệ thống chưa gửi email xác minh tự động. Tài khoản có thể chưa đăng nhập được nếu Supabase yêu cầu xác minh email.</p>
        <div className="al-form-actions"><button className="ui-btn ui-btn-primary" type="submit">Tạo tài khoản</button><Link className="ui-btn" href="/admin/accounts">Hủy</Link></div>
      </form>
    </section>
  </main>;
}
