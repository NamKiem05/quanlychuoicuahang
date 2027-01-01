import SessionTimeout from "@/components/ui/session-timeout";
import { Suspense, type ReactNode } from "react";
import AccessDenied from "./access-denied";
import { redirect } from "next/navigation";
import { twoFactorPath } from "@/lib/auth/two-factor";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import AdminHeader from "./admin-header";
import AdminNavigation from "./admin-navigation";
import RouteSkeleton from "@/components/ui/route-skeleton";
import MonitoringReaderShell from "./monitoring/reader-shell";
import AdminChatNotificationsProvider from "./admin-chat-notifications";
import "./admin-navigation.css";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { myPlatformPermissions } from "@/lib/platform-account";
import { fullAccess } from "@/lib/platform-permissions";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import { accountAvatarUrl } from "@/lib/avatar/url";
import { accountDisplayName, socialProfileName } from "@/lib/auth/social-name";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await connection();
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  if (!authData?.claims?.sub) redirect("/login");
  // Platform staff must sign in with an authenticator app (202612140006): set one up first, or enter its code.
  const { data: mfaState, error: mfaError } = await supabase.rpc("platform_staff_mfa_state");
  if (!mfaError && mfaState === "enroll") redirect("/login/thiet-lap-xac-thuc");
  if (!mfaError && mfaState === "verify") redirect(twoFactorPath("/admin"));

  const [{ settings }, permissions] = await Promise.all([getPlatformSettings(), myPlatformPermissions(supabase)]);
  const branding = settings ?? defaultPlatformSettings;
  const isAdmin = permissions.includes(fullAccess);
  if (!permissions.length) {
    // An account with only a monitoring read grant opens the monitoring pages in a small frame of their own.
    const [{ data: access }, { data: monitoringReader }] = await Promise.all([supabase.rpc("platform_account_access"), supabase.rpc("monitor_can_read")]);
    const inactive = access === "admin_inactive";
    const supportHref = branding.contact_email ? `mailto:${branding.contact_email}`
      : branding.support_phone ? `tel:${branding.support_phone}` : inactive ? undefined : "/dashboard/tickets";
    const denied = <AccessDenied brand={branding.platform_name} account={authData.claims.email || "Tài khoản"}
      inactive={inactive} supportHref={supportHref} />;
    return monitoringReader === true ? <MonitoringReaderShell denied={denied}>{children}</MonitoringReaderShell> : denied;
  }

  const canSecurity = isAdmin || permissions.includes("system.manage");
  const [storeResult, { data: profile }, staffRole, alertCounts] = await Promise.all([
    // Store names for chat notifications: only staff who can see stores or chats read them.
    isAdmin || permissions.includes("stores.view") || permissions.includes("chat.manage") ? supabase.from("stores").select("id, name").order("name") : Promise.resolve({ data: [], error: null }),
    supabase.from("profiles").select("display_name, avatar_path").eq("id", authData.claims.sub).maybeSingle(),
    isAdmin ? Promise.resolve({ data: null }) : supabase.from("platform_staff_roles").select("role_code").eq("user_id", authData.claims.sub).maybeSingle(),
    // New security alerts, shown as a badge on Bảo mật › Trung tâm cảnh báo.
    canSecurity ? supabase.rpc("admin_security_alert_counts") : Promise.resolve({ data: null }),
  ]);
  const newAlerts = (alertCounts.data as { new_count: number }[] | null)?.[0]?.new_count ?? 0;
  const roleName = isAdmin ? "Quản trị viên nền tảng" : staffRoleLabels[staffRole.data?.role_code ?? ""] ?? "Nhân viên nền tảng";
  const { user_metadata: userMetadata, app_metadata: appMetadata, email } = authData.claims;
  const socialName = socialProfileName(userMetadata, appMetadata?.providers);
  const displayName = accountDisplayName(profile?.display_name, email, socialName);
  return (
    <AdminChatNotificationsProvider stores={storeResult.data ?? []}>
      <div className="admin-app-shell admin-platform-shell">
        <AdminNavigation permissions={permissions} platformName={branding.platform_name} securityAlerts={newAlerts} />
        <div className="admin-workspace">
          <AdminHeader storeError={Boolean(storeResult.error)} permissions={permissions} roleName={roleName} userId={authData.claims.sub} name={displayName || email || "Tài khoản"} avatarUrl={accountAvatarUrl(profile?.avatar_path, userMetadata)} hasUploadedAvatar={!!profile?.avatar_path} stores={storeResult.data ?? []} />
          <div className="admin-page-content"><SessionTimeout /><Suspense fallback={<RouteSkeleton />}>{children}</Suspense></div>
        </div>
      </div>
    </AdminChatNotificationsProvider>
  );
}


