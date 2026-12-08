import Link from "next/link";
import AccountAvatar from "@/components/ui/account-avatar";
import { accountDisplayName } from "@/lib/auth/social-name";
import { getMerchantContext } from "../../data";

/** Personal details, opened from "Thông tin cá nhân" on the account page (../profile). */
export default async function AccountInfoPage() {
  const { supabase, userId, email, membership, store, avatarUrl, socialName } = await getMerchantContext();
  const { data: profile, error } = await supabase.from("profiles")
    .select("display_name, phone").eq("id", userId).maybeSingle();
  const role = membership?.role === "owner" ? "Chủ cửa hàng" : membership?.role === "staff" ? "Nhân viên" : "Chưa có vai trò cửa hàng";
  const name = accountDisplayName(profile?.display_name, email, socialName);
  const initial = (name || email || "G").charAt(0).toLocaleUpperCase("vi-VN");

  return (
    <main className="admin-content dashboard-profile">
      <header className="dashboard-profile-heading">
        <h1 className="admin-page-title">Thông tin tài khoản</h1>
        <Link className="dashboard-profile-back" href="/dashboard/account/profile">← Về tài khoản</Link>
      </header>
      <section className="dashboard-profile-card" aria-labelledby="dashboard-profile-title">
        <div className="dashboard-profile-banner">
          <AccountAvatar className="dashboard-profile-avatar" initial={initial} url={avatarUrl} />
          <div>
            <h2 id="dashboard-profile-title">{name || email || "Tài khoản của bạn"}</h2>
            <span className="dashboard-profile-role">{role}</span>
          </div>
        </div>
        <div className="dashboard-profile-body">
          {error && <p className="dashboard-account-error" role="alert">Chưa tải được họ tên và số điện thoại.</p>}
          <dl className="dashboard-account-details">
            <div><dt>Họ và tên</dt><dd>{name || "Chưa cập nhật"}</dd></div>
            <div><dt>Email</dt><dd>{email ?? "Chưa cập nhật"}</dd></div>
            <div><dt>Số điện thoại</dt><dd>{profile?.phone || "Chưa cập nhật"}</dd></div>
            <div><dt>Cửa hàng</dt><dd>{store?.name ?? "Chưa có cửa hàng"}</dd></div>
          </dl>
          <Link className="dashboard-profile-password-link" href="/dashboard/account">Đổi mật khẩu <span aria-hidden="true">→</span></Link>
        </div>
      </section>
    </main>
  );
}
