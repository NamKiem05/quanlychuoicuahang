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
import { accountRoleFilters, accountSorts, accountStatusFilters, accountsHref, parseAccountFilters, type AccountRoleFilter } from "./filters";
import { accountMessages } from "./messages";
import Pager from "@/components/ui/pager";
import "../admin-list.css";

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
  return <div className="admin-content ui-page"><header className="ui-page-head"><h1>Tài khoản</h1></header><p className="ui-alert ui-alert-danger" role="alert">{text}</p></div>;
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
  const count = (value: number) => value.toLocaleString("vi-VN");
  const roleTabs: { role: AccountRoleFilter | ""; label: string; total: number }[] = [
    { role: "", label: "Tất cả", total: stats.total },
    { role: "owner", label: accountRoleFilters.owner, total: stats.owner },
    { role: "staff", label: accountRoleFilters.staff, total: stats.staff },
    { role: "buyer", label: accountRoleFilters.buyer, total: stats.buyer },
  ];
  const statusTotals = { active: stats.total - stats.suspended, suspended: stats.suspended, unverified: stats.unverified };

  return (
    <div className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Tài khoản</h1>
          <p className="ui-page-meta">Người dùng, vai trò tại cửa hàng và quyền truy cập. {stats.recent ? `${count(stats.recent)} tài khoản mới trong 7 ngày qua.` : "Không có tài khoản mới trong 7 ngày qua."}</p>
        </div>
        <div className="ui-page-actions">
          <Link className="ui-btn" href="/admin/admins">Quản trị viên <span className="ui-count">{count(adminRowsResult.data?.length ?? 0)}</span></Link>
          <a className="ui-btn" href="/admin/accounts/export" download title="Tất cả tài khoản, không theo bộ lọc"><SidebarIcon name="download" />Xuất CSV</a>
          {canManage && <Link className="ui-btn ui-btn-primary" href="/admin/accounts/new"><SidebarIcon name="plus" />Tạo tài khoản chủ cửa hàng</Link>}
        </div>
      </header>
      <Toast message={message?.text} variant={message?.variant} />
      {!storeRoles && <p className="ui-alert ui-alert-danger" role="alert">Không tải được vai trò tại cửa hàng, nên số liệu và bộ lọc theo vai trò tạm thời không dùng được.</p>}
      {stats.unverified > 0 && filters.status !== "unverified" && <div className="ui-alert ui-alert-warning" role="note">
        <p><b>{count(stats.unverified)} tài khoản chưa xác minh email.</b> Các tài khoản này có thể chưa đăng nhập được nếu hệ thống yêu cầu xác minh email.</p>
        <Link href={accountsHref({ status: "unverified", sort: filters.sort })}>Xem danh sách</Link>
      </div>}

      <section className="ui-card" aria-label="Danh sách tài khoản">
        {storeRoles && <nav className="ui-segmented" aria-label="Lọc theo vai trò">
          {roleTabs.map((tab) => <Link key={tab.label} href={accountsHref({ ...filters, role: tab.role })} aria-current={roleFilter === tab.role ? "page" : undefined}>{tab.label} <span className="ui-count" title="Toàn hệ thống">{count(tab.total)}</span></Link>)}
        </nav>}
        <form className="al-tools" method="get" role="search">
          {roleFilter && <input type="hidden" name="role" value={roleFilter} />}
          <label className="ui-field al-search">Tìm tài khoản<input className="ui-input" type="search" name="q" maxLength={80} defaultValue={filters.search} placeholder="Tên, email, số điện thoại hoặc mã tài khoản" /></label>
          <label className="ui-field">Trạng thái<select className="ui-select" name="status" defaultValue={filters.status}>
            <option value="">Tất cả trạng thái</option>
            {(Object.keys(accountStatusFilters) as (keyof typeof accountStatusFilters)[]).map((value) => <option key={value} value={value}>{accountStatusFilters[value]} ({count(statusTotals[value])})</option>)}
          </select></label>
          <label className="ui-field">Sắp xếp<select className="ui-select" name="sort" defaultValue={filters.sort}>
            {Object.entries(accountSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button className="ui-btn" type="submit">Lọc</button>
          {filtered && <Link className="ui-link" href={accountsHref({ sort: filters.sort })}>Xóa bộ lọc</Link>}
        </form>

        {users.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Người dùng</th><th scope="col">Số điện thoại</th><th scope="col">Vai trò</th><th scope="col">Cửa hàng</th><th scope="col">Đăng nhập</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{users.map((user) => {
            const profile = profilesById.get(user.id);
            const name = displayName(user, profile);
            const userMemberships = memberships.filter((membership) => membership.user_id === user.id);
            const suspended = isSuspended(user);
            const roles = [...new Set(userMemberships.map((membership) => membership.role))];
            const stores = [...new Map(userMemberships.flatMap((membership) => membership.stores ? [[membership.stores.id, membership.stores.name] as const] : [])).entries()];
            const phone = profile?.phone || user.phone;
            const signIn = lastSignIn(user.last_sign_in_at);
            return <tr key={user.id}>
              <td><div className="al-who">
                <AccountAvatar className="ui-avatar" initial={name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} />
                <div><Link href={`/admin/accounts/${user.id}`}>{name}</Link><small>{user.email || "Không có email"}</small></div>
              </div></td>
              <td className="al-nowrap">{phone ? <a href={`tel:${phone}`}>{phone}</a> : <span className="al-muted">Chưa cập nhật</span>}</td>
              <td><div className="al-badges">{roles.length ? roles.map((role) => <span className={`ui-badge${role === "owner" ? " ui-badge-info" : ""}`} key={role}>{role === "owner" ? "Chủ cửa hàng" : "Nhân viên"}</span>) : <span className="ui-badge">Người mua</span>}</div></td>
              <td>{stores.length ? <>{stores.slice(0, 2).map(([id, storeName]) => <Link className="al-store" key={id} href={`/admin/stores/${id}`} title={storeName}>{storeName}</Link>)}{stores.length > 2 && <small>và {stores.length - 2} cửa hàng khác</small>}</> : <span className="al-muted">—</span>}</td>
              <td className="al-nowrap">{signIn ? <span title={`Đăng nhập lúc ${signIn.exact}`}>{signIn.relative}</span> : <span className="al-muted">Chưa đăng nhập</span>}<small>Tạo {dateFormat.format(new Date(user.created_at))}</small></td>
              <td><div className="al-badges"><span className={`ui-badge ${suspended ? "ui-badge-danger" : "ui-badge-success"}`}>{suspended ? "Đã khóa" : "Hoạt động"}</span>{isUnverified(user) && <span className="ui-badge ui-badge-warning" title="Chưa xác minh email">Chưa xác minh</span>}</div></td>
              <td className="al-end"><AccountActions userId={user.id} name={name} email={user.email ?? null} suspended={suspended} filters={filters} page={currentPage} canManage={canManage} /></td>
            </tr>;
          })}</tbody>
        </table></div> : <div className="ui-empty">
          <b>{filtered ? "Không tìm thấy tài khoản phù hợp" : "Chưa có tài khoản nào"}</b>
          <p>{filtered ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Tài khoản mới sẽ xuất hiện tại đây sau khi người dùng đăng ký."}</p>
        </div>}
        <Pager page={currentPage} pages={totalPages} total={totalResults} unit="tài khoản" href={(page) => accountsHref(filters, { page })} />
      </section>
      <p className="ui-note">{filtered && `${count(totalResults)} tài khoản khớp bộ lọc. `}Tài khoản quản trị viên được quản lý riêng và không hiển thị ở đây.</p>
    </div>
  );
}
