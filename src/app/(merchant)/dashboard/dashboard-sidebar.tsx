"use client";

import Link from "next/link";
import {storeThemeMenu,hasThemePermission} from '@/lib/store-theme-menu';
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import { featureEnabled, type MvpFeature } from "@/lib/mvp-features";
import type { PlanFeature } from "@/lib/merchant-plans";
import { canOpenDashboardPath, deliversOnly, type StorePermission } from "@/lib/store-permissions";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import "./dashboard-sidebar.css";

type MenuItem = { href?: string; label: string; icon: Parameters<typeof SidebarIcon>[0]["name"]; planFeature?: PlanFeature; hideForFood?: boolean; foodOnly?: boolean; feature?: MvpFeature; ownerOnly?: boolean };
/** Items outside the MVP scope are hidden; items without a page are "Sắp có" entries. */
const inMvpScope = (item: MenuItem) => item.href ? !item.feature || featureEnabled(item.feature) : featureEnabled("comingSoon");
const groups: { label: string; items: MenuItem[] }[] = [
  { label: "Tổng quan", items: [{ href: "/dashboard", label: "Dashboard", icon: "overview" }] },
  { label: "Kinh doanh", items: [
    { href: "/dashboard/menu", label: "Quản lý sản phẩm", icon: "box" },
    { href: "/dashboard/brands", label: "Thương hiệu", hideForFood: true, icon: "promotions", feature: "retail" },
    { href: "/dashboard/online-orders", label: "Đơn hàng Online", icon: "bag" },
    { href: "/dashboard/table-orders", label: "Đơn tại bàn", icon: "orders", foodOnly: true },
    { href: "/dashboard/kitchen", label: "Màn hình bếp", icon: "kitchen", foodOnly: true },
    { href: "/dashboard/orders", label: "Lịch sử đơn hàng", icon: "history" },
    { href: "/dashboard/cash-shift", label: "Đối soát ca", icon: "payment", foodOnly: true },
    { href: "/dashboard/tables", label: "Bàn & mã QR", icon: "qr", foodOnly: true },
    { href: "/dashboard/customers", label: "Khách hàng", icon: "accounts" },
    { href: "/dashboard/inventory", label: "Kho hàng", hideForFood: true, icon: "warehouse", feature: "retail" },
    { href: "/dashboard/shipping", label: "Vận chuyển", icon: "delivery" },
    { href: "/dashboard/payment", label: "Thanh toán", icon: "payment" },
    { label: "Đổi trả & khiếu nại", icon: "returns" },
  ] },
  { label: "Quản lý", items: [
    { href: "/dashboard/staff", label: "Nhân viên & phân quyền", icon: "admins", ownerOnly: true },
    // Who handled which order and how much each one collected: owner only, like the staff page.
    { href: "/dashboard/staff-activity", label: "Hoạt động nhân viên", icon: "history", ownerOnly: true },
    // Who is in a shift, closing a forgotten shift, cash still to hand over (202612060009): owner only.
    { href: "/dashboard/shift-management", label: "Quản lý ca", icon: "calendar", ownerOnly: true, foodOnly: true },
    { href: "/dashboard/tickets", label: "Yêu cầu hỗ trợ", icon: "headset" },
    { label: "Chat khách hàng", icon: "support" },
    { href: "/dashboard/notifications", label: "Thông báo", icon: "bell" },
    // Money of the store: owner only (themePermissions is null for the owner).
    { href: "/dashboard/end-of-day", label: "Báo cáo cuối ngày", icon: "chart", ownerOnly: true },
    { href: "/dashboard/reviews", label: "Đánh giá", icon: "reviews", feature: "reviews" },
  ] },
  { label: "Marketing", items: [
    { href: "/dashboard/promotions", label: "Mã giảm giá", icon: "promotions", planFeature: "promotions", feature: "promotions" },
    { label: "Khuyến mãi", icon: "promotions" },
    { href: "/dashboard/appearance#banner-settings", label: "Banner", icon: "image", planFeature: "appearance" },
    { label: "Bài viết & nội dung", hideForFood: true, icon: "pages" },
    { label: "SEO & Marketing", hideForFood: true, icon: "search" },
  ] },
  { label: "Quản lý giao diện", items:storeThemeMenu.map((item):MenuItem=>({href:"/dashboard/themes/"+item.slug,label:item.label,icon:item.icon,feature:"themeStudio"})) },
  { label: "Website", items: [
    { href: "/dashboard/appearance", label: "Giao diện", icon: "appearance", planFeature: "appearance" },

    { label: "Trang nội dung", icon: "pages" },
    { label: "Thư viện media", icon: "image" },
    { href: "/dashboard/domains", label: "Tên miền", icon: "domains", planFeature: "custom_domains", feature: "customDomains" },
  ] },
  { label: "Hệ thống", items: [
    { href: "/dashboard/store", label: "Cấu hình cửa hàng", icon: "settings" },
    { label: "Bảo mật", icon: "lock" },
    { label: "Nhật ký hoạt động", icon: "history" },
  ] },
];
const items = groups.flatMap((group) => group.items);

export default function DashboardSidebar({ themePermissions,storeName, storeId, initialPendingOrders, initialOpenTables, planFeatures, platformName, brandsEnabled, mode, permissions }: {
  themePermissions:string[]|null;
  /** Store permissions of the member (staff roles); pages they cannot open are not listed. */
  permissions: StorePermission[];
  mode: MerchandiseMode;
  brandsEnabled: boolean;
  platformName: string;
  storeName: string | null;
  storeId: string | null;
  /** Open work on the online board / tables with an open bill (src/lib/order-badges.ts). */
  initialPendingOrders: number | null;
  initialOpenTables: number | null;
  /** Paid features of the store's current plan; items needing another feature show a lock. */
  planFeatures: PlanFeature[];
}) {
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [livePendingOrders, setLivePendingOrders] = useState<number | null>(null);
  const pendingOrders = livePendingOrders ?? initialPendingOrders;
  const delivery = deliversOnly(permissions);
  // Tables with an open bill (food stores); null when it cannot be read.
  const [liveOpenTables, setLiveOpenTables] = useState<number | null>(null);
  const pendingTableOrders = liveOpenTables ?? initialOpenTables;

  useEffect(() => {
    if (!settingsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setSettingsOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [settingsOpen]);

  useEffect(() => {
    if (!storeId) return;
    const supabase = createClient();
    let timer: number | undefined;
    let request = 0;
    let disposed = false;
    const refreshCount = async () => {
      const current = ++request;
      const count = await countOpenOnlineOrders(supabase, storeId, delivery);
      if (!disposed && current === request && count !== null) setLivePendingOrders(count);
      if (mode !== "food" || delivery) return;
      const tables = await countOpenTables(supabase, storeId);
      if (!disposed && current === request && tables !== null) setLiveOpenTables(tables);
    };
    const queueRefresh = () => {
      if (disposed || document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void refreshCount();
      }, 250);
    };
    const channel = supabase.channel(`merchant-sidebar-pending-orders:${storeId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `store_id=eq.${storeId}` }, queueRefresh)
      .subscribe((status) => { if (status === "SUBSCRIBED") queueRefresh(); });
    const interval = window.setInterval(queueRefresh, 30_000);
    document.addEventListener("visibilitychange", queueRefresh);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", queueRefresh);
      void supabase.removeChannel(channel);
    };
  }, [storeId, mode, delivery]);
  const visibleGroups = (storeName ? groups : groups.slice(0, 1)).map((group) => ({ ...group, items: group.items.filter(item=>{
    if (!inMvpScope(item) || (mode === "food" && item.hideForFood) || (mode !== "food" && item.foodOnly) || (item.ownerOnly && themePermissions !== null)) return false;
    if (item.href && !canOpenDashboardPath(permissions, item.href)) return false;
    const entry=storeThemeMenu.find(v=>item.href==="/dashboard/themes/"+v.slug);return (!entry||hasThemePermission(themePermissions,entry.permission))&&(brandsEnabled||item.href!=="/dashboard/brands")}).map((item) => mode === "food" && item.href === "/dashboard/menu" ? { ...item, label: "Quản lý thực đơn", icon: "menu" as const } : item) }));
  // Food stores get the dine-in board in the bottom bar; coupon codes move to the "Cài đặt" menu.
  const mobileMainHrefs = ["/dashboard", "/dashboard/online-orders", "/dashboard/menu", mode === "food" ? "/dashboard/table-orders" : "/dashboard/promotions"];
  // Kitchen staff open only the kitchen screen: keep it one tap away on a phone.
  if (mode === "food" && !canOpenDashboardPath(permissions, "/dashboard/table-orders") && canOpenDashboardPath(permissions, "/dashboard/kitchen")) mobileMainHrefs.push("/dashboard/kitchen");
  const mobileMainItems = storeName ? mobileMainHrefs.map((href) => items.find((item) => item.href === href)!).filter((item) => inMvpScope(item) && canOpenDashboardPath(permissions, item.href!)).map((item) => mode === "food" && item.href === "/dashboard/menu" ? { ...item, label: "Món ăn", icon: "menu" as const } : mode === "food" && item.href === "/dashboard/table-orders" ? { ...item, label: "Tại bàn" } : item.href === "/dashboard/online-orders" ? { ...item, label: "Online" } : item) : items.slice(0, 1);
  const mobileSettingsItems = storeName ? visibleGroups.flatMap(g=>g.items).filter((item) => !mobileMainItems.some((main) => main.href === item.href && Boolean(item.href)) && (brandsEnabled || item.href !== "/dashboard/brands")) : [];
  // The "Cài đặt" sheet keeps the sidebar's groups, without the items already in the bottom bar.
  const mobileSettingsGroups = visibleGroups.map((group) => ({ ...group, items: group.items.filter((item) => mobileSettingsItems.includes(item)) })).filter((group) => group.items.length);
  const settingsIsActive = mobileSettingsItems.some((item) => item.href && !item.href.includes("#") && (pathname === item.href || pathname.startsWith(`${item.href}/`)));

  function isActive(href: string) {
    return href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  }

  function renderLink(item: MenuItem) {
    if (!item.href) return <span className="admin-sidebar-link merchant-sidebar-unavailable" key={item.label} aria-disabled="true" title="Chức năng chưa được triển khai"><SidebarIcon name={item.icon} />{item.label}<small>Sắp có</small></span>;
    if (item.planFeature && !planFeatures.includes(item.planFeature)) {
      return (
        <span className="admin-sidebar-link merchant-sidebar-locked" key={item.href} aria-disabled="true" title="Gói hiện tại chưa có tính năng này">
          <SidebarIcon name={item.icon} />
          {item.label}
          <span className="sr-only"> (Gói hiện tại chưa có tính năng này)</span>
          <span className="merchant-sidebar-lock"><SidebarIcon name="lock" /></span>
        </span>
      );
    }
    const active = !item.href.includes("#") && isActive(item.href);
    const isOrders = item.href === "/dashboard/online-orders";
    const isTableOrders = item.href === "/dashboard/table-orders";
    return (
      <Link className={`admin-sidebar-link${active ? " active" : ""}${isOrders || isTableOrders ? " merchant-sidebar-orders-link" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setSettingsOpen(false)}>
        <SidebarIcon name={item.icon} />
        {item.label}
        {isOrders && (
          <span className="merchant-sidebar-order-badge" data-has-orders={(pendingOrders ?? 0) > 0}
            aria-label={pendingOrders === null ? "Chưa tải được số đơn" : delivery ? `${pendingOrders} đơn cần giao` : `${pendingOrders} đơn online chưa xong`}>
            {pendingOrders === null ? "–" : pendingOrders > 9 ? "9+" : pendingOrders}
          </span>
        )}
        {isTableOrders && (pendingTableOrders ?? 0) > 0 && (
          <span className="merchant-sidebar-order-badge" data-has-orders="true" aria-label={`${pendingTableOrders} bàn chưa thanh toán`}>
            {pendingTableOrders! > 9 ? "9+" : pendingTableOrders}
          </span>
        )}
      </Link>
    );
  }

  return (
    <aside className="admin-sidebar">
      {/* Wordmark is the active store's name; before a store is chosen, fall back to the platform name. */}
      <Link className="brand admin-sidebar-brand" href={storeName ? "/dashboard" : "/"} aria-label={storeName ? `${storeName} - tổng quan cửa hàng` : `${platformName} - trang giới thiệu`} title={storeName ?? platformName}>
        <span className="admin-sidebar-wordmark">{storeName ?? platformName}</span>
      </Link>
      <nav className="admin-sidebar-nav dashboard-sidebar-nav" aria-label="Menu cửa hàng">
        <div className="sidebar-desktop-links">{visibleGroups.filter(group=>group.items.length).map((group) => <section className="merchant-sidebar-group" key={group.label} aria-label={group.label}><h2>{group.label}</h2>{group.items.map(renderLink)}</section>)}</div>
        <div className="sidebar-mobile-main">{mobileMainItems.map(renderLink)}</div>
        {storeName && <div className="sidebar-mobile-settings">
          <button className={`admin-sidebar-link sidebar-settings-toggle${settingsIsActive ? " active" : ""}`} type="button" aria-expanded={settingsOpen} aria-controls="dashboard-mobile-settings" onClick={() => setSettingsOpen((open) => !open)}>
            <SidebarIcon name="settings" />
            Cài đặt
          </button>
          {settingsOpen && <>
            <button className="merchant-mobile-sheet-backdrop" type="button" aria-label="Đóng menu" tabIndex={-1} onClick={() => setSettingsOpen(false)} />
            <div className="sidebar-mobile-settings-menu merchant-mobile-sheet" id="dashboard-mobile-settings" role="dialog" aria-label="Tất cả chức năng">
              <div className="merchant-mobile-sheet-head">
                <b>Tất cả chức năng</b>
                <button type="button" aria-label="Đóng" onClick={() => setSettingsOpen(false)}>×</button>
              </div>
              {mobileSettingsGroups.map((group) => <section key={group.label} aria-label={group.label}>
                <h3>{group.label}</h3>
                <div className="merchant-mobile-sheet-grid">{group.items.map(renderLink)}</div>
              </section>)}
            </div>
          </>}
        </div>}
      </nav>
      <div className="admin-sidebar-bottom">
        {storeName && <span className="merchant-store-pill"><span /> {storeName}</span>}
        <Link href="/">← Về trang chủ</Link>
      </div>
    </aside>
  );
}
