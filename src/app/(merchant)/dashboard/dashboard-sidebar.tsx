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
import { countDueRefunds, countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import "./dashboard-sidebar.css";

type MenuItem = { href?: string; label: string; icon: Parameters<typeof SidebarIcon>[0]["name"]; planFeature?: PlanFeature; hideForFood?: boolean; foodOnly?: boolean; feature?: MvpFeature; ownerOnly?: boolean };
/** A parent entry of the sidebar: a direct link (href) or a group of child pages opened with a click. */
type MenuSection = { label: string; icon: MenuItem["icon"]; href?: string; items: MenuItem[] };
/** Items outside the MVP scope are hidden; items without a page are "Sắp có" entries. */
const inMvpScope = (item: MenuItem) => item.href ? !item.feature || featureEnabled(item.feature) : featureEnabled("comingSoon");
// Ingredient stock (202612230003): owner, manager and kitchen (inventory.manage); money for the owner only.
const stock = (href: string, label: string): MenuItem => ({ href, label, icon: "warehouse", foodOnly: true, planFeature: "inventory" });
// Profit management (202612230001): owner only.
const finance = (href: string, label: string): MenuItem => ({ href, label, icon: "pulse", ownerOnly: true, planFeature: "finance" });
const groups: MenuSection[] = [
  { label: "Tổng quan", icon: "overview", href: "/dashboard", items: [{ href: "/dashboard", label: "Dashboard", icon: "overview" }] },
  { label: "Bán hàng", icon: "bag", items: [
    { href: "/dashboard/online-orders", label: "Đơn hàng Online", icon: "bag" },
    { href: "/dashboard/take-order", label: "Gọi món", icon: "plus", foodOnly: true },
    { href: "/dashboard/table-orders", label: "Đơn tại bàn", icon: "orders", foodOnly: true },
    { href: "/dashboard/kitchen", label: "Màn hình bếp", icon: "kitchen", foodOnly: true },
    { href: "/dashboard/orders", label: "Lịch sử đơn hàng", icon: "history" },
    { href: "/dashboard/refunds", label: "Hoàn tiền", icon: "returns" },
  ] },
  { label: "Thực đơn", icon: "menu", items: [
    { href: "/dashboard/menu", label: "Quản lý sản phẩm", icon: "box" },
    { href: "/dashboard/menu/order", label: "Sắp xếp món", icon: "menu", foodOnly: true },
    { href: "/dashboard/menu/import", label: "Nhập thực đơn từ file, ảnh", icon: "menu", foodOnly: true },
    { href: "/dashboard/brands", label: "Thương hiệu", hideForFood: true, icon: "promotions", feature: "retail" },
    { href: "/dashboard/inventory", label: "Kho hàng", hideForFood: true, icon: "warehouse", feature: "retail" },
  ] },
  { label: "Kho nguyên liệu", icon: "warehouse", items: [
    stock("/dashboard/stock", "Tổng quan kho"),
    stock("/dashboard/stock/ingredients", "Nguyên liệu"),
    stock("/dashboard/stock/receipts", "Nhập kho"),
    stock("/dashboard/stock/issues", "Xuất kho"),
    stock("/dashboard/stock/transfers", "Điều chuyển kho"),
    stock("/dashboard/stock/counts", "Kiểm kê"),
    stock("/dashboard/stock/recipes", "Công thức món"),
    stock("/dashboard/stock/sales", "Bán hàng trừ kho"),
    stock("/dashboard/stock/suppliers", "Nhà cung cấp"),
    stock("/dashboard/stock/history", "Lịch sử kho"),
    stock("/dashboard/stock/warehouses", "Danh sách kho"),
  ] },
  { label: "Ca & báo cáo", icon: "calendar", items: [
    { href: "/dashboard/cash-shift", label: "Đối soát ca", icon: "payment", foodOnly: true, planFeature: "cash_shifts" },
    // Who is in a shift, closing a forgotten shift, cash still to hand over (202612060009): owner only.
    { href: "/dashboard/shift-management", label: "Quản lý ca", icon: "calendar", ownerOnly: true, foodOnly: true, planFeature: "cash_shifts" },
    // Money of the store: owner only (themePermissions is null for the owner).
    { href: "/dashboard/end-of-day", label: "Báo cáo cuối ngày", icon: "chart", ownerOnly: true },
  ] },
  { label: "Tài chính", icon: "pulse", items: [
    finance("/dashboard/finance", "Tổng quan tài chính"),
    finance("/dashboard/finance/expenses", "Chi phí"),
    finance("/dashboard/finance/costs", "Giá vốn món"),
    finance("/dashboard/finance/dishes", "Lợi nhuận món"),
    finance("/dashboard/finance/reports", "Báo cáo tài chính"),
  ] },
  { label: "Khách hàng & marketing", icon: "accounts", items: [
    { href: "/dashboard/customers", label: "Khách hàng", icon: "accounts", planFeature: "customers" },
    { href: "/dashboard/reviews", label: "Đánh giá", icon: "reviews", feature: "reviews" },
    { label: "Chat khách hàng", icon: "support" },
    { href: "/dashboard/promotions", label: "Mã giảm giá", icon: "promotions", planFeature: "promotions", feature: "promotions" },
    { label: "Khuyến mãi", icon: "promotions" },
    { href: "/dashboard/appearance#banner-settings", label: "Banner", icon: "image", planFeature: "appearance" },
    { label: "Bài viết & nội dung", hideForFood: true, icon: "pages" },
    { label: "SEO & Marketing", hideForFood: true, icon: "search" },
  ] },
  { label: "Nhân viên", icon: "admins", items: [
    { href: "/dashboard/staff", label: "Nhân viên & phân quyền", icon: "admins", ownerOnly: true },
    // Who handled which order and how much each one collected: owner only, like the staff page.
    { href: "/dashboard/staff-activity", label: "Hoạt động nhân viên", icon: "history", ownerOnly: true },
    // Who changed prices, promotion codes, the bank account, store settings or staff (202612140014): owner only.
    { href: "/dashboard/change-log", label: "Lịch sử thay đổi", icon: "pages", ownerOnly: true },
  ] },
  { label: "Quản lý giao diện", icon: "brush", items: storeThemeMenu.map((item): MenuItem => ({ href: "/dashboard/themes/" + item.slug, label: item.label, icon: item.icon, feature: "themeStudio" })) },
  { label: "Website", icon: "appearance", items: [
    { href: "/dashboard/appearance", label: "Giao diện", icon: "appearance", planFeature: "appearance" },
    { label: "Trang nội dung", icon: "pages" },
    { label: "Thư viện media", icon: "image" },
    { href: "/dashboard/domains", label: "Tên miền", icon: "domains", planFeature: "custom_domains", feature: "customDomains" },
  ] },
  { label: "Cài đặt", icon: "settings", items: [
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
const otherPageTitles: Record<string, string> = {
  "/dashboard/account": "Tài khoản",
};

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

export default function DashboardSidebar({ themePermissions,storeName, storeId, initialPendingOrders, initialOpenTables, initialDueRefunds, planFeatures, platformName, brandsEnabled, mode, permissions }: {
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
  /** Paid transfers cancelled and not refunded yet; null for members who cannot open /dashboard/refunds. */
  initialDueRefunds: number | null;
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
  const seesRefunds = canOpenDashboardPath(permissions, "/dashboard/refunds");
  const [liveDueRefunds, setLiveDueRefunds] = useState<number | null>(null);
  const dueRefunds = seesRefunds ? liveDueRefunds ?? initialDueRefunds : null;
  // One parent open at a time; null = all closed. Follows the page: opening a page opens its parent.
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [followedPath, setFollowedPath] = useState<string | null>(null);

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
      if (seesRefunds) {
        const refunds = await countDueRefunds(supabase, storeId);
        if (!disposed && current === request && refunds !== null) setLiveDueRefunds(refunds);
      }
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
  }, [storeId, mode, delivery, seesRefunds]);
  const visibleGroups = (storeName ? groups : groups.slice(0, 1)).map((group) => ({ ...group, items: group.items.filter(item=>{
    if (!inMvpScope(item) || (mode === "food" && item.hideForFood) || (mode !== "food" && item.foodOnly) || (item.ownerOnly && themePermissions !== null)) return false;
    if (item.href && !canOpenDashboardPath(permissions, item.href)) return false;
    const entry=storeThemeMenu.find(v=>item.href==="/dashboard/themes/"+v.slug);return (!entry||hasThemePermission(themePermissions,entry.permission))&&(brandsEnabled||item.href!=="/dashboard/brands")}).map((item) => mode === "food" && item.href === "/dashboard/menu" ? { ...item, label: "Danh sách món", icon: "menu" as const } : item), ...(mode !== "food" && group.label === "Thực đơn" ? { label: "Sản phẩm", icon: "box" as const } : {}) }));
  // Food stores get the dine-in board in the bottom bar; coupon codes move to the "Cài đặt" menu.
  // The account comes last ("Tài khoản", every member); the store settings are in the ☰ menu.
  // Food stores: "Gọi món" takes the menu slot for everyone who takes orders; the menu stays in the ☰ menu.
  const mobileMainHrefs = ["/dashboard", "/dashboard/online-orders", mode === "food" && canOpenDashboardPath(permissions, "/dashboard/take-order") ? "/dashboard/take-order" : "/dashboard/menu", mode === "food" ? "/dashboard/table-orders" : "/dashboard/promotions"];
  // Kitchen staff open only the kitchen screen: keep it one tap away on a phone.
  if (mode === "food" && !canOpenDashboardPath(permissions, "/dashboard/table-orders") && canOpenDashboardPath(permissions, "/dashboard/kitchen")) mobileMainHrefs.push("/dashboard/kitchen");
  const mobileMainItems = storeName ? mobileMainHrefs.map((href) => items.find((item) => item.href === href)!).filter((item) => inMvpScope(item) && canOpenDashboardPath(permissions, item.href!)).map((item) => mode === "food" && item.href === "/dashboard/menu" ? { ...item, label: "Món ăn", icon: "menu" as const } : mode === "food" && item.href === "/dashboard/table-orders" ? { ...item, label: "Tại bàn" } : item.href === "/dashboard/online-orders" ? { ...item, label: "Online" } : item).concat(mobileAccountItem) : items.slice(0, 1);
  const menuGroups = visibleGroups.filter((group) => group.items.length);

  const matches = (href: string) => href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  // Only the closest link is marked: on /dashboard/stock/receipts "Nhập kho", not also "Kho nguyên liệu".
  const activeHref = menuGroups.flatMap((group) => group.items).reduce<string | null>((best, item) =>
    item.href && matches(item.href) && (!best || item.href.length > best.length) ? item.href : best, null);
  const activeSection = menuGroups.find((group) => !group.href && group.items.some((item) => item.href === activeHref))?.label ?? null;
  if (followedPath !== pathname) {
    setFollowedPath(pathname);
    setOpenSection(activeSection);
  }
  function isActive(href: string) {
    return href === activeHref || (!menuGroups.some((group) => group.items.some((item) => item.href === href)) && matches(href));
  }

  const lockedByPlan = (item: MenuItem) => Boolean(item.planFeature && !planFeatures.includes(item.planFeature));

  /** A parent entry: a direct link, or a button that opens its child pages below it. */
  function renderSection(group: (typeof menuGroups)[number], place: string) {
    if (group.href) return renderLink({ href: group.href, label: group.label, icon: group.icon });
    const pages = group.items.filter((item) => item.href);
    // Every page of the group needs a plan the store lacks: one locked row instead of a list of locks.
    if (pages.length && pages.every(lockedByPlan)) return renderLink({ ...pages[0], label: group.label, icon: group.icon });
    const open = openSection === group.label;
    const holdsActive = group.label === activeSection;
    const childId = `${place}-${group.label.replace(/[^\p{L}\p{N}]+/gu, "-")}`;
    // A closed "Bán hàng" still shows that orders, tables or refunds are waiting.
    const waiting = group.items.some((item) => item.href === "/dashboard/online-orders") ? (pendingOrders ?? 0) + (pendingTableOrders ?? 0) + (dueRefunds ?? 0) : 0;
    return (
      <section className="merchant-nav-section" key={group.label} data-open={open} data-active={holdsActive}>
        <button type="button" className="admin-sidebar-link merchant-nav-parent" aria-expanded={open} aria-controls={childId}
          onClick={() => setOpenSection(open ? null : group.label)}>
          <SidebarIcon name={group.icon} />
          <span className="merchant-nav-parent-label">{group.label}</span>
          {!open && waiting > 0 && <span className="merchant-nav-parent-dot" aria-label={`${waiting} việc đang chờ`} />}
          <span className="merchant-nav-chevron"><SidebarIcon name="chevronDown" /></span>
        </button>
        <div className="merchant-nav-children" id={childId} hidden={!open}>{group.items.map((item) => renderLink(item, true))}</div>
      </section>
    );
  }

  function renderLink(item: MenuItem, child = false) {
    const icon = child ? null : <SidebarIcon name={item.icon} />;
    if (!item.href) return <span className="admin-sidebar-link merchant-sidebar-unavailable" key={item.label} aria-disabled="true" title="Chức năng chưa được triển khai">{icon}{item.label}<small>Sắp có</small></span>;
    if (lockedByPlan(item)) {
      return (
        <span className="admin-sidebar-link merchant-sidebar-locked" key={item.href} aria-disabled="true" title="Gói hiện tại chưa có tính năng này">
          {icon}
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
    const isRefunds = item.href === "/dashboard/refunds";
    return (
      <Link className={`admin-sidebar-link${active ? " active" : ""}${isOrders || isTableOrders || isRefunds ? " merchant-sidebar-orders-link" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>
        {icon}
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
        {isRefunds && (dueRefunds ?? 0) > 0 && (
          <span className="merchant-sidebar-order-badge" data-has-orders="true" aria-label={`${dueRefunds} đơn cần hoàn tiền`}>
            {dueRefunds! > 9 ? "9+" : dueRefunds}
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
        <div className="sidebar-desktop-links">{menuGroups.map((group) => renderSection(group, "sidebar"))}</div>
        <div className="sidebar-mobile-main">{mobileMainItems.map((item) => renderLink(item))}</div>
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
            {menuGroups.map((group) => renderSection(group, "drawer"))}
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
