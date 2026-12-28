"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOutEverywhere } from "@/app/(merchant)/dashboard/actions";
import { adminHeaderRoutes } from "./admin-navigation";
import { useAdminChatNotifications } from "./admin-chat-notifications";
import AccountAvatar from "@/components/ui/account-avatar";
import AvatarEditor from "@/components/ui/avatar-editor";
import { canOpen, fullAccess } from "@/lib/platform-permissions";
import "./admin-header.css";

type Props = { storeError: boolean; name: string; userId: string; permissions: string[]; roleName: string; avatarUrl: string | null; hasUploadedAvatar: boolean; stores: { id: string; name: string }[] };
const extraLabels: Record<string, string> = {
  content: "Nội dung", "flash-sale": "Flash Sale", "search-keywords": "Từ khóa tìm kiếm", "operating-rules": "Quy chế hoạt động", "dispute-resolution": "Giải quyết tranh chấp", "soan-thao": "Soạn thảo", "phien-ban": "Phiên bản", nhap: "Bản nháp", new: "Tạo mới", edit: "Chỉnh sửa", delete: "Xóa cửa hàng", email: "Cấu hình email", shipping: "Vận chuyển" };
const icons = {
  sidebar: "M3 4h18v16H3z M9 4v16", search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l6 6",
  bell: "M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20q2 3 4 0",
  external: "M14 3h7v7 M21 3l-11 11 M10 5H4v15h15v-6",
  chevron: "M6 9l6 6 6-6",
  user: "M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2",
  settings: "M4 7h7m4 0h5 M4 17h3m4 0h9 M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  store: "M3 10v11h18V10 M2 10l2-6h16l2 6 M9 21v-5h6v5",
  logout: "M9 21H4V3h5 M16 17l5-5-5-5 M21 12H9",
  camera: "M3 8h4l2-3h6l2 3h4v12H3z M15.5 13.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}
function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}
export default function AdminHeader(props: Props) {
  const path = usePathname();
  return <HeaderControls key={path} path={path} {...props} />;
}
function HeaderControls({ path, name, userId, permissions, roleName, avatarUrl, hasUploadedAvatar, stores, storeError }: Props & { path: string }) {
  const isStaff = !permissions.includes(fullAccess);
  const [panel, setPanel] = useState<"search" | "bell" | "profile" | null>(null);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { unreadByStore, markStoreRead } = useAdminChatNotifications();
  const unread = Object.entries(unreadByStore).filter(([, count]) => count > 0);
  const count = unread.reduce((sum, [, n]) => sum + n, 0);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setPanel("search"); input.current?.focus();
      }
      if (event.key === "Escape" && panel) {
        setPanel(null);
        root.current?.querySelector<HTMLButtonElement>(`[data-trigger="${panel}"]`)?.focus();
      }
    }
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setPanel(null);
    }
    document.addEventListener("keydown", keyboard);
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", keyboard); document.removeEventListener("pointerdown", outside); };
  }, [panel]);
  useEffect(() => { if (panel === "search") input.current?.focus(); }, [panel]);

  const routes = adminHeaderRoutes.filter(route => canOpen(permissions, route.href));
  const term = normalize(query.trim());
  const matches = routes.filter(route => normalize(route.label).includes(term)).slice(0, 7);
  const storeMatches = term && canOpen(permissions, "/admin/stores") ? stores.filter(store => normalize(store.name).includes(term)).slice(0, 4) : [];
  const role = roleName;
  const segments = path.split("/").filter(Boolean);
  return <header className="gd-header" ref={root} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPanel(null); }}>
    <button type="button" className="gd-icon" aria-label={sidebarHidden ? "Mở menu điều hướng" : "Thu gọn menu điều hướng"} aria-controls="platform-sidebar" aria-expanded={!sidebarHidden} data-sidebar-hidden={sidebarHidden} onClick={() => { setSidebarHidden(!sidebarHidden); setPanel(null); }}><Icon name="sidebar" /></button>
    <nav className="gd-crumb" aria-label="Đường dẫn trang">{segments.map((segment, i) => {
      const href = "/" + segments.slice(0, i + 1).join("/");
      const route = routes.find(item => item.href === href);
      const label = route?.label ?? extraLabels[segment] ?? (i === 0 ? "Quản trị" : "Chi tiết");
      const last = i === segments.length - 1;
      return <span key={href}>{i > 0 && <i aria-hidden="true">/</i>}{!last && (route || (i === 2 && segments[1] === "stores")) ? <Link href={href}>{label}</Link> : <b aria-current={last ? "page" : undefined}>{label}</b>}</span>;
    })}</nav>
    <div className="gd-anchor gd-find"><button type="button" data-trigger="search" aria-expanded={panel === "search"} aria-label="Tìm kiếm nhanh" onClick={() => setPanel(panel === "search" ? null : "search")}><Icon name="search"/><span>{isStaff ? "Tìm trang…" : "Tìm trang, cửa hàng…"}</span><kbd>Ctrl / ⌘ K</kbd></button>
    {panel === "search" && <section className="gd-pop"><input ref={input} aria-label="Từ khóa tìm kiếm" placeholder={isStaff ? "Tìm trang…" : "Tìm trang, cửa hàng, đơn hàng…"} value={query} onChange={e => setQuery(e.target.value)} />
      {matches.map(item => <Link key={`${item.href}:${item.label}`} href={item.href} onClick={() => setPanel(null)}>{item.label}</Link>)}
      {storeMatches.map(store => <Link key={store.id} href={`/admin/stores/${store.id}`}>{store.name}<small>Cửa hàng</small></Link>)}
      {storeError && term && <p role="status">Không tải được gợi ý cửa hàng. Bạn có thể tải lại trang để thử lại.</p>}
      {!matches.length && !storeMatches.length && <p role="status">Không tìm thấy kết quả gợi ý.</p>}
      {canOpen(permissions, "/admin/orders") && term && <Link href={`/admin/orders?q=${encodeURIComponent(query.trim())}`} onClick={() => setPanel(null)}>Tìm trong đơn hàng</Link>}
    </section>}</div>
    <div className="gd-anchor"><button className="gd-icon" type="button" data-trigger="bell" aria-label={`Thông báo, ${count} chưa đọc`} aria-expanded={panel === "bell"} onClick={() => setPanel(panel === "bell" ? null : "bell")}><Icon name="bell"/>{count > 0 && <sup>{count}</sup>}</button>
    {panel === "bell" && <section className="gd-pop"><strong>Thông báo</strong>{!unread.length && <p>{isStaff && !canOpen(permissions, "/admin/messages") ? "Chưa có thông báo cho vai trò của bạn." : "Chưa có tin nhắn mới trong phiên này."}</p>}
      {unread.map(([id, n]) => <div key={id}><Link href={`/admin/messages?store=${id}`} onClick={() => markStoreRead(id)}>{stores.find(s => s.id === id)?.name ?? "Cửa hàng"} · {n} tin mới</Link><button onClick={() => markStoreRead(id)}>Đánh dấu đã đọc</button></div>)}
      {canOpen(permissions, "/admin/messages") && <Link href="/admin/messages">Xem tất cả tin nhắn</Link>}{canOpen(permissions, "/admin/notifications") && <Link href="/admin/notifications">Thông báo đã gửi</Link>}</section>}</div>
    <div className="gd-anchor"><button className="gd-account" type="button" data-trigger="profile" aria-label="Menu tài khoản" aria-expanded={panel === "profile"} onClick={() => setPanel(panel === "profile" ? null : "profile")}><AccountAvatar initial={name.trim().charAt(0).toLocaleUpperCase("vi")} url={avatarUrl} /><span className="gd-identity"><b>{name}</b><small>{role}</small></span><span className="gd-account-chevron"><Icon name="chevron"/></span></button>
    {panel === "profile" && <section className="gd-pop gd-account-menu" aria-label="Tài khoản">
      <div className="gd-account-head"><AccountAvatar initial={name.trim().charAt(0).toLocaleUpperCase("vi")} url={avatarUrl} /><div><b>{name}</b><small>{role}</small></div></div>
      <AvatarEditor initial={name.trim().charAt(0).toLocaleUpperCase("vi")} url={avatarUrl} hasUploaded={hasUploadedAvatar}
        menu={{ className: "gd-menu-group gd-avatar-group", changeIcon: <Icon name="camera" />, removeIcon: <Icon name="trash" /> }} />
      {!isStaff && <div className="gd-menu-group">
        <Link href={`/admin/admins/${userId}`} onClick={() => setPanel(null)}><Icon name="user"/>Hồ sơ cá nhân</Link>
        <Link href={`/admin/admins/${userId}#account-settings`} onClick={() => setPanel(null)}><Icon name="settings"/>Cài đặt tài khoản</Link>
      </div>}
      <div className="gd-menu-group">
        {!isStaff && <Link href="/dashboard" onClick={() => setPanel(null)}><Icon name="store"/>Khu vực cửa hàng</Link>}
        <Link href="/" onClick={() => setPanel(null)}><Icon name="external"/>Trang giới thiệu</Link>
      </div>
      <form action={signOutEverywhere} className="gd-menu-group"><button type="submit" className="gd-signout"><Icon name="logout"/>Đăng xuất</button></form>
    </section>}</div>
  </header>;
}

