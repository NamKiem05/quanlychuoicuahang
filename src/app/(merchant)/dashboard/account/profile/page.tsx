import Link from "next/link";
import AccountAvatar from "@/components/ui/account-avatar";
import GoogleLogo from "@/components/ui/google-logo";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { accountDisplayName } from "@/lib/auth/social-name";
import { countOpenOnlineOrders, countOpenTables } from "@/lib/order-badges";
import { wantsOrderNotice } from "@/lib/order-notices";
import { canOpenDashboardPath, deliversOnly, staffRoleLabels } from "@/lib/store-permissions";
import { getMerchantContext, getPlanFeatures, getStoreMode } from "../../data";
import { signOut, signOutEverywhere } from "../../actions";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import ProfileInfoCard, { type InfoRow } from "../profile-info-card";
import OrderPushToggle from "../../order-push-toggle";
import "../account.css";

const signOutAllMessage = "Đăng xuất khỏi mọi thiết bị? Mọi máy đang dùng tài khoản này, kể cả máy này và máy ở quầy hoặc bếp, sẽ phải đăng nhập lại.";

type IconName = Parameters<typeof SidebarIcon>[0]["name"];
type Stat = { href: string; label: string; value: string };
type Row = { href: string; icon: IconName; label: string; note?: string; phone?: boolean };

/** Whether the account can sign in with a provider (read-only: linking is not offered yet). */
function Linked({ on }: { on: boolean }) {
  return <span className={`ui-badge${on ? " ui-badge-success" : ""}`}>{on ? "Đã liên kết" : "Chưa liên kết"}</span>;
}

/** Links of one card. `phone` rows are only for phones and tablets (computers have them elsewhere on screen). */
function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="ac-rows">
      {rows.map((row) => (
        <li key={row.href} data-phone={row.phone || undefined}>
          <Link href={row.href}>
            <span className="ui-icon" aria-hidden="true"><SidebarIcon name={row.icon} /></span>
            <span className="ac-row-text"><b>{row.label}</b></span>
            {row.note && <small>{row.note}</small>}
            <span className="ui-icon ac-chevron" aria-hidden="true"><SidebarIcon name="chevronDown" /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const joinedFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Account page (the "Tài khoản" tab of the phone dock, "Thông tin tài khoản" in the account menu):
 * who is signed in, live figures of the store they may see, shortcuts and sign out. Every figure is
 * read for the store of the session and shown only to members allowed to open the page behind it.
 * One layout: on phones and tablets the personal details are a row (their own page) and the work links
 * of the sidebar are listed; computers show the details card instead (account.css, 1024px).
 */
export default async function AccountPage() {
  const { supabase, userId, email, membership, store, staffRole, permissions, avatarUrl, avatarPath, socialName } = await getMerchantContext();
  const owner = membership?.role === "owner";
  const can = (path: string) => canOpenDashboardPath(permissions, path);
  const [profile, modeResult, claims] = await Promise.all([
    supabase.from("profiles").select("display_name, phone, created_at").eq("id", userId).maybeSingle(),
    store ? getStoreMode(store.id) : null,
    supabase.auth.getClaims(),
  ]);
  // Sign-in methods of the account (Supabase app_metadata.providers: "email", "google", "facebook").
  const providersValue: unknown = claims.data?.claims.app_metadata?.providers;
  const providers = new Set(Array.isArray(providersValue) ? providersValue.filter((value): value is string => typeof value === "string") : []);
  // A session that entered the authenticator code is aal2; with the app on, an aal1 session never gets here.
  const twoFactorOn = claims.data?.claims.aal === "aal2";
  const food = modeResult === "food";
  const showOnline = !!store && can("/dashboard/online-orders");
  const showTables = !!store && food && can("/dashboard/table-orders");
  const showShift = !!store && food && can("/dashboard/cash-shift") && (await getPlanFeatures(store.id)).includes("cash_shifts");
  // Same rule as the bell: members who take orders choose new-order pushes for this device.
  const showPush = !!store && wantsOrderNotice(permissions, "new_order", null);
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
  if (showOnline) stats.push({ href: "/dashboard/online-orders", label: deliversOnly(permissions) ? "Đơn cần giao" : "Đơn online", value: count(onlineCount) });
  if (showTables) stats.push({ href: "/dashboard/table-orders", label: "Bàn đang mở", value: count(tableCount) });
  if (store) stats.push({ href: "/dashboard/notifications", label: "Thông báo chưa đọc", value: count(unread?.error ? null : Number(unread?.data ?? 0)) });
  if (showShift) stats.push({ href: "/dashboard/cash-shift", label: "Ca của tôi", value: openShift?.error ? "–" : openShift?.data?.length ? "Đang mở" : "Chưa mở" });
  const joined = profile.data?.created_at ? joinedFormat.format(new Date(profile.data.created_at)) : null;
  const details: InfoRow[] = [
    { label: "Email", value: email ?? "Chưa cập nhật" },
    { label: "Cửa hàng", value: store?.name ?? "Chưa có cửa hàng" },
    { label: "Vai trò", value: role },
    ...(joined ? [{ label: "Ngày tham gia", value: joined }] : []),
  ];

  const work: Row[] = [];
  if (showShift) work.push({ href: "/dashboard/cash-shift", icon: "payment", label: "Ca làm của tôi" });
  if (store) work.push({ href: "/dashboard/notifications", icon: "bell", label: "Thông báo" });
  if (store) work.push({ href: "/dashboard/tickets", icon: "headset", label: "Yêu cầu hỗ trợ" });
  if (store && owner) work.push({ href: "/merchant-plan", icon: "layers", label: "Gói dịch vụ" });
  const account: Row[] = [
    { href: "/dashboard/account/info", icon: "accounts", label: "Thông tin cá nhân", phone: true },
    { href: "/dashboard/account", icon: "key", label: "Đổi mật khẩu" },
    { href: "/dashboard/account/two-factor", icon: "shield", label: "Xác thực hai lớp", note: twoFactorOn ? "Đang bật" : "Chưa bật" },
    { href: "/dashboard/account/sessions", icon: "desktop", label: "Thiết bị đã đăng nhập" },
    ...(store ? [{ href: "/select-store", icon: "swap" as const, label: "Chuyển cửa hàng", note: store.name }] : []),
    { href: "/staff-invitations", icon: "mail", label: "Lời mời cửa hàng" },
  ];

  return (
    <main className="admin-content ui-page ac-page">
      <header className="ui-page-head ac-identity">
        <AccountAvatar className="ui-avatar ac-avatar" initial={initial} url={avatarUrl} />
        <div>
          <h1>{name || email || "Tài khoản của bạn"}</h1>
          <p className="ui-page-meta"><span className="ui-badge ui-badge-info">{role}</span>{email && <span>{email}</span>}</p>
        </div>
      </header>

      {stats.length > 0 && (
        <nav className="ui-stats" data-count={stats.length} aria-label="Số liệu cửa hàng">
          {stats.map((stat) => (
            <Link key={stat.label} className="ui-stat ac-stat" href={stat.href}>
              <span className="ui-stat-label">{stat.label}</span>
              <span className="ui-stat-value">{stat.value}</span>
            </Link>
          ))}
        </nav>
      )}

      <div className="ac-layout">
        <div className="ac-col">
          <div data-desk>
            <ProfileInfoCard name={name} phone={profile.data?.phone ?? null} rows={details} loadError={!!profile.error} avatar={{ url: avatarUrl, initial, hasUploaded: !!avatarPath }} />
          </div>
          {work.length > 0 && (
            <section className="ui-card" aria-labelledby="ac-work" data-phone>
              <header className="ui-card-head"><h2 id="ac-work">Công việc</h2></header>
              <Rows rows={work} />
            </section>
          )}
          {showPush && (
            <section className="ui-card" aria-labelledby="ac-push">
              <header className="ui-card-head"><h2 id="ac-push">Thông báo trên máy này</h2></header>
              <OrderPushToggle storeId={store!.id} />
            </section>
          )}
        </div>
        <div className="ac-col">
          <section className="ui-card" aria-labelledby="ac-security">
            <header className="ui-card-head"><h2 id="ac-security">Bảo mật và cửa hàng</h2></header>
            <Rows rows={account} />
          </section>
          <section className="ui-card" aria-labelledby="ac-links">
            <header className="ui-card-head"><h2 id="ac-links">Liên kết đăng nhập</h2></header>
            <ul className="ac-rows">
              <li><span className="ui-icon" aria-hidden="true"><GoogleLogo size={20} /></span><span className="ac-row-text"><b>Google</b></span><Linked on={providers.has("google")} /></li>
              <li><span className="ui-icon ac-facebook" aria-hidden="true">f</span><span className="ac-row-text"><b>Facebook</b></span><Linked on={providers.has("facebook")} /></li>
            </ul>
          </section>
          <div className="ac-signout">
            <form action={signOut}><button className="ui-btn" type="submit"><SidebarIcon name="logout" />Đăng xuất</button></form>
            <form action={signOutEverywhere}>
              <ConfirmSubmit name="scope" value="all" className="ui-btn ui-btn-danger-quiet" danger confirmLabel="Đăng xuất tất cả" message={signOutAllMessage}>Đăng xuất khỏi mọi thiết bị</ConfirmSubmit>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}
