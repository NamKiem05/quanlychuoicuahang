"use client";

import Link from "next/link";
import { monitoringMenu } from '@/lib/monitoring/menu';
import MenuLinkPending from "@/components/ui/menu-link-pending";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAdminChatNotifications } from "./admin-chat-notifications";
import { themeAdminMenu, themeAdminPath } from "@/lib/theme-admin-menu";
import { featureEnabled, type MvpFeature } from "@/lib/mvp-features";
import { canOpen, fullAccess } from "@/lib/platform-permissions";

const messagesHref = "/admin/messages";
const alertsHref = "/admin/security/alerts";

type IconName = Parameters<typeof SidebarIcon>[0]["name"];
type MenuLink = { label: string; href?: string; feature?: MvpFeature };
type MenuItem = MenuLink & { icon: IconName; children?: readonly MenuLink[] };
/**
 * Two levels only: a parent (icon, name, arrow) and its pages. Blocks are split by a thin line:
 * overview, daily business, content, system. Inside a parent, what is opened most comes first.
 */
const allGroups: { label: string; items: MenuItem[] }[] = [
  { label: "Tổng quan", items: [
    { href: "/admin", label: "Tổng quan", icon: "overview" },
    { href: "/admin/reports", label: "Báo cáo kinh doanh", icon: "chart" },
  ] },
  { label: "Kinh doanh", items: [
    { label: "Cửa hàng & đơn hàng", icon: "store", children: [
      { href: "/admin/stores", label: "Danh sách cửa hàng" },
      { href: "/admin/store-health", label: "Sức khỏe cửa hàng" },
      { href: "/admin/orders", label: "Đơn hàng" },
      { href: "/admin/reviews", label: "Đánh giá của khách", feature: "reviews" },
      { href: "/admin/business-categories", label: "Danh mục ngành hàng" },
      { href: "/admin/domains", label: "Tên miền & Website", feature: "customDomains" },
    ] },
    { label: "Quản lý vận chuyển", icon: "delivery", feature: "ghn", children: [
      { href: "/admin/shipping", label: "Tổng quan vận chuyển" },
      { href: "/admin/shipping/providers", label: "Nhà cung cấp" },
      { href: "/admin/shipping/accounts", label: "Tài khoản vận chuyển" },
    ] },
    // What GrowDesk sells to stores. The homepage price table reads this plan catalog too.
    { label: "Gói & thanh toán", icon: "payment", children: [
      { href: "/admin/plan-payments", label: "Thanh toán gói" },
      { href: "/admin/subscriptions", label: "Đăng ký dịch vụ" },
      { href: "/admin/plans", label: "Gói dịch vụ" },
      { href: "/admin/invoices", label: "Hóa đơn", feature: "serviceInvoices" },
    ] },
    // GrowDesk's own money, not the stores' sales.
    { label: "Tài chính", icon: "orders", children: [
      { href: "/admin/finance", label: "Tổng quan tài chính" },
      { href: "/admin/finance/expenses", label: "Chi phí vận hành" },
      { href: "/admin/finance/reports", label: "Báo cáo thu chi" },
    ] },
    { label: "Chăm sóc khách hàng", icon: "headset", children: [
      { href: messagesHref, label: "Tin nhắn" },
      { href: "/admin/tickets", label: "Hỗ trợ khách hàng" },
      { href: "/admin/notifications", label: "Thông báo" },
      { href: "/admin/feedback", label: "Đánh giá phần mềm" },
    ] },
  ] },
  { label: "Nội dung", items: [
    { label: "App khách hàng", icon: "mobile", children: [
      { href: "/admin/content/mobile-home", label: "Trang chủ app khách hàng" },
      { href: "/admin/content/flash-sale", label: "Flash Sale" },
      { href: "/admin/content/search-keywords", label: "Từ khóa tìm kiếm" },
      { href: "/admin/content/seasonal-themes", label: "Chủ đề theo mùa" },
    ] },
    { label: "Website GrowDesk", icon: "desktop", children: [
      { href: "/admin/content/banner", label: "Dải thông báo trang chủ" },
      { href: "/admin/content/faq", label: "Câu hỏi thường gặp" },
      { label: "Quản lý trang giới thiệu" },
      { label: "Quản lý bài viết" },
    ] },
    { label: "Quản lý giao diện", icon: "appearance", feature: "themeStudio", children: themeAdminMenu.map(({ label, slug }) => ({ label, href: themeAdminPath(slug) })) },
    { label: "Pháp lý & chính sách", icon: "pages", children: [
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
    { label: "Tài khoản & phân quyền", icon: "accounts", children: [
      { href: "/admin/accounts", label: "Tài khoản người dùng" },
      { href: "/admin/admins", label: "Quản trị viên" },
      { href: "/admin/roles", label: "Vai trò và phân quyền" },
    ] },
    { label: "Bảo mật", icon: "lock", children: [
      { href: "/admin/security", label: "Tổng quan bảo mật" },
      { href: alertsHref, label: "Trung tâm cảnh báo" },
      { href: "/admin/security/detection", label: "Phát hiện tấn công" },
      { href: "/admin/security/sessions", label: "Phiên đăng nhập" },
      { href: "/admin/security/login-log", label: "Nhật ký đăng nhập" },
      { href: "/admin/security/data-log", label: "Nhật ký thay đổi dữ liệu" },
      { href: "/admin/security/staff-activity", label: "Nhật ký thao tác nhân viên" },
    ] },
    { label: "Giám sát hệ thống", icon: "pulse", children: monitoringMenu },
    { label: "Cài đặt hệ thống", icon: "settings", children: [
      { href: "/admin/settings", label: "Cấu hình hệ thống" },
      { href: "/admin/backups", label: "Sao lưu & khôi phục" },
    ] },
  ] },
];
/** Keeps the entries that pass the test. A parent left with one page becomes that page; an empty one disappears. */
function pickItems(items: MenuItem[], keep: (link: MenuLink) => boolean): MenuItem[] {
  return items.flatMap((item): MenuItem[] => {
    if (!item.children) return keep(item) ? [item] : [];
    const children = item.children.filter(keep);
    if (children.length === 1) return [{ ...children[0], icon: item.icon }];
    return children.length ? [{ ...item, children }] : [];
  });
}
/** MVP scope: drop features that are switched off and "Sắp có" entries. */
const groups = allGroups.map((group) => ({ ...group, items: pickItems(
  group.items.filter((item) => !item.feature || featureEnabled(item.feature)),
  (link) => (!link.feature || featureEnabled(link.feature)) && (Boolean(link.href) || featureEnabled("comingSoon")),
) }));
const pagesOf = (items: MenuItem[]) => items.flatMap((item): readonly MenuLink[] => item.children ?? [item]);
export const adminHeaderRoutes = pagesOf(groups.flatMap((group) => group.items)).flatMap((page) => page.href ? [{ href: page.href, label: page.label }] : []);

/** The menu page an address belongs to: the longest matching one, so a detail page lights its list. */
function currentPage(pathname: string) {
  return adminHeaderRoutes.map((route) => route.href)
    .filter((href) => pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

/** Bottom bar on a narrow screen. */
const mobileIcons: Record<string, IconName> = { "/admin": "overview", "/admin/stores": "store", "/admin/orders": "bag", [messagesHref]: "support" };

export default function AdminNavigation({ permissions, platformName, securityAlerts = 0 }: { permissions: string[]; platformName: string; securityAlerts?: number }) {
  const pathname = usePathname();
  const { unreadByStore } = useAdminChatNotifications();
  const unreadMessages = Object.values(unreadByStore).reduce((total, count) => total + count, 0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Staff see only the pages their role opens; menus left empty disappear.
  const isAdmin = permissions.includes(fullAccess);
  const visibleGroups = isAdmin ? groups : groups
    .map((group) => ({ ...group, items: pickItems(group.items, (link) => Boolean(link.href) && canOpen(permissions, link.href!)) }))
    .filter((group) => group.items.length);
  const visibleItems = visibleGroups.flatMap((group) => group.items);
  const current = currentPage(pathname);
  const holdsCurrent = (item: MenuItem) => pagesOf([item]).some((page) => page.href === current && current !== undefined);

  // One parent open at a time: the one holding the current page, until another is opened by hand.
  const [openParent, setOpenParent] = useState<string | null>(null);
  const [followedPage, setFollowedPage] = useState<string | undefined>(undefined);
  if (followedPage !== current) {
    setFollowedPage(current);
    setOpenParent(visibleItems.find((item) => item.children && holdsCurrent(item))?.label ?? null);
  }

  // A parent near the bottom opens below the edge of the list: bring its pages into view.
  const desktopLinks = useRef<HTMLDivElement>(null);
  useEffect(() => {
    desktopLinks.current?.querySelector('[aria-expanded="true"]')?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [openParent]);

  const mobileMainItems = isAdmin
    ? pagesOf(visibleItems).filter((page) => page.href && mobileIcons[page.href]).map((page): MenuItem => ({ ...page, icon: mobileIcons[page.href!] }))
    : visibleItems.filter((item) => item.href).slice(0, 4);
  const mobileSettingsItems = visibleItems.filter((item) => !mobileMainItems.some((main) => main.href === item.href && !item.children));
  const settingsIsActive = !mobileMainItems.some((item) => item.href === current) && mobileSettingsItems.some(holdsCurrent);

  const waitingOn = (page: MenuLink) => page.href === messagesHref ? unreadMessages : page.href === alertsHref ? securityAlerts : 0;
  const badge = (count: number, label: string) => count > 0 && <span className="admin-sidebar-badge" aria-label={`${count} ${label}`}>{count > 9 ? "9+" : count}</span>;
  const pageBadge = (page: MenuLink) => badge(waitingOn(page), page.href === messagesHref ? "tin nhắn chưa đọc" : "cảnh báo an ninh mới");

  function renderLink(item: MenuItem, place: string) {
    if (item.children) {
      const open = openParent === item.label;
      const childId = `${place}-${visibleItems.indexOf(item)}`;
      return <div className="admin-sidebar-submenu" key={item.label}>
        <button type="button" className={`admin-sidebar-link${holdsCurrent(item) ? " active" : ""}`} aria-expanded={open} aria-controls={childId} onClick={() => setOpenParent(open ? null : item.label)}>
          <SidebarIcon name={item.icon} /><span>{item.label}</span>
          {!open && badge(item.children.reduce((total, page) => total + waitingOn(page), 0), "việc mới")}
          <span className="admin-sidebar-submenu-arrow" aria-hidden="true"><SidebarIcon name="chevronDown" /></span>
        </button>
        <div className="admin-sidebar-submenu-items" id={childId} hidden={!open}>{item.children.map((page) => page.href
          ? <Link key={page.label} href={page.href} className={`admin-sidebar-submenu-link${page.href === current ? " active" : ""}`} aria-current={page.href === current ? "page" : undefined} onClick={() => setSettingsOpen(false)}>{page.label}{pageBadge(page)}<MenuLinkPending /></Link>
          : <span key={page.label} className="admin-sidebar-submenu-link is-unavailable" aria-disabled="true" title="Chức năng chưa được triển khai">{page.label}<small>Sắp có</small></span>)}</div>
      </div>;
    }
    if (!item.href) return <span className="admin-sidebar-link admin-sidebar-unavailable" key={item.label} aria-disabled="true" title="Chức năng chưa được triển khai"><SidebarIcon name={item.icon} />{item.label}<small>Sắp có</small></span>;
    const active = item.href === current;
    return (
      <Link className={`admin-sidebar-link${active ? " active" : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined} onClick={() => setSettingsOpen(false)}>
        <SidebarIcon name={item.icon} />
        {item.label}
        {pageBadge(item)}
        <MenuLinkPending />
      </Link>
    );
  }

  return (
    <aside id="platform-sidebar" className="admin-sidebar">
      <Link className="brand admin-sidebar-brand" href="/" aria-label={`${platformName} - trang giới thiệu`}>
        <span className="admin-sidebar-wordmark">{platformName}</span>
      </Link>
      <nav className="admin-sidebar-nav admin-platform-sidebar-nav" aria-label="Menu quản trị">
        <div className="sidebar-desktop-links" ref={desktopLinks}>{visibleGroups.map((group) => <section className="admin-sidebar-group" key={group.label} aria-label={group.label}>{group.items.map((item) => renderLink(item, "admin-menu"))}</section>)}</div>
        <div className="sidebar-mobile-main">{mobileMainItems.map((item) => renderLink(item, "admin-bar"))}</div>
        {mobileSettingsItems.length > 0 && <div className="sidebar-mobile-settings">
          <button className={`admin-sidebar-link sidebar-settings-toggle${settingsIsActive ? " active" : ""}`} type="button" aria-expanded={settingsOpen} aria-controls="admin-mobile-settings" onClick={() => setSettingsOpen((open) => !open)}>
            <SidebarIcon name="settings" />
            Cài đặt
          </button>
          {settingsOpen && <div className="sidebar-mobile-settings-menu" id="admin-mobile-settings" aria-label="Các trang cài đặt">
            {mobileSettingsItems.map((item) => renderLink(item, "admin-more"))}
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

