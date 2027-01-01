"use client";

import Link from "next/link";
import { monitoringMenu } from '@/lib/monitoring/menu';
import SidebarIcon from "@/components/ui/sidebar-icon";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAdminChatNotifications } from "./admin-chat-notifications";
import { themeAdminMenu, themeAdminPath } from "@/lib/theme-admin-menu";
import { featureEnabled, type MvpFeature } from "@/lib/mvp-features";
import { canOpen, fullAccess } from "@/lib/platform-permissions";

type MenuItem = { label: string; icon: Parameters<typeof SidebarIcon>[0]["name"]; href?: string; feature?: MvpFeature; children?: { label: string; href?: string; icon?: Parameters<typeof SidebarIcon>[0]["name"] }[] };
/**
 * Order: what is opened every day first, setup last. Labels match the page titles.
 * The first group has no visible heading (its only name would repeat its first link).
 */
const allGroups: { label: string; hideLabel?: boolean; items: MenuItem[] }[] = [
  { label: "Tổng quan", hideLabel: true, items: [
    { href: "/admin", label: "Tổng quan", icon: "overview" },
    { href: "/admin/reports", label: "Báo cáo kinh doanh", icon: "chart" },
  ] },
  { label: "Cửa hàng & đơn hàng", items: [
    { href: "/admin/stores", label: "Cửa hàng", icon: "store" },
    { href: "/admin/orders", label: "Đơn hàng", icon: "bag" },
    { href: "/admin/accounts", label: "Tài khoản", icon: "accounts" },
    { href: "/admin/reviews", label: "Đánh giá của khách", icon: "reviews", feature: "reviews" },
    { href: "/admin/business-categories", label: "Danh mục ngành hàng", icon: "folders" },
    { label: "Quản lý vận chuyển", icon: "delivery", feature: "ghn", children: [
      { href: "/admin/shipping", label: "Tổng quan vận chuyển" },
      { href: "/admin/shipping/providers", label: "Nhà cung cấp" },
      { href: "/admin/shipping/accounts", label: "Tài khoản vận chuyển" },
    ] },
    { href: "/admin/domains", label: "Tên miền & Website", icon: "domains", feature: "customDomains" },
  ] },
  // What GrowDesk sells to stores. The homepage price table reads this plan catalog too.
  { label: "Gói & thanh toán", items: [
    { href: "/admin/plan-payments", label: "Thanh toán gói", icon: "payment" },
    { href: "/admin/subscriptions", label: "Đăng ký dịch vụ", icon: "calendar" },
    { href: "/admin/plans", label: "Gói dịch vụ", icon: "layers" },
    { href: "/admin/invoices", label: "Hóa đơn", icon: "orders", feature: "serviceInvoices" },
  ] },
  // GrowDesk's own money, not the stores' sales.
  { label: "Tài chính", items: [
    { href: "/admin/finance", label: "Tổng quan tài chính", icon: "chart" },
    { href: "/admin/finance/expenses", label: "Chi phí vận hành", icon: "orders" },
    { href: "/admin/finance/reports", label: "Báo cáo thu chi", icon: "pages" },
  ] },
  { label: "Chăm sóc khách hàng", items: [
    { href: "/admin/messages", label: "Tin nhắn", icon: "support" },
    { href: "/admin/tickets", label: "Hỗ trợ khách hàng", icon: "headset" },
    { href: "/admin/notifications", label: "Thông báo", icon: "bell" },
    { href: "/admin/feedback", label: "Đánh giá phần mềm", icon: "megaphone" },
  ] },
  { label: "Nội dung", items: [
    { label: "App khách hàng", icon: "mobile", children: [
      { label: "Trang chủ app khách hàng", href: "/admin/content/mobile-home" },
      { label: "Flash Sale", href: "/admin/content/flash-sale" },
      { label: "Từ khóa tìm kiếm", href: "/admin/content/search-keywords" },
      { label: "Chủ đề theo mùa", href: "/admin/content/seasonal-themes" },
    ] },
    { label: "Website GrowDesk", icon: "desktop", children: [
      { label: "Dải thông báo trang chủ", href: "/admin/content/banner" },
      { label: "Câu hỏi thường gặp", href: "/admin/content/faq" },
      { label: "Quản lý trang giới thiệu" },
      { label: "Quản lý bài viết" },
    ] },
    { label: "Quản lý giao diện", icon: "appearance", feature: "themeStudio", children: themeAdminMenu.map(item => ({ ...item, href: themeAdminPath(item.slug) })) },
    { label: "Pháp lý & chính sách", icon: "shield", children: [
      { label: "Tổng quan pháp lý", href: "/admin/legal" },
      { label: "Điều khoản dịch vụ", href: "/admin/legal/terms-of-service" },
      { label: "Chính sách bảo mật", href: "/admin/legal/privacy-policy" },
      { label: "Chính sách thanh toán", href: "/admin/legal/payment-policy" },
      { label: "Chính sách cookie", href: "/admin/legal/cookie-policy" },
      { label: "Quy chế hoạt động", href: "/admin/legal/operating-rules" },
      { label: "Giải quyết tranh chấp", href: "/admin/legal/dispute-resolution" },
      { label: "Giấy phép giao diện", href: "/admin/legal/theme-license" },
      { label: "Lịch sử chấp thuận", href: "/admin/legal/chap-thuan" },
    ] },
  ] },
  { label: "Hệ thống", items: [
    { label: "Nhân viên & quyền", icon: "admins", children: [
      { label: "Quản trị viên", href: "/admin/admins" },
      { label: "Vai trò và phân quyền", href: "/admin/roles" },
    ] },
    { label: "Bảo mật", icon: "lock", children: [
      { label: "Tổng quan bảo mật", href: "/admin/security" },
      { label: "Trung tâm cảnh báo", href: "/admin/security/alerts" },
      { label: "Phát hiện tấn công", href: "/admin/security/detection" },
      { label: "Phiên đăng nhập", href: "/admin/security/sessions" },
      { label: "Nhật ký đăng nhập", href: "/admin/security/login-log" },
      { label: "Nhật ký thay đổi dữ liệu", href: "/admin/security/data-log" },
      { label: "Nhật ký thao tác nhân viên", href: "/admin/security/staff-activity" },
    ] },
    { label: "Giám sát hệ thống", icon: "pulse", children: monitoringMenu },
    { href: "/admin/backups", label: "Sao lưu & khôi phục", icon: "database" },
    { href: "/admin/settings", label: "Cấu hình hệ thống", icon: "settings" },
  ] },
];
/** MVP scope: drop features that are switched off, "Sắp có" entries, and menus left empty. */
const groups = allGroups.map((group) => ({ ...group, items: group.items.flatMap((item): MenuItem[] => {
  if (item.feature && !featureEnabled(item.feature)) return [];
  if (!item.children) return item.href || featureEnabled("comingSoon") ? [item] : [];
  const children = item.children.filter((child) => child.href || featureEnabled("comingSoon"));
  return children.length ? [{ ...item, children }] : [];
}) }));
export const adminHeaderRoutes = groups.flatMap(group => group.items.flatMap(item => item.children ?? [item])).flatMap(item => item.href ? [{ href: item.href, label: item.label }] : []);
const items = groups.flatMap((group) => group.items);
/** Pages that have their own top-level entry: a submenu shortcut to one of them is never shown as current. */
const topLevelHrefs = new Set(items.flatMap((item) => item.href ? [item.href] : []));

const alertsHref = "/admin/security/alerts";

export default function AdminNavigation({ permissions, platformName, securityAlerts = 0 }: { permissions: string[]; platformName: string; securityAlerts?: number }) {
  const pathname = usePathname();
  const { unreadByStore } = useAdminChatNotifications();
  const unreadMessages = Object.values(unreadByStore).reduce((total, count) => total + count, 0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Staff see only the pages their role opens; menus left empty disappear.
  const isAdmin = permissions.includes(fullAccess);
  const visibleGroups = isAdmin ? groups : groups.map((group) => ({ ...group, items: group.items.flatMap((item): MenuItem[] => {
    if (!item.children) return item.href && canOpen(permissions, item.href) ? [item] : [];
    const children = item.children.filter((child) => child.href && canOpen(permissions, child.href));
    return children.length ? [{ ...item, children }] : [];
  }) })).filter((group) => group.items.length);
  const visibleItems = visibleGroups.flatMap((group) => group.items);
  const mobileMainItems = isAdmin ? ["/admin", "/admin/stores", "/admin/orders", "/admin/messages"].map((href) => items.find((item) => item.href === href)!) : visibleItems.filter((item) => item.href).slice(0, 4);
  const mobileSettingsItems = visibleItems.filter((item) => !mobileMainItems.includes(item));
  const settingsIsActive = mobileSettingsItems.some((item) =>
    (item.href && (pathname === item.href || pathname.startsWith(`${item.href}/`))) ||
    item.children?.some((child) => child.href && (pathname === child.href || pathname.startsWith(`${child.href}/`))),
  );

  function isActive(href: string) {
    return href === "/admin" || href === "/admin/finance" || href === "/admin/themes" || href === "/admin/monitoring" || href === "/admin/shipping" || href === "/admin/legal" || href === "/admin/security" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  }

  function renderLink(item: MenuItem) {
    if (item.children) {
      const childActive = (href: string) => !topLevelHrefs.has(href) && isActive(href);
      const active = item.children.some((child) => child.href && childActive(child.href));
      return <details className="admin-sidebar-submenu" key={`${item.label}:${active}`} open={active || undefined}>
      <summary className={`admin-sidebar-link${active ? " active" : ""}`}><SidebarIcon name={item.icon} /><span>{item.label}</span>{securityAlerts > 0 && item.children.some((child) => child.href === alertsHref) && <span className="admin-sidebar-badge" aria-label={`${securityAlerts} cảnh báo an ninh mới`}>{securityAlerts > 9 ? "9+" : securityAlerts}</span>}<span className="admin-sidebar-submenu-arrow" aria-hidden="true"><SidebarIcon name="chevronDown" /></span></summary>
      <div className="admin-sidebar-submenu-items">{item.children.map((child) => child.href
        ? <Link key={child.label} href={child.href} className={`admin-sidebar-submenu-link${childActive(child.href) ? " active" : ""}`} aria-current={childActive(child.href) ? "page" : undefined} onClick={() => setSettingsOpen(false)}>{child.icon ? <span className="admin-theme-sublink"><SidebarIcon name={child.icon} />{child.label}</span> : child.label}{child.href === alertsHref && securityAlerts > 0 && <span className="admin-sidebar-badge" aria-label={`${securityAlerts} cảnh báo mới`}>{securityAlerts > 9 ? "9+" : securityAlerts}</span>}</Link>
        : <span key={child.label} className="admin-sidebar-submenu-link is-unavailable" aria-disabled="true" title="Chức năng chưa được triển khai">{child.label}<small>Sắp có</small></span>)}</div>
    </details>;
    }
    if (!item.href) return <span className="admin-sidebar-link admin-sidebar-unavailable" key={item.label} aria-disabled="true" title="Chức năng chưa được triển khai"><SidebarIcon name={item.icon} />{item.label}<small>Sắp có</small></span>;
    const active = isActive(item.href);
    return (
      <Link className={`admin-sidebar-link${active ? " active" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setSettingsOpen(false)}>
        <SidebarIcon name={item.icon} />
        {item.label}
        {item.href === "/admin/messages" && unreadMessages > 0 && <span className="admin-sidebar-badge" aria-label={`${unreadMessages} tin nhắn chưa đọc`}>{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
      </Link>
    );
  }

  return (
    <aside id="platform-sidebar" className="admin-sidebar">
      <Link className="brand admin-sidebar-brand" href="/" aria-label={`${platformName} - trang giới thiệu`}>
        <span className="admin-sidebar-wordmark">{platformName}</span>
      </Link>
      <nav className="admin-sidebar-nav admin-platform-sidebar-nav" aria-label="Menu quản trị">
        <div className="sidebar-desktop-links">{visibleGroups.map((group) => <section className="admin-sidebar-group" key={group.label} aria-label={group.label}>{!group.hideLabel && <h2>{group.label}</h2>}{group.items.map(renderLink)}</section>)}</div>
        <div className="sidebar-mobile-main">{mobileMainItems.map(renderLink)}</div>
        {mobileSettingsItems.length > 0 && <div className="sidebar-mobile-settings">
          <button className={`admin-sidebar-link sidebar-settings-toggle${settingsIsActive ? " active" : ""}`} type="button" aria-expanded={settingsOpen} aria-controls="admin-mobile-settings" onClick={() => setSettingsOpen((open) => !open)}>
            <SidebarIcon name="settings" />
            Cài đặt
          </button>
          {settingsOpen && <div className="sidebar-mobile-settings-menu" id="admin-mobile-settings" aria-label="Các trang cài đặt">
            {mobileSettingsItems.map(renderLink)}
          </div>}
        </div>}
      </nav>
      <div className="admin-sidebar-bottom">
                {isAdmin && <Link href="/dashboard"><SidebarIcon name="store" />Khu vực cửa hàng</Link>}
        <Link href="/"><SidebarIcon name="arrowLeft" />Về trang chủ</Link>
      </div>
    </aside>
  );
}

