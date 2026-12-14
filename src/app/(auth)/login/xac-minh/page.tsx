import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { liveSessionStatus } from "@/lib/platform-account";
import { resolveLoginDestination } from "@/lib/auth/login-destination";
import { safeNextPath } from "@/lib/auth/two-factor";
import { RecoveryFrame } from "../../recovery-frame";
import TwoFactorForm from "./two-factor-form";

/**
 * Second sign-in step for accounts with an authenticator app (202612140004). Reached from the login
 * form, from the proxy when a password-only session opens a protected page, and from the session timer
 * when two-step sign-in was turned on from another device.
 */
export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(typeof next === "string" ? next : null);
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  const status = await liveSessionStatus(supabase);
  if (status === "expired") redirect("/login?message=session-expired");
  if (status === "active") {
    // Code already entered (or the app was removed): carry on.
    redirect(nextPath ?? (await resolveLoginDestination(supabase, userId, {}, { supportWorkspace: true }).catch(() => null)) ?? "/dashboard");
  }

  return <RecoveryFrame
    lead="Đăng nhập hai lớp."
    detail="Tài khoản này đã bật xác thực hai lớp. Ngoài mật khẩu, cần thêm mã 6 số từ ứng dụng xác thực trên điện thoại của bạn."
    label="Xác minh đăng nhập">
    <TwoFactorForm nextPath={nextPath} />
  </RecoveryFrame>;
}
