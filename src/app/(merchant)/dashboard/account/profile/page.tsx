import Link from "next/link";
import AccountAvatar from "@/components/ui/account-avatar";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { accountDisplayName } from "@/lib/auth/social-name";
import { countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import { canOpenDashboardPath, deliversOnly, staffRoleLabels } from "@/lib/store-permissions";
import { getMerchantContext } from "../../data";
import { signOut } from "../../actions";
import "./account-hub.css";

type IconName = Parameters<typeof SidebarIcon>[0]["name"];
type Stat = { href: string; icon: IconName; label: string; value: string };
type Row = { href: string; icon: IconName; label: string; note?: string };

function Chevron() {
  return <svg className="account-hub-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
}

/**
 * Account page (the "Tài khoản" tab of the phone dock, "Thông tin tài khoản" in the account menu):
 * who is signed in, live figures of the store they may see, shortcuts and sign out. Every figure is
 * read for the store of the session and shown only to members allowed to open the page behind it.
 */
export default async function AccountPage() {
  const { supabase, userId, email, membership, store, staffRole, permissions, avatarUrl, socialName } = await getMerchantContext();
  const owner = membership?.role === "owner";
  const can = (path: string) => canOpenDashboardPath(permissions, path);
  const [profile, modeResult] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    store ? supabase.rpc("get_store_merchandise_mode", { target_store: store.id }) : null,
  ]);
  const food = modeResult?.data === "food";
  const showOnline = !!store && can("/dashboard/online-orders");
  const showTables = !!store && food && can("/dashboard/table-orders");
  const showShift = !!store && food && can("/dashboard/cash-shift");
  const [onlineCount, tableCount, unread, openShift] = await Promise.all([
    showOnline ? countOpenOnlineOrders(supabase, store!.id, deliversOnly(permissions)) : null,
    showTables ? countOpenTables(supabase, store!.id) : null,
    store ? supabase.rpc("count_unread_platform_notifications", { requested_store: store.id }) : null,
    showShift ? supabase.from("store_cash_shifts").select("id").eq("store_id", store!.id).eq("user_id", userId).is("closed_at", null).limit(1) : null,
  ]);

  const name = accountDisplayName(profile.data?.display_name, email, socialName);
  const initial = (name || email || "G").charAt(0).toLocaleUpperCase("vi-VN");
  const role = owner ? "Chủ cửa hàng" : membership?.role === "staff" ? (staffRole ? staffRoleLabels[staffRole] : "Nhân viên") : "Tài khoản";
  const count = (value: number | null | undefined) => value === null || value === undefined ? "–" : value.toLocaleString("vi-VN");

  const stats: Stat[] = [];
  if (showOnline) stats.push({ href: "/dashboard/online-orders", icon: "bag", label: deliversOnly(permissions) ? "Đơn cần giao" : "Đơn online", value: count(onlineCount) });
  if (showTables) stats.push({ href: "/dashboard/table-orders", icon: "orders", label: "Bàn đang mở", value: count(tableCount) });
  if (store) stats.push({ href: "/dashboard/notifications", icon: "bell", label: "Thông báo", value: count(unread?.error ? null : Number(unread?.data ?? 0)) });
  if (showShift) stats.push({ href: "/dashboard/cash-shift", icon: "calendar", label: "Ca của tôi", value: openShift?.error ? "–" : openShift?.data?.length ? "Đang mở" : "Chưa mở" });

  const work: Row[] = [];
  if (showShift) work.push({ href: "/dashboard/cash-shift", icon: "payment", label: "Ca làm của tôi" });
  if (store) work.push({ href: "/dashboard/notifications", icon: "bell", label: "Thông báo" });
  if (store) work.push({ href: "/dashboard/tickets", icon: "headset", label: "Yêu cầu hỗ trợ" });
  if (store && owner) work.push({ href: "/merchant-plan", icon: "layers", label: "Gói dịch vụ" });
  const account: Row[] = [
    { href: "/dashboard/account/info", icon: "accounts", label: "Thông tin cá nhân" },
    { href: "/dashboard/account", icon: "key", label: "Đổi mật khẩu" },
    ...(store ? [{ href: "/select-store", icon: "swap" as const, label: "Chuyển cửa hàng", note: store.name }] : []),
    { href: "/staff-invitations", icon: "mail", label: "Lời mời cửa hàng" },
  ];

  // Group headings show on computers only (account-hub.css); phones keep the plain app-style lists.
  const list = (rows: Row[], label: string) => rows.length > 0 && (
    <section className="account-hub-group" aria-label={label}>
      <h2>{label}</h2>
      <nav className="account-hub-list" aria-label={label}>
      {rows.map((row) => (
        <Link key={row.href} href={row.href}>
          <SidebarIcon name={row.icon} />
          <span>{row.label}</span>
          {row.note && <small>{row.note}</small>}
          <Chevron />
        </Link>
      ))}
      </nav>
    </section>
  );

  return (
    <main className="admin-content account-hub">
      <header className="account-hub-head">
        <AccountAvatar className="account-hub-avatar" initial={initial} url={avatarUrl} />
        <div>
          <h1>{name || email || "Tài khoản của bạn"}</h1>
          {email && <p>{email}</p>}
          <span className="account-hub-role"><SidebarIcon name="shield" />{role}</span>
        </div>
      </header>

      {stats.length > 0 && (
        <section className="account-hub-stats" aria-label="Số liệu cửa hàng" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
          {stats.map((stat) => (
            <Link key={stat.label} href={stat.href}>
              <SidebarIcon name={stat.icon} />
              <span>{stat.label}</span>
              <b>{stat.value}</b>
            </Link>
          ))}
        </section>
      )}

      {list(work, "Công việc")}
      {list(account, "Tài khoản")}

      <form className="account-hub-signout-form" action={signOut}>
        <button className="account-hub-signout" type="submit"><SidebarIcon name="logout" />Đăng xuất</button>
      </form>
    </main>
  );
}
