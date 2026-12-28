import Link from "next/link";
import { accountDisplayName } from "@/lib/auth/social-name";
import { staffRoleLabels } from "@/lib/store-permissions";
import { getMerchantContext } from "../../data";
import ProfileInfoCard, { type InfoRow } from "../profile-info-card";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "../account.css";

/**
 * Personal details with "Chỉnh sửa" (name and phone), opened from "Thông tin cá nhân" on the phone
 * account page (../profile). Computers show the same card on the account page itself.
 */
export default async function AccountInfoPage() {
  const { supabase, userId, email, membership, store, staffRole, socialName, avatarUrl, avatarPath } = await getMerchantContext();
  const { data: profile, error } = await supabase.from("profiles")
    .select("display_name, phone").eq("id", userId).maybeSingle();
  const role = membership?.role === "owner" ? "Chủ cửa hàng" : membership?.role === "staff" ? (staffRole ? staffRoleLabels[staffRole] : "Nhân viên") : "Chưa có vai trò cửa hàng";
  const name = accountDisplayName(profile?.display_name, email, socialName);
  const rows: InfoRow[] = [
    { label: "Email", value: email ?? "Chưa cập nhật" },
    { label: "Cửa hàng", value: store?.name ?? "Chưa có cửa hàng" },
    { label: "Vai trò", value: role },
  ];

  return (
    <main className="admin-content ui-page ac-page">
      <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/dashboard/account/profile"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
      <header className="ui-page-head"><div><h1>Thông tin cá nhân</h1></div></header>
      <ProfileInfoCard title="Hồ sơ của bạn" name={name} phone={profile?.phone ?? null} rows={rows} loadError={!!error}
        avatar={{ url: avatarUrl, initial: (name || email || "?").trim().charAt(0).toLocaleUpperCase("vi-VN"), hasUploaded: !!avatarPath }} />
    </main>
  );
}
