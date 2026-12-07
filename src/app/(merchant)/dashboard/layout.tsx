import SessionTimeout from "@/components/ui/session-timeout";
import { Suspense, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import LoadingScreen from "@/components/ui/loading-screen";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import DashboardAccountMenu from "./account-menu";
import DashboardSidebar from "./dashboard-sidebar";
import MobileMenuButton from "./mobile-menu-button";
import OrderNotificationBell from "./order-notification-bell";
import { getMerchantContext } from "./data";
import StoreAdminChat from "@/components/chat/store-admin-chat";
import { getStorePlanFeatures } from "@/lib/merchant-billing";
import type { PlanFeature } from "@/lib/merchant-plans";
import PlatformNoticeLink from "./platform-notice-link";
import "@/components/admin/platform-notifications.css";
import ActiveStoreFormGuard from "./active-store-form-guard";
import { isMerchandiseMode } from "@/lib/merchandise-mode";
import { accountDisplayName } from "@/lib/auth/social-name";
import { canOpenDashboardPath, deliversOnly } from "@/lib/store-permissions";
import { countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import SidebarIcon from "@/components/ui/sidebar-icon";
import ThemeToggle from "@/components/ui/theme-toggle";
import "./merchant-topbar.css";
import "../../dashboard-theme.generated.css";
import "../../dashboard-theme.css";
import "./store-setup.css";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // Per-request: the plan feature check (getStorePlanFeatures) compares against the current time.
  await connection();
  const [{ supabase, store, email, membership, userId, avatarUrl, socialName, staffRole, permissions }, { settings }] = await Promise.all([getMerchantContext(), getPlatformSettings()]);
  const [themeGrants, profile] = await Promise.all([
    store && membership?.role === "staff"
      ? supabase.from("store_theme_staff_permissions").select("permissions").eq("store_id", store.id).eq("user_id", userId).maybeSingle()
      : null,
    socialName ? supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle() : null,
  ]);
  const displayName = accountDisplayName(profile?.data?.display_name, email, socialName);
  const themePermissions:string[]|null=membership?.role==="owner"?null:themeGrants?.data?.permissions??[];
  const branding = settings ?? defaultPlatformSettings;
  const [modeResult, brandsModule, orderCount, planFeatures, openTables] = store
    ? await Promise.all([
      supabase.rpc("get_store_merchandise_mode", { target_store: store.id }),
      supabase.rpc("store_module_enabled", { target_store: store.id, target_module: "brands" }),
      // Menu badges: open work on the online board and tables with an open bill (src/lib/order-badges.ts).
      countOpenOnlineOrders(supabase, store.id, deliversOnly(permissions)),
      getStorePlanFeatures(supabase, store.id),
      canOpenDashboardPath(permissions, "/dashboard/table-orders") ? countOpenTables(supabase, store.id) : null,
    ])
    : [{ data: "general" }, { data: false, error: null }, null, [] as PlanFeature[], null];
  const mode = isMerchandiseMode(modeResult.data) ? modeResult.data : "general";
  const pendingOrderCount = orderCount;

  // No store yet: a focused first-run screen (welcome + create-store form) without sidebar or search.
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
      <DashboardSidebar themePermissions={themePermissions} mode={mode} brandsEnabled={!brandsModule.error && brandsModule.data === true} platformName={branding.platform_name} key={`sidebar:${store?.id ?? "none"}`} storeName={store?.name ?? null} storeId={store?.id ?? null} initialPendingOrders={pendingOrderCount} initialOpenTables={openTables} planFeatures={planFeatures} permissions={permissions} />
      <div className="admin-workspace">
        <header className="admin-topbar merchant-topbar">
          {/* Phones only (the search and sidebar are hidden there): the menu button and the store being managed. */}
          <div className="merchant-topbar-store">
            <MobileMenuButton />
            <Link href="/dashboard" aria-label={`${store.name} - tổng quan cửa hàng`}><b>{store.name}</b></Link>
          </div>
          {canOpenDashboardPath(permissions, "/dashboard/orders") && <form className="admin-topbar-search merchant-topbar-search" action="/dashboard/orders" role="search">
            <SidebarIcon name="search" />
            <input aria-label="Tìm kiếm đơn hàng" type="search" name="q" placeholder="Tìm kiếm đơn hàng, khách hàng..." />
            <kbd>Enter</kbd>
          </form>}
          <div className="merchant-topbar-actions">
            {store && <OrderNotificationBell storeId={store.id} storeName={store.name} permissions={permissions} userId={userId} />}
            {store && <PlatformNoticeLink storeId={store.id} />}
            <ThemeToggle className="merchant-theme-toggle" />
            <DashboardAccountMenu storeName={store?.name ?? null} email={email} role={membership?.role ?? null} staffRole={staffRole} avatarUrl={avatarUrl} displayName={displayName} />
          </div>
        </header>
        <div className="admin-page-content"><SessionTimeout /><Suspense fallback={<LoadingScreen contained />}>{children}</Suspense></div>
      </div>
      {store && <StoreAdminChat mode="merchant" theme="admin" storeId={store.id} storeName={store.name} />}
    </div>
  );
}
