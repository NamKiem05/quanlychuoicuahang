import Link from "next/link";
import { accountDisplayName } from "@/lib/auth/social-name";
import { staffRoleLabels } from "@/lib/store-permissions";
import { getMerchantContext } from "../../data";
import ProfileInfoCard, { type InfoRow } from "../profile-info-card";
import "../profile/account-hub.css";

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
    { icon: "mail", label: "Email", value: email ?? "Chưa cập nhật" },
    { icon: "store", label: "Cửa hàng", value: store?.name ?? "Chưa có cửa hàng" },
    { icon: "shield", label: "Vai trò", value: role },
  ];

  return (
    <main className="admin-content account-info-page">
      <Link className="account-info-back" href="/dashboard/account/profile">← Về tài khoản</Link>
      <ProfileInfoCard name={name} phone={profile?.phone ?? null} rows={rows} loadError={!!error}
        avatar={{ url: avatarUrl, initial: (name || email || "?").trim().charAt(0).toLocaleUpperCase("vi-VN"), hasUploaded: !!avatarPath }} />
    </main>
  );
}
