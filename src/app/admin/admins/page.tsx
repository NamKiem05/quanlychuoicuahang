import type { Metadata } from "next";
import { connection } from "next/server";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import RevokeAdminForm from "./revoke-admin-form";
import { InviteAdminForm, InvitationActions } from "./invitation-forms";
import Link from "next/link";
import type { AuthUser } from "@supabase/supabase-js";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import "./admin-staff.css";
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
    return <div className="admin-content"><h1 className="admin-page-title">Quản trị viên</h1><p className="admin-error" role="alert">Chưa cấu hình quyền truy cập quản trị Supabase ở phía máy chủ.</p></div>;
  }

  const { data: adminRows, error } = await adminClient
    .from("platform_admins")
    .select("user_id, created_at")
    .order("created_at", { ascending: true });
  const adminRoles = new Map((adminRows ?? []).map((row) => [row.user_id as string, row.created_at as string]));
  // platform_staff_roles is not readable with the service role; RLS lets platform admins read it.
  const scopedResult = await sessionClient.from("platform_staff_roles").select("user_id, role_code, granted_at");
  const invitations = await sessionClient.from("platform_staff_invitations").select("id, email, status, created_at, expires_at, staff_role_label").order("created_at", { ascending: false }).limit(50);
  // Two-factor state of every staff account (202612140006); unknown before that migration.
  const twoFactor = await sessionClient.rpc("admin_staff_two_factor");
  const hasTwoFactor = new Map(((twoFactor.data ?? []) as { user_id: string; has_factor: boolean }[]).map((row) => [row.user_id, row.has_factor]));
  const scopedRoles = new Map((scopedResult.data ?? []).map((row) => [row.user_id as string, { code: row.role_code as string, grantedAt: row.granted_at as string }]));
  const staff: AuthUser[] = [];
  let usersUnavailable = false;
  let authPage = 1;
  for (;;) {
    const result = await adminClient.auth.admin.listUsers({ page: authPage, perPage: 1000 });
    if (result.error) { usersUnavailable = true; break; }
    staff.push(...result.data.users.filter((user) => user.app_metadata?.account_kind === "platform_admin" || adminRoles.has(user.id)));
    if (!result.data.nextPage || result.data.nextPage <= authPage) break;
    authPage = result.data.nextPage;
  }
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
  const pendingInvites = invitationRows.filter((row) => row.status === "pending" && Date.parse(row.expires_at) > Date.now()).length;
  const filterLinks = [["", "Tất cả"], ["active", "Đã cấp quyền"], ["pending", "Chưa cấp quyền"], ["suspended", "Đã khóa"]] as const;
  const filterHref = (value: string) => {
    const params = new URLSearchParams({ ...(search ? { q: search } : {}), ...(value ? { status: value } : {}) });
    return `/admin/admins${params.size ? `?${params}` : ""}`;
  };

  return (
    <div className="admin-content admin-staff-page">
      <header className="staff-head">
        <div>
          <span className="staff-kicker">Quản lý nền tảng · Nhân sự</span>
          <h1>Quản lý nhân viên</h1>
          <p>Mời nhân viên, theo dõi trạng thái tài khoản và vai trò của từng người.</p>
        </div>
        <div className="staff-head-actions">
          <Link className="staff-button is-ghost" href="/admin/roles">Vai trò &amp; phân quyền</Link>
          <a className="staff-button" href="#invite-admin">+ Mời nhân viên</a>
        </div>
      </header>
      <Toast message={message} variant={toastVariantForMessage(messageKey)} />
      {error && <p className="admin-error" role="alert">Không tải được danh sách quyền quản trị. Kiểm tra cấu hình Supabase.</p>}
      {usersUnavailable && <p className="admin-error" role="alert">Một số tài khoản không tải được thông tin đăng nhập hoặc trạng thái; kết quả lọc có thể chưa đầy đủ.</p>}
      {scopedResult.error && <p className="admin-error" role="alert">Chưa tải được vai trò của nhân viên. Kiểm tra migration 202612040004_platform_role_permissions.sql.</p>}

      <section className="staff-stats" aria-label="Thống kê nhân viên">
        <div><span className="staff-stat-icon" aria-hidden="true">♙</span><p>Tổng nhân viên<strong>{statsAvailable ? staff.length : "—"}</strong><small>Tài khoản nhân sự</small></p></div>
        <div><span className="staff-stat-icon is-green" aria-hidden="true">✓</span><p>Đã cấp quyền<strong>{statsAvailable ? permissionCount : "—"}</strong><small>Có vai trò hoặc toàn quyền</small></p></div>
        <div><span className="staff-stat-icon is-gold" aria-hidden="true">◷</span><p>Chưa cấp quyền<strong>{statsAvailable ? staff.length - permissionCount : "—"}</strong><small>{pendingInvites ? `${pendingInvites} lời mời đang chờ` : "Cần giao vai trò"}</small></p></div>
        <div><span className="staff-stat-icon is-red" aria-hidden="true">⊘</span><p>Đã khóa<strong>{statsAvailable ? lockedCount : "—"}</strong><small>Không đăng nhập được</small></p></div>
      </section>

      <div className="staff-top-grid">
        <section id="invite-admin" className="staff-card staff-invite-card">
          <div className="staff-card-head"><div><h2>Mời nhân viên qua email</h2><p>Dùng email riêng của nhân viên, không dùng email của tài khoản cửa hàng.</p></div></div>
          <InviteAdminForm />
          <ol className="staff-steps">
            <li><b>1</b><span><strong>Gửi lời mời</strong>Hiệu lực trong 7 ngày</span></li>
            <li><b>2</b><span><strong>Nhân viên chấp nhận</strong>Tự đặt mật khẩu qua email</span></li>
            <li><b>3</b><span><strong>Giao vai trò</strong>Trong hồ sơ nhân viên</span></li>
          </ol>
        </section>
        <section className="staff-card staff-invitations" aria-label="Lời mời gần đây">
          <div className="staff-card-head"><div><h2>Lời mời gần đây</h2><p>50 lời mời mới nhất.</p></div>{pendingInvites > 0 && <span className="staff-count">{pendingInvites} đang chờ</span>}</div>
          {invitations.error ? <p className="admin-error" role="alert">Chưa tải được lời mời. Hãy chạy các migration 202611180030 và 202611180031.</p>
            : invitationRows.length === 0 ? <div className="staff-empty is-small"><span aria-hidden="true">✉</span><b>Chưa có lời mời nào</b><p>Lời mời bạn gửi sẽ hiện ở đây.</p></div>
            : <ul className="staff-invitation-list">{invitationRows.map((invitation) => {
              const expired = invitation.status === "pending" && Date.parse(invitation.expires_at) <= Date.now();
              const state = expired ? "expired" : invitation.status;
              const label = ({ expired: "Đã hết hạn", pending: "Chờ chấp nhận", processing: "Đang xử lý", accepted: "Đã chấp nhận", revoked: "Đã hủy" } as Record<string, string>)[state] ?? invitation.status;
              return <li key={invitation.id}>
                <div className="staff-invitation-main"><strong>{invitation.email}</strong><small>{staffRoleLabels[invitation.staff_role_label] ?? "Chưa chọn vai trò"} · Hết hạn {dateVN(invitation.expires_at)}</small></div>
                <span className={`staff-pill is-${state}`}>{label}</span>
                {invitation.status === "pending" && <InvitationActions id={invitation.id} expired={expired} />}
              </li>;
            })}</ul>}
        </section>
      </div>

      <section className="staff-card staff-list-card">
        <div className="staff-card-head"><div><h2>Danh sách nhân viên</h2><p>Tài khoản nhân viên được quản lý tách biệt với tài khoản cửa hàng.</p></div><span className="staff-count">{filteredRows.length} / {staff.length} nhân viên</span></div>
        <div className="staff-toolbar">
          <form className="staff-search" method="get" role="search">
            {status && <input type="hidden" name="status" value={status} />}
            <span aria-hidden="true">⌕</span>
            <input type="search" name="q" maxLength={100} defaultValue={search} placeholder="Tìm theo tên, email hoặc số điện thoại..." aria-label="Tìm nhân viên" />
            <button type="submit">Tìm</button>
          </form>
          <nav className="staff-tabs" aria-label="Lọc theo trạng thái">
            {filterLinks.map(([value, label]) => <Link key={value} href={filterHref(value)} className={status === value ? "is-active" : ""} aria-current={status === value ? "page" : undefined}>{label}</Link>)}
          </nav>
          {(search || status) && <Link className="staff-clear" href="/admin/admins">Xóa lọc</Link>}
        </div>
        {error ? null : filteredRows.length ? <div className="staff-table" role="list">
          <div className="staff-table-head" aria-hidden="true"><span>Nhân viên</span><span>Vai trò</span><span>Trạng thái</span><span>Cấp quyền</span><span /></div>
          {filteredRows.map((user) => {
            const profile = profilesById.get(user.id);
            const email = user.email || user.phone || "Tài khoản không có email";
            const name = profile?.display_name || user.user_metadata?.display_name || user.user_metadata?.full_name || user.user_metadata?.name || email;
            const hasFullAccess = adminRoles.has(user.id);
            const scoped = scopedRoles.get(user.id);
            const grantedAt = adminRoles.get(user.id) ?? scoped?.grantedAt;
            const suspended = isSuspended(user.banned_until);
            const invitedRole = staffRoleLabels[String(user.app_metadata?.staff_role_label ?? "")];
            const roleClass = hasFullAccess ? "is-full" : scoped ? `is-${scoped.code.replace("_admin", "")}` : "is-none";
            const roleLabel = hasFullAccess ? "Admin toàn quyền" : scoped ? staffRoleLabels[scoped.code] ?? scoped.code : scopedResult.error ? "Chưa xác định" : "Chưa có vai trò";
            return (
              <article className="staff-row" role="listitem" key={user.id}>
                <div className="staff-person">
                  <AccountAvatar className="staff-avatar" initial={String(name).trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} />
                  <div><Link href={`/admin/admins/${user.id}`}>{name}</Link><small>{email}</small><small>{profile?.phone || user.phone || "Chưa có số điện thoại"}</small></div>
                </div>
                <div className="staff-cell" data-label="Vai trò"><span className={`staff-role ${roleClass}`}>{roleLabel}</span>{!hasFullAccess && !scoped && invitedRole && <small className="staff-hint">Mời với vai trò {invitedRole}</small>}</div>
                <div className="staff-cell" data-label="Trạng thái">
                  <span className={`staff-pill ${suspended ? "is-locked" : "is-accepted"}`}>{suspended ? "Đã khóa" : "Hoạt động"}</span>
                  {!user.email_confirmed_at && <span className="staff-pill is-processing">Email chưa xác minh</span>}
                  {!twoFactor.error && (hasFullAccess || scoped) && (hasTwoFactor.get(user.id)
                    ? <span className="staff-pill is-accepted" title="Đăng nhập bằng mật khẩu và mã 6 số">2 lớp: đã bật</span>
                    : <span className="staff-pill is-processing" title="Lần đăng nhập tới sẽ bắt thiết lập ứng dụng xác thực">2 lớp: chưa thiết lập</span>)}
                </div>
                <div className="staff-cell" data-label="Cấp quyền"><span className="staff-date">{grantedAt ? dateVN(grantedAt) : "—"}</span></div>
                <div className="staff-row-actions">
                  <Link href={`/admin/admins/${user.id}`}>{hasFullAccess ? "Chi tiết" : "Giao vai trò"} →</Link>
                  {hasFullAccess && <RevokeAdminForm userId={user.id} email={email} />}
                </div>
              </article>
            );
          })}
        </div> : <div className="staff-empty"><span aria-hidden="true">♜</span><b>{staff.length ? "Không tìm thấy nhân viên phù hợp" : "Chưa có nhân viên"}</b><p>{staff.length ? "Hãy thay đổi bộ lọc và thử lại." : "Gửi lời mời để thêm nhân viên."}</p></div>}
      </section>

      <p className="staff-footnote">Để tránh khóa mình khỏi hệ thống, bạn không thể tự thu hồi quyền của chính mình hoặc thu hồi quyền của quản trị viên cuối cùng.</p>
    </div>
  );
}
