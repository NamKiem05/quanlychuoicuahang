import SessionTimeout from "@/components/ui/session-timeout";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import LoadingScreen from "@/components/ui/loading-screen";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import DashboardAccountMenu from "./account-menu";
import DashboardSidebar from "./dashboard-sidebar";
import MenuToggleButton from "./menu-toggle-button";
import OrderNotificationBell from "./order-notification-bell";
import { getMerchantContext, getPlanFeatures, getStoreMode, getStoreModuleEnabled } from "./data";
import StoreAdminChat from "@/components/chat/store-admin-chat";
import type { PlanFeature } from "@/lib/merchant-plans";
import "@/components/admin/platform-notifications.css";
import ActiveStoreFormGuard from "./active-store-form-guard";
import { accountDisplayName } from "@/lib/auth/social-name";
import { canOpenDashboardPath, deliversOnly } from "@/lib/store-permissions";
import { countOpenOnlineOrders, countDueRefunds, countOpenTables } from "@/lib/order-badges";
import ThemeToggle from "@/components/ui/theme-toggle";
import "./merchant-topbar.css";
import "../../dashboard-theme.generated.css";
import "../../dashboard-theme.css";
import "./store-setup.css";
import PwaSetup from "./pwa-setup";
import OrderPushPrompt from "./order-push-prompt";
import StaffInviteNotice from "./staff-invite-notice";
import PlatformFeedbackPrompt from "./platform-feedback-prompt";
import PlanBadge from "./plan-badge";
import { wantsOrderNotice } from "@/lib/order-notices";

/** The store-management pages install as the "GrowDesk" app (manifest and icons in public/pwa). */
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getPlatformSettings();
  return {
    manifest: "/pwa/dashboard.webmanifest",
    appleWebApp: { capable: true, title: "GrowDesk", statusBarStyle: "default" },
    // Setting icons here replaces the root layout's, so the platform favicon is repeated.
    icons: { icon: settings?.favicon_url || "/default-favicon.ico", apple: "/pwa/apple-touch-icon.png" },
  };
}

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // Per-request: the plan feature check (getStorePlanFeatures) compares against the current time.
  await connection();
  const [{ supabase, store, email, membership, userId, avatarUrl, socialName, savedDisplayName, staffRole, permissions }, { settings }] = await Promise.all([getMerchantContext(), getPlatformSettings()]);
  // One round of queries: everything below depends only on the context above. The mode, module and
  // plan checks are shared with the page through React cache (./data.ts).
  const [themeGrants, mode, brandsModule, orderCount, planFeatures, openTables, dueRefunds] = await Promise.all([
    store && membership?.role === "staff"
      ? supabase.from("store_theme_staff_permissions").select("permissions").eq("store_id", store.id).eq("user_id", userId).maybeSingle()
      : null,
    store ? getStoreMode(store.id) : "general" as const,
    store ? getStoreModuleEnabled(store.id, "brands") : { enabled: false, failed: false },
    // Menu badges: open work on the online board and tables with an open bill (src/lib/order-badges.ts).
    store ? countOpenOnlineOrders(supabase, store.id, deliversOnly(permissions)) : null,
    store ? getPlanFeatures(store.id) : [] as PlanFeature[],
    store && canOpenDashboardPath(permissions, "/dashboard/table-orders") ? countOpenTables(supabase, store.id) : null,
    store && canOpenDashboardPath(permissions, "/dashboard/refunds") ? countDueRefunds(supabase, store.id) : null,
  ]);
  const displayName = accountDisplayName(savedDisplayName, email, socialName);
  const themePermissions:string[]|null=membership?.role==="owner"?null:themeGrants?.data?.permissions??[];
  const branding = settings ?? defaultPlatformSettings;
  const pendingOrderCount = orderCount;

  // No store yet: a focused first-run screen (welcome + create-store form) without sidebar.
  if (!store) {
    return (
      <div className="merchant-onboarding-shell">
        <header className="merchant-onboarding-top">
          {/* Platform favicon (admin settings, same fallback as the root layout) as the brand mark. */}
          <span className="merchant-onboarding-brand">
            <Image src={branding.favicon_url || "/default-favicon.ico"} width={32} height={32} alt="" unoptimized />
            {branding.platform_name}
          </span>
          <DashboardAccountMenu storeName={null} email={email} role={membership?.role ?? null} avatarUrl={avatarUrl} displayName={displayName} />
        </header>
        <SessionTimeout />
        <Suspense fallback={<LoadingScreen contained />}>{children}</Suspense>
      </div>
    );
  }

  return (
    <div className="admin-app-shell admin-platform-shell merchant-dashboard-shell">
      {/* Keys are prefixed: these siblings remount on store switch but must not share one key. */}
      {store && <ActiveStoreFormGuard key={`guard:${store.id}`} storeId={store.id} />}
      <DashboardSidebar themePermissions={themePermissions} mode={mode} brandsEnabled={brandsModule.enabled} platformName={branding.platform_name} platformIcon={branding.favicon_url || "/default-favicon.ico"} key={`sidebar:${store?.id ?? "none"}`} storeName={store?.name ?? null} storeId={store?.id ?? null} initialPendingOrders={pendingOrderCount} initialOpenTables={openTables} initialDueRefunds={dueRefunds} planFeatures={planFeatures} permissions={permissions} />
      <div className="admin-workspace">
        <header className="admin-topbar merchant-topbar">
          {/* The menu button (hides the sidebar on computers, opens the menu on phones), then the store
              being managed. The name of the page is its own <h1>. */}
          <div className="merchant-topbar-store">
            <MenuToggleButton />
            <span className="merchant-topbar-store-name" title={store.name}>{store.name}</span>
          </div>
          <div className="merchant-topbar-actions">
            <Suspense fallback={null}><PlanBadge supabase={supabase} storeId={store.id} owner={membership?.role === "owner"} /></Suspense>
            <StoreAdminChat key={`chat:${store.id}`} mode="merchant" theme="admin" storeId={store.id} storeName={store.name} />
            {store && <OrderNotificationBell storeId={store.id} storeName={store.name} permissions={permissions} userId={userId} />}
            <ThemeToggle className="merchant-theme-toggle" />
            <DashboardAccountMenu storeName={store?.name ?? null} email={email} role={membership?.role ?? null} staffRole={staffRole} avatarUrl={avatarUrl} displayName={displayName} />
          </div>
        </header>
        <div className="admin-page-content"><SessionTimeout />
          <Suspense fallback={null}><StaffInviteNotice supabase={supabase} /></Suspense>
          {wantsOrderNotice(permissions, "new_order", null) && <OrderPushPrompt key={`push:${store.id}`} storeId={store.id} />}
          {membership?.role === "owner" && <PlatformFeedbackPrompt key={`feedback:${store.id}`} storeId={store.id} />}
          <Suspense fallback={<LoadingScreen contained />}>{children}</Suspense></div>
      </div>
      <PwaSetup />
    </div>
  );
}
