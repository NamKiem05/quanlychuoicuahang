"use client";

import Link from "next/link";
import {storeThemeMenu,hasThemePermission} from '@/lib/store-theme-menu';
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import { featureEnabled, type MvpFeature } from "@/lib/mvp-features";
import type { PlanFeature } from "@/lib/merchant-plans";
import { canOpenDashboardPath, deliversOnly, type StorePermission } from "@/lib/store-permissions";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { dashboardMenuOpenEvent, dashboardMenuStateEvent } from "./dashboard-menu-events";
import { createClient } from "@/lib/supabase/client";
import { countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import "./dashboard-sidebar.css";

type MenuItem = { href?: string; label: string; icon: Parameters<typeof SidebarIcon>[0]["name"]; planFeature?: PlanFeature; hideForFood?: boolean; foodOnly?: boolean; feature?: MvpFeature; ownerOnly?: boolean };
/** Items outside the MVP scope are hidden; items without a page are "Sắp có" entries. */
const inMvpScope = (item: MenuItem) => item.href ? !item.feature || featureEnabled(item.feature) : featureEnabled("comingSoon");
const groups: { label: string; items: MenuItem[] }[] = [
  { label: "Tổng quan", items: [{ href: "/dashboard", label: "Dashboard", icon: "overview" }] },
  { label: "Bán hàng", items: [
    { href: "/dashboard/online-orders", label: "Đơn hàng Online", icon: "bag" },
    { href: "/dashboard/take-order", label: "Gọi món", icon: "plus", foodOnly: true },
    { href: "/dashboard/table-orders", label: "Đơn tại bàn", icon: "orders", foodOnly: true },
    { href: "/dashboard/kitchen", label: "Màn hình bếp", icon: "kitchen", foodOnly: true },
    { href: "/dashboard/orders", label: "Lịch sử đơn hàng", icon: "history" },
    { label: "Đổi trả & khiếu nại", icon: "returns" },
  ] },
  { label: "Thực đơn & kho", items: [
    { href: "/dashboard/menu", label: "Quản lý sản phẩm", icon: "box" },
    { href: "/dashboard/brands", label: "Thương hiệu", hideForFood: true, icon: "promotions", feature: "retail" },
    { href: "/dashboard/inventory", label: "Kho hàng", hideForFood: true, icon: "warehouse", feature: "retail" },
  ] },
  { label: "Ca & doanh thu", items: [
    { href: "/dashboard/cash-shift", label: "Đối soát ca", icon: "payment", foodOnly: true, planFeature: "cash_shifts" },
    // Who is in a shift, closing a forgotten shift, cash still to hand over (202612060009): owner only.
    { href: "/dashboard/shift-management", label: "Quản lý ca", icon: "calendar", ownerOnly: true, foodOnly: true, planFeature: "cash_shifts" },
    // Money of the store: owner only (themePermissions is null for the owner).
    { href: "/dashboard/end-of-day", label: "Báo cáo cuối ngày", icon: "chart", ownerOnly: true },
  ] },
  // Profit management (202612230001): costs, expenses and profit of the store, owner only.
  { label: "Tài chính", items: [
    { href: "/dashboard/finance", label: "Tổng quan tài chính", icon: "pulse", ownerOnly: true, planFeature: "finance" },
    { href: "/dashboard/finance/expenses", label: "Chi phí", icon: "payment", ownerOnly: true, planFeature: "finance" },
    { href: "/dashboard/finance/costs", label: "Giá vốn món", icon: "box", ownerOnly: true, planFeature: "finance" },
    { href: "/dashboard/finance/dishes", label: "Lợi nhuận món", icon: "chart", ownerOnly: true, planFeature: "finance" },
    { href: "/dashboard/finance/reports", label: "Báo cáo tài chính", icon: "pages", ownerOnly: true, planFeature: "finance" },
  ] },
  // Ingredient stock (202612230003): owner, manager and kitchen (inventory.manage); money for the owner only.
  { label: "Kho nguyên liệu", items: [
    { href: "/dashboard/stock", label: "Tổng quan kho", icon: "warehouse", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/ingredients", label: "Nguyên liệu", icon: "box", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/receipts", label: "Nhập kho", icon: "arrowDown", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/issues", label: "Xuất kho", icon: "arrowUp", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/transfers", label: "Điều chuyển kho", icon: "swap", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/counts", label: "Kiểm kê", icon: "layers", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/recipes", label: "Công thức món", icon: "menu", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/sales", label: "Bán hàng trừ kho", icon: "bag", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/suppliers", label: "Nhà cung cấp", icon: "delivery", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/history", label: "Lịch sử kho", icon: "history", foodOnly: true, planFeature: "inventory" },
    { href: "/dashboard/stock/warehouses", label: "Danh sách kho", icon: "folders", foodOnly: true, planFeature: "inventory" },
  ] },
  { label: "Khách hàng & marketing", items: [
    { href: "/dashboard/customers", label: "Khách hàng", icon: "accounts", planFeature: "customers" },
    { href: "/dashboard/reviews", label: "Đánh giá", icon: "reviews", feature: "reviews" },
    { label: "Chat khách hàng", icon: "support" },
    { href: "/dashboard/promotions", label: "Mã giảm giá", icon: "promotions", planFeature: "promotions", feature: "promotions" },
    { label: "Khuyến mãi", icon: "promotions" },
    { href: "/dashboard/appearance#banner-settings", label: "Banner", icon: "image", planFeature: "appearance" },
    { label: "Bài viết & nội dung", hideForFood: true, icon: "pages" },
    { label: "SEO & Marketing", hideForFood: true, icon: "search" },
  ] },
  { label: "Nhân viên", items: [
    { href: "/dashboard/staff", label: "Nhân viên & phân quyền", icon: "admins", ownerOnly: true },
    // Who handled which order and how much each one collected: owner only, like the staff page.
    { href: "/dashboard/staff-activity", label: "Hoạt động nhân viên", icon: "history", ownerOnly: true },
    // Who changed prices, promotion codes, the bank account, store settings or staff (202612140014): owner only.
    { href: "/dashboard/change-log", label: "Lịch sử thay đổi", icon: "pages", ownerOnly: true },
  ] },
  { label: "Quản lý giao diện", items:storeThemeMenu.map((item):MenuItem=>({href:"/dashboard/themes/"+item.slug,label:item.label,icon:item.icon,feature:"themeStudio"})) },
  { label: "Website", items: [
    { href: "/dashboard/appearance", label: "Giao diện", icon: "appearance", planFeature: "appearance" },

    { label: "Trang nội dung", icon: "pages" },
    { label: "Thư viện media", icon: "image" },
    { href: "/dashboard/domains", label: "Tên miền", icon: "domains", planFeature: "custom_domains", feature: "customDomains" },
  ] },
  { label: "Cài đặt", items: [
    { href: "/dashboard/store", label: "Cấu hình cửa hàng", icon: "settings" },
    { href: "/dashboard/tables", label: "Bàn & mã QR", icon: "qr", foodOnly: true },
    { href: "/dashboard/payment", label: "Thanh toán", icon: "payment" },
    { href: "/dashboard/shipping", label: "Vận chuyển", icon: "delivery" },
    // Plans, trial and service invoices live outside the dashboard layout (/merchant-plan), owner only.
    { href: "/merchant-plan", label: "Gói dịch vụ", icon: "layers", ownerOnly: true },
    { href: "/dashboard/notifications", label: "Thông báo", icon: "bell" },
    { href: "/dashboard/tickets", label: "Yêu cầu hỗ trợ", icon: "headset" },
    { label: "Bảo mật", icon: "lock" },
    { label: "Nhật ký hoạt động", icon: "history" },
  ] },
];
const items = groups.flatMap((group) => group.items);

/** Phone dock, last item: the member's account (profile, with the password change one tap further). */
const mobileAccountItem: MenuItem = { href: "/dashboard/account/profile", label: "Tài khoản", icon: "accounts" };

/** Pages reached from elsewhere (the account menu), not from the sidebar. */
const otherPageTitles: Record<string, string> = { "/dashboard/account": "Tài khoản" };

/**
 * Title of the dashboard page at pathname, for the header (page-title.tsx): the label of the menu
 * item it belongs to (the longest matching link, so /dashboard/menu/order is "Quản lý thực đơn"),
 * "Tổng quan" for the overview, null for a page outside the menu.
 */
export function dashboardPageTitle(pathname: string, mode: MerchandiseMode): string | null {
  if (pathname === "/dashboard") return "Tổng quan";
  let best: { href: string; label: string } | null = null;
  const links = [...items.flatMap((item) => item.href && !item.href.includes("#") ? [{ href: item.href, label: item.label }] : []),
    ...Object.entries(otherPageTitles).map(([href, label]) => ({ href, label }))];
  for (const link of links) {
    if (link.href === "/dashboard" || !(pathname === link.href || pathname.startsWith(`${link.href}/`))) continue;
    if (!best || link.href.length > best.href.length) best = link;
  }
  if (!best) return null;
  return mode === "food" && best.href === "/dashboard/menu" ? "Quản lý thực đơn" : best.label;
}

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
  // Phones: the vertical menu opened by the header's menu button (menu-toggle-button.tsx).
  const [menuOpen, setMenuOpen] = useState(false);
  const menuClose = useRef<HTMLButtonElement>(null);
  const [livePendingOrders, setLivePendingOrders] = useState<number | null>(null);
  const pendingOrders = livePendingOrders ?? initialPendingOrders;
  const delivery = deliversOnly(permissions);
  // Tables with an open bill (food stores); null when it cannot be read.
  const [liveOpenTables, setLiveOpenTables] = useState<number | null>(null);
  const pendingTableOrders = liveOpenTables ?? initialOpenTables;

  useEffect(() => {
    const open = () => setMenuOpen(true);
    window.addEventListener(dashboardMenuOpenEvent, open);
    return () => window.removeEventListener(dashboardMenuOpenEvent, open);
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(dashboardMenuStateEvent, { detail: menuOpen }));
    if (!menuOpen) return;
    // While open: Escape closes, the page behind does not scroll, focus starts on the close button.
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    menuClose.current?.focus();
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      root.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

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
  // The account comes last ("Tài khoản", every member); the store settings are in the ☰ menu.
  // Food stores: "Gọi món" takes the menu slot for everyone who takes orders; the menu stays in the ☰ menu.
  const mobileMainHrefs = ["/dashboard", "/dashboard/online-orders", mode === "food" && canOpenDashboardPath(permissions, "/dashboard/take-order") ? "/dashboard/take-order" : "/dashboard/menu", mode === "food" ? "/dashboard/table-orders" : "/dashboard/promotions"];
  // Kitchen staff open only the kitchen screen: keep it one tap away on a phone.
  if (mode === "food" && !canOpenDashboardPath(permissions, "/dashboard/table-orders") && canOpenDashboardPath(permissions, "/dashboard/kitchen")) mobileMainHrefs.push("/dashboard/kitchen");
  const mobileMainItems = storeName ? mobileMainHrefs.map((href) => items.find((item) => item.href === href)!).filter((item) => inMvpScope(item) && canOpenDashboardPath(permissions, item.href!)).map((item) => mode === "food" && item.href === "/dashboard/menu" ? { ...item, label: "Món ăn", icon: "menu" as const } : mode === "food" && item.href === "/dashboard/table-orders" ? { ...item, label: "Tại bàn" } : item.href === "/dashboard/online-orders" ? { ...item, label: "Online" } : item).concat(mobileAccountItem) : items.slice(0, 1);
  const menuGroups = visibleGroups.filter((group) => group.items.length);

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
    // The account item stays lit on every account page (profile and password change).
    const active = !item.href.includes("#") && (item === mobileAccountItem ? isActive("/dashboard/account") : isActive(item.href));
    const isOrders = item.href === "/dashboard/online-orders";
    const isTableOrders = item.href === "/dashboard/table-orders";
    return (
      <Link className={`admin-sidebar-link${active ? " active" : ""}${isOrders || isTableOrders ? " merchant-sidebar-orders-link" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>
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
    <aside id="dashboard-sidebar" className={`admin-sidebar${menuOpen ? " is-menu-open" : ""}`}>
      {/* Wordmark is the active store's name; before a store is chosen, fall back to the platform name. */}
      <Link className="brand admin-sidebar-brand" href={storeName ? "/dashboard" : "/"} aria-label={storeName ? `${storeName} - tổng quan cửa hàng` : `${platformName} - trang giới thiệu`} title={storeName ?? platformName}>
        <span className="admin-sidebar-wordmark">{storeName ?? platformName}</span>
      </Link>
      <nav className="admin-sidebar-nav dashboard-sidebar-nav" aria-label="Menu cửa hàng">
        <div className="sidebar-desktop-links">{menuGroups.map((group) => <section className="merchant-sidebar-group" key={group.label} aria-label={group.label}><h2>{group.label}</h2>{group.items.map(renderLink)}</section>)}</div>
        <div className="sidebar-mobile-main">{mobileMainItems.map(renderLink)}</div>
      </nav>
      {/* Phones: the full menu as a vertical drawer from the left. Fixed to the viewport (the dock has no transform). */}
      {menuOpen && <>
        <button className="merchant-mobile-drawer-backdrop" type="button" aria-label="Đóng menu" tabIndex={-1} onClick={() => setMenuOpen(false)} />
        <div className="merchant-mobile-drawer" id="dashboard-mobile-menu" role="dialog" aria-modal="true" aria-label="Menu cửa hàng">
          <div className="merchant-mobile-drawer-head">
            <b>{storeName ?? platformName}</b>
            <button ref={menuClose} type="button" aria-label="Đóng menu" onClick={() => setMenuOpen(false)}>×</button>
          </div>
          <nav aria-label="Tất cả chức năng">
            {menuGroups.map((group) => <section className="merchant-sidebar-group" key={group.label} aria-label={group.label}><h2>{group.label}</h2>{group.items.map(renderLink)}</section>)}
          </nav>
        </div>
      </>}
      <div className="admin-sidebar-bottom">
        {storeName && <span className="merchant-store-pill"><span /> {storeName}</span>}
        <Link href="/">← Về trang chủ</Link>
      </div>
    </aside>
  );
}
