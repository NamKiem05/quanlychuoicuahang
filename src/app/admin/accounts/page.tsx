import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import type { AuthUser } from "@supabase/supabase-js";
import Toast from "@/components/ui/toast";
import AccountAvatar from "@/components/ui/account-avatar";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { accountAvatarUrl } from "@/lib/avatar/url";
import { accountDisplayName, socialProfileName } from "@/lib/auth/social-name";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import AccountActions from "./account-actions";
import { accountRoleFilters, accountSorts, accountStatusFilters, accountsHref, parseAccountFilters, type AccountFilters, type AccountRoleFilter } from "./filters";
import { accountMessages } from "./messages";
import "./accounts.css";

export const metadata: Metadata = { title: "Quản lý tài khoản | Quản trị" };

const pageSize = 20;
const authPageSize = 1000;
const profileChunk = 200;
const dayMs = 86_400_000;

type Profile = { id: string; display_name: string; phone: string | null; avatar_path: string | null };
type Membership = { user_id: string; role: string; stores: { id: string; name: string } | null };
type AdminClient = ReturnType<typeof createAdminClient>;

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

function isSuspended(user: AuthUser) {
  return Boolean(user.banned_until && Date.parse(user.banned_until) > Date.now());
}

function isUnverified(user: AuthUser) {
  return Boolean(user.email) && !user.email_confirmed_at;
}

/** Timestamp of `days` days ago; this page is rendered per request (connection()). */
function daysAgo(days: number) {
  return Date.now() - days * dayMs;
}

function displayName(user: AuthUser, profile?: Profile) {
  const metadata = user.user_metadata ?? {};
  const socialName = socialProfileName(metadata, user.app_metadata.providers);
  const name = accountDisplayName(profile?.display_name, user.email, socialName);
  return String(name || metadata.full_name || metadata.name || metadata.display_name || user.email?.split("@")[0] || user.phone || "Tài khoản mới");
}

function lastSignIn(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  const days = Math.floor((Date.now() - date.getTime()) / dayMs);
  const relative = days <= 0 ? "Hôm nay" : days === 1 ? "Hôm qua" : days < 30 ? `${days} ngày trước` : dateFormat.format(date);
  return { relative, exact: `${timeFormat.format(date)} ${dateFormat.format(date)}` };
}

function errorPage(text: string) {
  return <div className="admin-content accounts-overview"><h1 className="admin-page-title">Quản lý tài khoản</h1><p className="admin-error" role="alert">{text}</p></div>;
}

/** Every Supabase Auth user. Staff accounts can only be told apart by their metadata, so a full scan is needed anyway. */
async function listAllUsers(admin: AdminClient) {
  const users: AuthUser[] = [];
  for (let page = 1; ; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: authPageSize });
    if (result.error) return null;
    users.push(...result.data.users);
    if (result.data.users.length < authPageSize) return users;
  }
}

/** Store roles of every member: user id → roles held in any store. */
async function listAllStoreRoles(admin: AdminClient) {
  const roles = new Map<string, Set<string>>();
  for (let offset = 0; ; offset += 1000) {
    const result = await admin.from("store_members").select("user_id, role").order("user_id").order("store_id").range(offset, offset + 999);
    if (result.error) return null;
    for (const row of result.data) {
      const held = roles.get(row.user_id) ?? new Set<string>();
      held.add(row.role);
      roles.set(row.user_id, held);
    }
    if (result.data.length < 1000) return roles;
  }
}

async function loadProfiles(admin: AdminClient, ids: string[]) {
  const profiles = new Map<string, Profile>();
  for (let index = 0; index < ids.length; index += profileChunk) {
    const { data } = await admin.from("profiles").select("id, display_name, phone, avatar_path").in("id", ids.slice(index, index + profileChunk));
    for (const profile of (data ?? []) as Profile[]) profiles.set(profile.id, profile);
  }
  return profiles;
}

export default async function AdminAccountsPage({ searchParams }: PageProps<"/admin/accounts">) {
  await connection();
  const session = await createClient();
  await requirePlatformPermission(session, "accounts.view");
  const canManage = hasPermission(await myPlatformPermissions(session), "accounts.manage");
  const query = await searchParams;
  const filters = parseAccountFilters(query);
  const requestedPage = typeof query.page === "string" && /^\d+$/.test(query.page) ? Math.max(1, Math.min(Number(query.page), 100_000)) : 1;
  const message = typeof query.message === "string" && Object.hasOwn(accountMessages, query.message) ? accountMessages[query.message] : undefined;

  let adminClient: AdminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return errorPage("Chưa cấu hình quyền truy cập quản trị Supabase ở phía máy chủ, nên chưa thể tải danh sách tài khoản.");
  }

  const [adminRowsResult, allUsers, storeRoles] = await Promise.all([
    adminClient.from("platform_admins").select("user_id"),
    listAllUsers(adminClient),
    listAllStoreRoles(adminClient),
  ]);
  if (adminRowsResult.error) return errorPage("Không xác định được tài khoản admin nên đã dừng tải danh sách thường.");
  if (!allUsers) return errorPage("Không tải được tài khoản từ Supabase Auth. Kiểm tra cấu hình server và tải lại trang.");

  // Platform admins and dedicated staff (even without a granted role) are managed under Quản trị viên.
  const platformAdminIds = new Set((adminRowsResult.data ?? []).map((row) => row.user_id as string));
  for (const user of allUsers) if (user.app_metadata?.account_kind === "platform_admin") platformAdminIds.add(user.id);
  const regularUsers = allUsers.filter((user) => !platformAdminIds.has(user.id));

  const roleOf = (user: AuthUser): AccountRoleFilter => {
    const held = storeRoles?.get(user.id);
    return held?.has("owner") ? "owner" : held?.has("staff") ? "staff" : "buyer";
  };

  const newSince = daysAgo(7);
  const stats = { total: regularUsers.length, recent: 0, owner: 0, staff: 0, buyer: 0, suspended: 0, unverified: 0 };
  for (const user of regularUsers) {
    if (Date.parse(user.created_at) >= newSince) stats.recent += 1;
    if (isSuspended(user)) stats.suspended += 1;
    if (isUnverified(user)) stats.unverified += 1;
    stats[roleOf(user)] += 1;
  }

  // Searching by display name or contact phone needs the profiles of every candidate.
  let profilesById = filters.search ? await loadProfiles(adminClient, regularUsers.map((user) => user.id)) : new Map<string, Profile>();
  const roleFilter = storeRoles ? filters.role : "";
  const matching = regularUsers.filter((user) => {
    if (filters.status === "suspended" && !isSuspended(user)) return false;
    if (filters.status === "active" && isSuspended(user)) return false;
    if (filters.status === "unverified" && !isUnverified(user)) return false;
    if (roleFilter && roleOf(user) !== roleFilter) return false;
    if (!filters.search) return true;
    const profile = profilesById.get(user.id);
    return [user.id, user.email, user.phone, displayName(user, profile), profile?.phone].filter(Boolean).join(" ").toLocaleLowerCase("vi-VN").includes(filters.search);
  });
  const time = (value: string | undefined) => (value ? Date.parse(value) : 0);
  matching.sort(filters.sort === "oldest" ? (a, b) => time(a.created_at) - time(b.created_at)
    : filters.sort === "recent-login" ? (a, b) => time(b.last_sign_in_at) - time(a.last_sign_in_at) || time(b.created_at) - time(a.created_at)
    : (a, b) => time(b.created_at) - time(a.created_at));

  const totalResults = matching.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
  const currentPage = Math.min(requestedPage, totalPages);
  const users = matching.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const userIds = users.map((user) => user.id);

  let memberships: Membership[] = [];
  if (userIds.length) {
    const [profiles, { data: members }] = await Promise.all([
      filters.search ? Promise.resolve(profilesById) : loadProfiles(adminClient, userIds),
      adminClient.from("store_members").select("user_id, role, stores(id, name)").in("user_id", userIds).overrideTypes<Membership[], { merge: false }>(),
    ]);
    profilesById = profiles;
    memberships = members ?? [];
  }

  const filtered = Boolean(filters.search || filters.status || filters.role);
  const firstItem = totalResults ? (currentPage - 1) * pageSize + 1 : 0;
  const lastItem = Math.min(currentPage * pageSize, totalResults);
  const count = (value: number) => value.toLocaleString("vi-VN");
  const onlyFilter = (key: keyof AccountFilters, value: string) => !filters.search && (key === "status" ? filters.status === value && !filters.role : filters.role === value && !filters.status);
  const statCards = [
    { label: "Tổng tài khoản", value: count(stats.total), note: stats.recent ? `+${count(stats.recent)} trong 7 ngày qua` : "Không có tài khoản mới trong 7 ngày", icon: "accounts" as const, tone: "blue", href: accountsHref({ sort: filters.sort }), current: !filtered },
    { label: "Chủ cửa hàng", value: storeRoles ? count(stats.owner) : "—", note: "Sở hữu ít nhất một cửa hàng", icon: "store" as const, tone: "green", href: accountsHref({ role: "owner", sort: filters.sort }), current: onlyFilter("role", "owner") },
    { label: "Nhân viên cửa hàng", value: storeRoles ? count(stats.staff) : "—", note: "Được mời vào cửa hàng", icon: "kitchen" as const, tone: "purple", href: accountsHref({ role: "staff", sort: filters.sort }), current: onlyFilter("role", "staff") },
    { label: "Người mua", value: storeRoles ? count(stats.buyer) : "—", note: "Chưa thuộc cửa hàng nào", icon: "bag" as const, tone: "orange", href: accountsHref({ role: "buyer", sort: filters.sort }), current: onlyFilter("role", "buyer") },
    { label: "Đã khóa", value: count(stats.suspended), note: "Không thể đăng nhập", icon: "lock" as const, tone: "red", href: accountsHref({ status: "suspended", sort: filters.sort }), current: onlyFilter("status", "suspended") },
  ];

  return (
    <div className="admin-content accounts-overview">
      <header className="accounts-page-heading">
        <div>
          <div className="dashboard-kicker">QUẢN LÝ KINH DOANH / TÀI KHOẢN</div>
          <h1 className="admin-page-title">Quản lý tài khoản</h1>
          <p className="dashboard-intro">Theo dõi người dùng, vai trò tại cửa hàng và quyền truy cập trên nền tảng.</p>
        </div>
        <div className="accounts-heading-actions">
          <Link className="accounts-secondary-button" href="/admin/admins">Quản trị viên <span>{count(adminRowsResult.data?.length ?? 0)}</span></Link>
          {canManage && <Link className="accounts-create-button" href="/admin/accounts/new"><SidebarIcon name="plus" /> Tạo tài khoản chủ cửa hàng</Link>}
        </div>
      </header>
      <Toast message={message?.text} variant={message?.variant} />
      {!storeRoles && <p className="admin-error" role="alert">Không tải được vai trò tại cửa hàng, nên số liệu và bộ lọc theo vai trò tạm thời không dùng được.</p>}

      <section className="accounts-stats" aria-label="Thống kê tài khoản toàn hệ thống">
        {statCards.map((card) => <Link className={`accounts-stat is-${card.tone}`} href={card.href} key={card.label} aria-current={card.current ? "true" : undefined}>
          <span className="accounts-stat-icon" aria-hidden="true"><SidebarIcon name={card.icon} /></span>
          <span className="accounts-stat-copy"><small>{card.label}</small><strong>{card.value}</strong><span>{card.note}</span></span>
        </Link>)}
      </section>

      {stats.unverified > 0 && filters.status !== "unverified" && <div className="accounts-callout" role="note">
        <span aria-hidden="true">!</span>
        <p><b>{count(stats.unverified)} tài khoản chưa xác minh email.</b> Các tài khoản này có thể chưa đăng nhập được nếu hệ thống yêu cầu xác minh email.</p>
        <Link href={accountsHref({ status: "unverified", sort: filters.sort })}>Xem danh sách →</Link>
      </div>}

      <form className="accounts-filters" method="get" role="search">
        <label className="accounts-search"><span>Tìm tài khoản</span>
          <span className="accounts-search-field"><SidebarIcon name="search" /><input type="search" name="q" maxLength={80} defaultValue={filters.search} placeholder="Tên, email, số điện thoại hoặc mã tài khoản" /></span>
        </label>
        <label><span>Trạng thái</span><select name="status" defaultValue={filters.status}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(accountStatusFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label><span>Vai trò</span><select name="role" defaultValue={roleFilter} disabled={!storeRoles}>
          <option value="">Tất cả vai trò</option>
          {Object.entries(accountRoleFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label><span>Sắp xếp</span><select name="sort" defaultValue={filters.sort}>
          {Object.entries(accountSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <div className="accounts-filter-actions">
          <button className="accounts-filter-submit" type="submit">Lọc</button>
          {filtered && <Link href={accountsHref({ sort: filters.sort })}>Xóa bộ lọc</Link>}
        </div>
      </form>

      <section className="accounts-results" aria-labelledby="accounts-results-title">
        <div className="accounts-results-heading">
          <div><h2 id="accounts-results-title">Danh sách tài khoản</h2><p>Tài khoản quản trị viên được quản lý riêng và không hiển thị ở đây.</p></div>
          <span>{count(totalResults)} {filtered ? "kết quả" : "tài khoản"}</span>
          <a className="admin-csv-link" href="/admin/accounts/export" download title="Tất cả tài khoản, không theo bộ lọc">Xuất CSV <span aria-hidden="true">↓</span></a>
        </div>
        {users.length ? <>
          <div className="accounts-row accounts-row-head" aria-hidden="true"><span>Người dùng</span><span>Số điện thoại</span><span>Vai trò</span><span>Cửa hàng</span><span>Xác minh</span><span>Hoạt động</span><span>Trạng thái</span><span /></div>
          <ul className="accounts-rows">
            {users.map((user) => {
              const profile = profilesById.get(user.id);
              const name = displayName(user, profile);
              const userMemberships = memberships.filter((membership) => membership.user_id === user.id);
              const suspended = isSuspended(user);
              const roles = [...new Set(userMemberships.map((membership) => membership.role))];
              const stores = [...new Map(userMemberships.flatMap((membership) => membership.stores ? [[membership.stores.id, membership.stores.name] as const] : [])).entries()];
              const phone = profile?.phone || user.phone;
              const signIn = lastSignIn(user.last_sign_in_at);
              return (
                <li className="accounts-row" key={user.id}>
                  <div className="accounts-person">
                    <AccountAvatar className={`accounts-avatar${suspended ? " is-suspended" : ""}`} initial={name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} />
                    <div><Link href={`/admin/accounts/${user.id}`}>{name}</Link><span>{user.email || "Không có email"}</span></div>
                  </div>
                  <div className="accounts-phone">{phone ? <a href={`tel:${phone}`}>{phone}</a> : <span className="accounts-muted">Chưa cập nhật</span>}</div>
                  <div className="accounts-roles">{roles.length ? roles.map((role) => <span className={`accounts-role is-${role}`} key={role}>{role === "owner" ? "Chủ cửa hàng" : "Nhân viên"}</span>) : <span className="accounts-role is-buyer">Người mua</span>}</div>
                  <div className="accounts-stores">{stores.length ? <>{stores.slice(0, 2).map(([id, storeName]) => <Link href={`/admin/stores/${id}`} key={id}>{storeName}</Link>)}{stores.length > 2 && <small>+{stores.length - 2} cửa hàng khác</small>}</> : <span className="accounts-muted">—</span>}</div>
                  <div>{!user.email ? <span className="accounts-verify is-none">Không có email</span> : user.email_confirmed_at ? <span className="accounts-verify is-ok">✓ Đã xác minh</span> : <span className="accounts-verify is-pending">Chưa xác minh</span>}</div>
                  <div className="accounts-activity">{signIn ? <span title={`Đăng nhập lúc ${signIn.exact}`}>{signIn.relative}</span> : <span className="accounts-muted">Chưa đăng nhập</span>}<small>Tạo {dateFormat.format(new Date(user.created_at))}</small></div>
                  <div><span className={`accounts-status ${suspended ? "is-suspended" : "is-active"}`}>{suspended ? "Đã khóa" : "Hoạt động"}</span></div>
                  <AccountActions userId={user.id} name={name} email={user.email ?? null} suspended={suspended} filters={filters} page={currentPage} canManage={canManage} />
                </li>
              );
            })}
          </ul>
        </> : <div className="accounts-empty">
          <span aria-hidden="true"><SidebarIcon name="accounts" /></span>
          <b>{filtered ? "Không tìm thấy tài khoản phù hợp" : "Chưa có tài khoản nào"}</b>
          <p>{filtered ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Tài khoản mới sẽ xuất hiện tại đây sau khi người dùng đăng ký."}</p>
          {filtered && <Link href={accountsHref({ sort: filters.sort })}>Xóa bộ lọc</Link>}
        </div>}
        {totalPages > 1 && <nav className="accounts-pagination" aria-label="Phân trang tài khoản">
          <p>Hiển thị {count(firstItem)}–{count(lastItem)} trong {count(totalResults)} tài khoản</p>
          <div>
            {currentPage > 1 ? <Link href={accountsHref(filters, { page: currentPage - 1 })} rel="prev">← Trước</Link> : <span aria-disabled="true">← Trước</span>}
            <span className="is-current" aria-current="page">{currentPage} / {totalPages}</span>
            {currentPage < totalPages ? <Link href={accountsHref(filters, { page: currentPage + 1 })} rel="next">Tiếp →</Link> : <span aria-disabled="true">Tiếp →</span>}
          </div>
        </nav>}
      </section>
    </div>
  );
}
