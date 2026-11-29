import SessionTimeout from "@/components/ui/session-timeout";
import { Suspense, type ReactNode } from "react";
import AccessDenied from "./access-denied";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import AdminHeader from "./admin-header";
import AdminNavigation from "./admin-navigation";
import LoadingScreen from "@/components/ui/loading-screen";
import AdminChatNotificationsProvider from "./admin-chat-notifications";
import "./admin-navigation.css";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <AdminRequestLayout>{children}</AdminRequestLayout>
    </Suspense>
  );
}

async function AdminRequestLayout({ children }: { children: ReactNode }) {
  await connection();
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  if (!authData?.claims?.sub) redirect("/login");

  const [{ settings }, { data: isAdmin }] = await Promise.all([getPlatformSettings(), supabase.rpc("is_platform_admin")]);
  const branding = settings ?? defaultPlatformSettings;
  const support = isAdmin ? null : await supabase.rpc("has_support_ticket_permission");
  const supportOnly = !isAdmin && support?.data === true && !support.error;
  if (!isAdmin && !supportOnly) {
    const { data: access } = await supabase.rpc("platform_account_access");
    const inactive = access === "admin_inactive";
    const supportHref = branding.contact_email ? `mailto:${branding.contact_email}`
      : branding.support_phone ? `tel:${branding.support_phone}` : inactive ? undefined : "/dashboard/tickets";
    return <AccessDenied brand={branding.platform_name} account={authData.claims.email || "Tài khoản"}
      inactive={inactive} supportHref={supportHref} />;
  }

  const [storeResult, { data: profile }] = await Promise.all([
    supportOnly ? Promise.resolve({ data: [], error: null }) : supabase.from("stores").select("id, name").order("name"),
    supabase.from("profiles").select("display_name").eq("id", authData.claims.sub).maybeSingle(),
  ]);
  return (
    <AdminChatNotificationsProvider stores={storeResult.data ?? []}>
      <div className="admin-app-shell admin-platform-shell">
        <AdminNavigation supportOnly={supportOnly} platformName={branding.platform_name} logoUrl={branding.logo_url} />
        <div className="admin-workspace">
          <AdminHeader storeError={Boolean(storeResult.error)} supportOnly={supportOnly} userId={authData.claims.sub} name={profile?.display_name || authData.claims.email || "Tài khoản"} stores={storeResult.data ?? []} />
          <div className="admin-page-content"><SessionTimeout /><Suspense fallback={<LoadingScreen contained />}>{children}</Suspense></div>
        </div>
      </div>
    </AdminChatNotificationsProvider>
  );
}


