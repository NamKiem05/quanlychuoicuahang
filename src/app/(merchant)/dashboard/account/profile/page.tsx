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
import "./account-hub.css";

const signOutAllMessage = "Đăng xuất khỏi mọi thiết bị? Mọi máy đang dùng tài khoản này, kể cả máy này và máy ở quầy hoặc bếp, sẽ phải đăng nhập lại.";

type IconName = Parameters<typeof SidebarIcon>[0]["name"];
type Stat = { href: string; icon: IconName; label: string; value: string; tone: "blue" | "amber" | "rose" | "green" };
type Row = { href: string; icon: IconName; label: string; note?: string };

/** Whether the account can sign in with a provider (read-only: linking is not offered yet). */
function Linked({ on }: { on: boolean }) {
  return <small className={`account-desk-linked${on ? " is-on" : ""}`}>{on ? "Đã liên kết" : "Chưa liên kết"}</small>;
}

function Chevron() {
  return <svg className="account-hub-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
}

const joinedFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Account page (the "Tài khoản" tab of the phone dock, "Thông tin tài khoản" in the account menu):
 * who is signed in, live figures of the store they may see, shortcuts and sign out. Every figure is
 * read for the store of the session and shown only to members allowed to open the page behind it.
 * Two layouts of the same data: an app-style list on phones and tablets, cards in two columns on
 * computers (account-hub.css switches at 1024px).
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
  if (showOnline) stats.push({ href: "/dashboard/online-orders", icon: "bag", label: deliversOnly(permissions) ? "Đơn cần giao" : "Đơn online", value: count(onlineCount), tone: "blue" });
  if (showTables) stats.push({ href: "/dashboard/table-orders", icon: "orders", label: "Bàn đang mở", value: count(tableCount), tone: "amber" });
  if (store) stats.push({ href: "/dashboard/notifications", icon: "bell", label: "Thông báo", value: count(unread?.error ? null : Number(unread?.data ?? 0)), tone: "rose" });
  if (showShift) stats.push({ href: "/dashboard/cash-shift", icon: "calendar", label: "Ca của tôi", value: openShift?.error ? "–" : openShift?.data?.length ? "Đang mở" : "Chưa mở", tone: "green" });
  const joined = profile.data?.created_at ? joinedFormat.format(new Date(profile.data.created_at)) : null;
  const details: InfoRow[] = [
    { icon: "mail", label: "Email", value: email ?? "Chưa cập nhật" },
    { icon: "store", label: "Cửa hàng", value: store?.name ?? "Chưa có cửa hàng" },
    { icon: "shield", label: "Vai trò", value: role },
    ...(joined ? [{ icon: "calendar" as const, label: "Ngày tham gia", value: joined }] : []),
  ];

  const work: Row[] = [];
  if (showShift) work.push({ href: "/dashboard/cash-shift", icon: "payment", label: "Ca làm của tôi" });
  if (store) work.push({ href: "/dashboard/notifications", icon: "bell", label: "Thông báo" });
  if (store) work.push({ href: "/dashboard/tickets", icon: "headset", label: "Yêu cầu hỗ trợ" });
  if (store && owner) work.push({ href: "/merchant-plan", icon: "layers", label: "Gói dịch vụ" });
  const account: Row[] = [
    { href: "/dashboard/account/info", icon: "accounts", label: "Thông tin cá nhân" },
    { href: "/dashboard/account", icon: "key", label: "Đổi mật khẩu" },
    { href: "/dashboard/account/two-factor", icon: "shield", label: "Xác thực hai lớp", note: twoFactorOn ? "Đang bật" : "Chưa bật" },
    { href: "/dashboard/account/sessions", icon: "desktop", label: "Thiết bị đã đăng nhập" },
    ...(store ? [{ href: "/select-store", icon: "swap" as const, label: "Chuyển cửa hàng", note: store.name }] : []),
    { href: "/staff-invitations", icon: "mail", label: "Lời mời cửa hàng" },
  ];

  const list = (rows: Row[], label: string) => rows.length > 0 && (
    <section className="account-hub-group" aria-label={label}>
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
      <div className="account-hub-app">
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
      {showPush && (
        <section className="account-hub-group account-hub-push" aria-label="Thông báo trên máy này">
          <OrderPushToggle storeId={store!.id} />
        </section>
      )}
      {list(account, "Tài khoản")}

      <form className="account-hub-signout-form" action={signOut}>
        <button className="account-hub-signout" type="submit"><SidebarIcon name="logout" />Đăng xuất</button>
      </form>
      <form className="account-hub-signout-form" action={signOutEverywhere}>
        <ConfirmSubmit name="scope" value="all" className="account-hub-signout-all" danger confirmLabel="Đăng xuất tất cả" message={signOutAllMessage}>Đăng xuất khỏi mọi thiết bị</ConfirmSubmit>
      </form>
      </div>

      <div className="account-desk">
        <header className="account-desk-heading">
          <span><SidebarIcon name="accounts" /></span>
          <div>
            <h1>Thông tin tài khoản</h1>
            <p>Quản lý thông tin cá nhân và cài đặt tài khoản của bạn.</p>
          </div>
        </header>
        <div className="account-desk-grid">
          <div className="account-desk-col">
            <section className="account-desk-card account-desk-profile" aria-label="Hồ sơ">
              <div className="account-desk-cover" />
              <div className="account-desk-identity">
                <AccountAvatar className="account-desk-avatar" initial={initial} url={avatarUrl} />
                <div>
                  <div className="account-desk-name"><h2>{name || email || "Tài khoản của bạn"}</h2><span><SidebarIcon name="shield" />{role}</span></div>
                  {email && <p><SidebarIcon name="mail" />{email}</p>}
                </div>
              </div>
            </section>
            <ProfileInfoCard name={name} phone={profile.data?.phone ?? null} rows={details} loadError={!!profile.error} avatar={{ url: avatarUrl, initial, hasUploaded: !!avatarPath }} />
          </div>
          <div className="account-desk-col">
            {stats.length > 0 && (
              <section className="account-desk-card" aria-labelledby="account-desk-stats">
                <h2 className="account-desk-title" id="account-desk-stats"><SidebarIcon name="chart" />Thống kê cửa hàng</h2>
                <div className="account-desk-stats">
                  {stats.map((stat) => (
                    <Link key={stat.label} className={`is-${stat.tone}`} href={stat.href}>
                      <SidebarIcon name={stat.icon} /><b>{stat.value}</b><span>{stat.label}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
            {showPush && (
              <section className="account-desk-card" aria-labelledby="account-desk-push">
                <h2 className="account-desk-title" id="account-desk-push"><SidebarIcon name="bell" />Thông báo trên máy này</h2>
                <OrderPushToggle storeId={store!.id} className="account-desk-push" />
              </section>
            )}
            <section className="account-desk-card" aria-labelledby="account-desk-security">
              <h2 className="account-desk-title" id="account-desk-security"><SidebarIcon name="shield" />Bảo mật tài khoản</h2>
              <div className="account-desk-rows">
                <Link href="/dashboard/account"><SidebarIcon name="key" /><span>Đổi mật khẩu</span><Chevron /></Link>
                <Link href="/dashboard/account/two-factor"><SidebarIcon name="shield" /><span>Xác thực hai lớp</span><small>{twoFactorOn ? "Đang bật" : "Chưa bật"}</small><Chevron /></Link>
                <Link href="/dashboard/account/sessions"><SidebarIcon name="desktop" /><span>Thiết bị đã đăng nhập</span><Chevron /></Link>
                <form action={signOutEverywhere}>
                  <ConfirmSubmit name="scope" value="all" className="" danger confirmLabel="Đăng xuất tất cả" message={signOutAllMessage}><SidebarIcon name="logout" /><span>Đăng xuất khỏi mọi thiết bị</span><Chevron /></ConfirmSubmit>
                </form>
              </div>
            </section>
            <section className="account-desk-card" aria-labelledby="account-desk-links">
              <h2 className="account-desk-title" id="account-desk-links"><SidebarIcon name="swap" />Liên kết tài khoản</h2>
              <ul className="account-desk-rows account-desk-providers">
                <li><span className="account-desk-brand"><GoogleLogo size={20} /></span><span>Google</span><Linked on={providers.has("google")} /></li>
                <li><span className="account-desk-brand is-facebook" aria-hidden="true">f</span><span>Facebook</span><Linked on={providers.has("facebook")} /></li>
              </ul>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
