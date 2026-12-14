import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { twoFactorPath } from "@/lib/auth/two-factor";
import { RecoveryFrame } from "../../recovery-frame";
import StaffSetupForm from "./staff-setup-form";
import "./staff-setup.css";

export const metadata = { title: "Thiết lập xác thực hai lớp | GrowDesk" };

/**
 * Platform staff (admins and staff with a role) must sign in with an authenticator app
 * (202612140006). A staff account without one is sent here before any admin page opens; adding the
 * app needs no admin permission.
 */
export default async function StaffTwoFactorSetup() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  const { data: state, error } = await supabase.rpc("platform_staff_mfa_state");
  if (error || state === "none" || state === "ok") redirect("/admin");
  if (state === "verify") redirect(twoFactorPath("/admin"));

  return <RecoveryFrame
    lead="Bảo vệ tài khoản quản trị."
    detail="Tài khoản quản trị xem được dữ liệu của mọi cửa hàng, nên bắt buộc đăng nhập hai lớp: ngoài mật khẩu, cần thêm mã 6 số từ ứng dụng trên điện thoại."
    label="Thiết lập xác thực hai lớp">
    <StaffSetupForm />
  </RecoveryFrame>;
}
