import type { Metadata } from "next";
import { connection } from "next/server";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import RevokeAdminForm from "./revoke-admin-form";
import { InviteAdminButton, InvitationActions } from "./invitation-forms";
import RowMenu from "../row-menu";
import StatCard from "@/components/ui/stat-card";
import Link from "next/link";
import type { AuthUser } from "@supabase/supabase-js";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import "../admin-list.css";
import AccountAvatar from "@/components/ui/account-avatar";
import { accountAvatarUrl } from "@/lib/avatar/url";

export const metadata: Metadata = { title: "Quản trị viên | Quản trị nền tảng" };

const messages: Record<string, string> = {
  "admin-invalid-email": "Nhập một địa chỉ email hợp lệ.",
  "admin-list-failed": "Chưa tra cứu được người dùng trong Supabase Auth.",
  "admin-separation-required": "Cần cập nhật cơ sở dữ liệu trước khi cấp quyền cho tài khoản quản trị riêng.",
  "admin-user-not-found": "Chưa tìm thấy tài khoản quản trị theo email đã nhập.",
  "admin-merchant-account-invalid": "Email này đang dùng cho tài khoản cửa hàng. Hãy dùng email riêng để tạo tài khoản admin.",
  "admin-grant-failed": "Chưa cấp được quyền quản trị. Hãy thử lại.",
  "admin-already-admin": "Tài khoản này đã có quyền quản trị nền tảng.",
  "admin-granted": "Đã cấp quyền quản trị nền tảng.",
  "admin-invalid-target": "Tài khoản quản trị được chọn không hợp lệ.",
  "admin-self-protected": "Bạn không thể tự thu hồi quyền quản trị của chính mình.",
  "admin-last-protected": "Không thể thu hồi quyền của quản trị viên cuối cùng.",
  "admin-not-found": "Tài khoản này không còn trong danh sách quản trị viên.",
  "admin-revoke-failed": "Chưa thu hồi được quyền quản trị. Hãy thử lại.",
  "admin-revoked": "Đã thu hồi quyền truy cập khu vực quản trị.",
};

type Profile = { id: string; display_name: string; phone: string | null; avatar_path: string | null };
function isSuspended(value: string | null | undefined) { return Boolean(value && Date.parse(value) > Date.now()); }

/** Every Supabase Auth user, and when they were read (to tell expired invitations). */
async function listUsers(adminClient: ReturnType<typeof createAdminClient>) {
  const users: AuthUser[] = [];
  for (let authPage = 1; ;) {
    const result = await adminClient.auth.admin.listUsers({ page: authPage, perPage: 1000 });
    if (result.error) return { users, failed: true, readAt: Date.now() };
    users.push(...result.data.users);
    if (!result.data.nextPage || result.data.nextPage <= authPage) return { users, failed: false, readAt: Date.now() };
    authPage = result.data.nextPage;
  }
}

export default async function AdminManagementPage({ searchParams }: PageProps<"/admin/admins">) {
  await connection();
  const sessionClient = await createClient();
  await requirePlatformAdminAccess(sessionClient);
  const query = await searchParams;
  const messageKey = typeof query.message === "string" ? query.message : "";
  const message = messages[messageKey];
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 100).toLocaleLowerCase("vi-VN") : "";
  const status = query.status === "active" || query.status === "suspended" || query.status === "pending" ? query.status : "";
  let adminClient: ReturnType<typeof createAdminClient>;
  try {
    adminClient = createAdminClient();
  } catch {
    return <div className="admin-content ui-page"><header className="ui-page-head"><h1>Quản lý nhân viên</h1></header><p className="ui-alert ui-alert-danger" role="alert">Chưa cấu hình quyền truy cập quản trị Supabase ở phía máy chủ.</p></div>;
  }

  const [{ data: adminRows, error }, scopedResult, invitations, twoFactor, authUsers] = await Promise.all([
    adminClient.from("platform_admins").select("user_id, created_at").order("created_at", { ascending: true }),
    // platform_staff_roles is not readable with the service role; RLS lets platform admins read it.
    sessionClient.from("platform_staff_roles").select("user_id, role_code, granted_at"),
    sessionClient.from("platform_staff_invitations").select("id, email, status, created_at, expires_at, staff_role_label").order("created_at", { ascending: false }).limit(50),
    // Two-factor state of every staff account (202612140006); unknown before that migration.
    sessionClient.rpc("admin_staff_two_factor"),
    listUsers(adminClient),
  ]);
  const adminRoles = new Map((adminRows ?? []).map((row) => [row.user_id as string, row.created_at as string]));
  const hasTwoFactor = new Map(((twoFactor.data ?? []) as { user_id: string; has_factor: boolean }[]).map((row) => [row.user_id, row.has_factor]));
  const scopedRoles = new Map((scopedResult.data ?? []).map((row) => [row.user_id as string, { code: row.role_code as string, grantedAt: row.granted_at as string }]));
  const staff = authUsers.users.filter((user) => user.app_metadata?.account_kind === "platform_admin" || adminRoles.has(user.id));
  let usersUnavailable = authUsers.failed;
  const userIds = staff.map((user) => user.id);
  const profilesById = new Map<string, Profile>();
  for (let offset = 0; offset < userIds.length; offset += 250) {
    const { data: profiles, error: profileError } = await adminClient.from("profiles").select("id, display_name, phone, avatar_path").in("id", userIds.slice(offset, offset + 250));
    if (profileError) usersUnavailable = true;
    for (const profile of (profiles ?? []) as Profile[]) profilesById.set(profile.id, profile);
  }
  const filteredRows = staff.filter((user) => {
    const profile = profilesById.get(user.id);
    const matchesSearch = [profile?.display_name, user.email, user.phone, user.id].filter(Boolean).join(" ").toLocaleLowerCase("vi-VN").includes(search);
    const hasPermission = adminRoles.has(user.id) || scopedRoles.has(user.id);
    const matchesStatus = !status || (status === "pending" ? !hasPermission && !scopedResult.error : status === "suspended" ? isSuspended(user.banned_until) : hasPermission && !isSuspended(user.banned_until));
    return matchesSearch && matchesStatus;
  });
  const statsAvailable = !error && !usersUnavailable && !scopedResult.error;
  const permissionCount = staff.filter((user) => adminRoles.has(user.id) || scopedRoles.has(user.id)).length;
  const lockedCount = staff.filter((user) => isSuspended(user.banned_until)).length;

  const dateVN = (value: string) => new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const invitationRows = invitations.data ?? [];
  const pendingInvites = invitationRows.filter((row) => row.status === "pending" && Date.parse(row.expires_at) > authUsers.readAt).length;
  const filterLinks = [["", "Tất cả"], ["active", "Đã cấp quyền"], ["pending", "Chưa cấp quyền"], ["suspended", "Đã khóa"]] as const;
  const filterHref = (value: string) => {
    const params = new URLSearchParams({ ...(search ? { q: search } : {}), ...(value ? { status: value } : {}) });
    return `/admin/admins${params.size ? `?${params}` : ""}`;
  };

  return (
    <div className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Quản lý nhân viên</h1>
          <p className="ui-page-meta">Mời nhân viên GrowDesk, theo dõi trạng thái tài khoản và vai trò của từng người.</p>
        </div>
        <div className="ui-page-actions">
          <Link className="ui-btn" href="/admin/roles">Vai trò và phân quyền</Link>
          <InviteAdminButton />
        </div>
      </header>
      <Toast message={message} variant={toastVariantForMessage(messageKey)} />
      {error && <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách quyền quản trị. Kiểm tra cấu hình Supabase.</p>}
      {usersUnavailable && <p className="ui-alert ui-alert-danger" role="alert">Một số tài khoản không tải được thông tin đăng nhập hoặc trạng thái; kết quả lọc có thể chưa đầy đủ.</p>}
      {scopedResult.error && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được vai trò của nhân viên. Kiểm tra migration 202612040004_platform_role_permissions.sql.</p>}

      <section className="ui-stats" aria-label="Thống kê nhân viên">
        <StatCard label="Tổng nhân viên" value={statsAvailable ? staff.length : "—"} note="Tài khoản nhân sự" />
        <StatCard label="Đã cấp quyền" value={statsAvailable ? permissionCount : "—"} note="Có vai trò hoặc toàn quyền" />
        <StatCard label="Chưa cấp quyền" value={statsAvailable ? staff.length - permissionCount : "—"} tone={statsAvailable && staff.length > permissionCount ? "warning" : undefined} note={pendingInvites ? `${pendingInvites} lời mời đang chờ` : "Cần giao vai trò"} />
        <StatCard label="Đã khóa" value={statsAvailable ? lockedCount : "—"} note="Không đăng nhập được" />
      </section>

      <section className="ui-card" aria-labelledby="staff-list-title">
        <header className="ui-card-head"><div><h2 id="staff-list-title">Danh sách nhân viên</h2><p>Tài khoản nhân viên được quản lý tách biệt với tài khoản cửa hàng.</p></div><span>{filteredRows.length}/{staff.length} nhân viên</span></header>
        <nav className="ui-segmented" aria-label="Lọc theo trạng thái">
          {filterLinks.map(([value, label]) => <Link key={value} href={filterHref(value)} aria-current={status === value ? "page" : undefined}>{label}</Link>)}
        </nav>
        <form className="al-tools" method="get" role="search">
          {status && <input type="hidden" name="status" value={status} />}
          <label className="ui-field al-search">Tìm nhân viên<input className="ui-input" type="search" name="q" maxLength={100} defaultValue={search} placeholder="Tên, email hoặc số điện thoại" /></label>
          <button className="ui-btn" type="submit">Tìm</button>
          {(search || status) && <Link className="ui-link" href="/admin/admins">Xóa bộ lọc</Link>}
        </form>
        {error ? null : filteredRows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Nhân viên</th><th scope="col">Số điện thoại</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th><th scope="col">Cấp quyền</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{filteredRows.map((user) => {
            const profile = profilesById.get(user.id);
            const email = user.email || user.phone || "Tài khoản không có email";
            const name = profile?.display_name || user.user_metadata?.display_name || user.user_metadata?.full_name || user.user_metadata?.name || email;
            const hasFullAccess = adminRoles.has(user.id);
            const scoped = scopedRoles.get(user.id);
            const grantedAt = adminRoles.get(user.id) ?? scoped?.grantedAt;
            const suspended = isSuspended(user.banned_until);
            const invitedRole = staffRoleLabels[String(user.app_metadata?.staff_role_label ?? "")];
            const roleLabel = hasFullAccess ? "Toàn quyền" : scoped ? staffRoleLabels[scoped.code] ?? scoped.code : scopedResult.error ? "Chưa xác định" : "Chưa có vai trò";
            const phone = profile?.phone || user.phone;
            return <tr key={user.id}>
              <td><div className="al-who">
                <AccountAvatar className="ui-avatar" initial={String(name).trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} />
                <div><Link href={`/admin/admins/${user.id}`}>{name}</Link><small>{email}</small></div>
              </div></td>
              <td className="al-nowrap">{phone || <span className="al-muted">Chưa cập nhật</span>}</td>
              <td><span className={`ui-badge${hasFullAccess ? " ui-badge-info" : scoped ? "" : " ui-badge-warning"}`}>{roleLabel}</span>{!hasFullAccess && !scoped && invitedRole && <small>Mời với vai trò {invitedRole}</small>}</td>
              <td><div className="al-badges">
                <span className={`ui-badge ${suspended ? "ui-badge-danger" : "ui-badge-success"}`}>{suspended ? "Đã khóa" : "Hoạt động"}</span>
                {!user.email_confirmed_at && <span className="ui-badge ui-badge-warning">Email chưa xác minh</span>}
                {!twoFactor.error && (hasFullAccess || scoped) && !hasTwoFactor.get(user.id) && <span className="ui-badge ui-badge-warning" title="Lần đăng nhập tới sẽ bắt thiết lập ứng dụng xác thực">Chưa bật 2 lớp</span>}
              </div>{!twoFactor.error && (hasFullAccess || scoped) && hasTwoFactor.get(user.id) && <small title="Đăng nhập bằng mật khẩu và mã 6 số">Đã bật 2 lớp</small>}</td>
              <td className="al-nowrap">{grantedAt ? dateVN(grantedAt) : <span className="al-muted">—</span>}</td>
              <td className="al-end"><Link className="ui-btn ui-btn-sm" href={`/admin/admins/${user.id}`}>{hasFullAccess ? "Chi tiết" : "Giao vai trò"}</Link>{hasFullAccess && <RowMenu label={`Thao tác khác với ${name}`}><RevokeAdminForm userId={user.id} email={email} className="is-danger" /></RowMenu>}</td>
            </tr>;
          })}</tbody>
        </table></div> : <div className="ui-empty"><b>{staff.length ? "Không tìm thấy nhân viên phù hợp" : "Chưa có nhân viên"}</b><p>{staff.length ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Bấm Mời nhân viên để gửi lời mời đầu tiên."}</p></div>}
      </section>

      <section className="ui-card" aria-labelledby="invitations-title">
        <header className="ui-card-head"><div><h2 id="invitations-title">Lời mời gần đây</h2><p>50 lời mời mới nhất.</p></div>{pendingInvites > 0 && <span>{pendingInvites} đang chờ</span>}</header>
        {invitations.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được lời mời. Hãy chạy các migration 202611180030 và 202611180031.</p>
          : invitationRows.length === 0 ? <div className="ui-empty"><b>Chưa có lời mời nào</b><p>Lời mời bạn gửi sẽ hiện ở đây.</p></div>
          : <ul className="al-rows">{invitationRows.map((invitation) => {
            const expired = invitation.status === "pending" && Date.parse(invitation.expires_at) <= authUsers.readAt;
            const state = expired ? "expired" : invitation.status;
            const label = ({ expired: "Đã hết hạn", pending: "Chờ chấp nhận", processing: "Đang xử lý", accepted: "Đã chấp nhận", revoked: "Đã hủy" } as Record<string, string>)[state] ?? invitation.status;
            const tone = ({ pending: " ui-badge-info", processing: " ui-badge-info", accepted: " ui-badge-success" } as Record<string, string>)[state] ?? "";
            return <li key={invitation.id}>
              <div><b>{invitation.email}</b><small>{staffRoleLabels[invitation.staff_role_label] ?? "Chưa chọn vai trò"}, {expired ? "hết hạn" : "hạn"} {dateVN(invitation.expires_at)}</small></div>
              <div><span className={`ui-badge${tone}`}>{label}</span>{invitation.status === "pending" && <InvitationActions id={invitation.id} email={invitation.email} expired={expired} />}</div>
            </li>;
          })}</ul>}
      </section>

      <p className="ui-note">Để tránh khóa mình khỏi hệ thống, bạn không thể tự thu hồi quyền của chính mình hoặc thu hồi quyền của quản trị viên cuối cùng.</p>
    </div>
  );
}
