import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import { assignStaffRole, updatePlatformAdminProfile } from "../actions";
import { platformPermissions, type PlatformPermission } from "@/lib/platform-permissions";
import RevokeAdminForm from "../revoke-admin-form";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "../../admin-list.css";
import AccountAvatar from "@/components/ui/account-avatar";
import { accountAvatarUrl } from "@/lib/avatar/url";
import Toast from "@/components/ui/toast";

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? dateFormat.format(new Date(value)) : "Chưa có dữ liệu"; }
function isSuspended(value: string | null | undefined) { return Boolean(value && Date.parse(value) > Date.now()); }

const back = <Link href="/admin/admins" className="ui-btn ui-btn-ghost ui-btn-sm ui-back"><SidebarIcon name="arrowLeft" />Danh sách nhân viên</Link>;
function failed(text: string) { return <main className="admin-content ui-page">{back}<p className="ui-alert ui-alert-danger" role="alert">{text}</p></main>; }

export default async function AdminStaffDetail({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [{ userId }, query, supabase] = await Promise.all([params, searchParams, createClient()]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) notFound();
  const actor = await requirePlatformAdminAccess(supabase);
  let admin: ReturnType<typeof createAdminClient>;
  try { admin = createAdminClient(); } catch { return failed("Chưa cấu hình quyền quản trị Supabase."); }
  const [role, userResult, profile, scopedRole, matrix] = await Promise.all([
    admin.from("platform_admins").select("user_id, created_at").eq("user_id", userId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("display_name, phone, avatar_path").eq("id", userId).maybeSingle(),
    // Not readable with the service role; RLS lets platform admins read it.
    supabase.from("platform_staff_roles").select("role_code, granted_at").eq("user_id", userId).maybeSingle(),
    supabase.rpc("platform_role_permission_matrix"),
  ]);
  if (role.error) return failed("Không kiểm tra được quyền nhân viên.");
  if (userResult.error || !userResult.data.user) return failed("Không tải được tài khoản nhân viên.");
  const user = userResult.data.user;
  const selectedRole = staffRoleLabels[String(user.app_metadata?.staff_role_label ?? "")];
  if (!role.data && user.app_metadata?.account_kind !== "platform_admin") notFound();
  const name = profile.data?.display_name || user.user_metadata?.display_name || user.email || "Quản trị viên";
  const locked = isSuspended(user.banned_until);
  const currentRole = scopedRole.data?.role_code ?? null;
  const rolePermissions = currentRole ? ((matrix.data ?? []) as { role_code: string; permissions: string[] }[]).find((r) => r.role_code === currentRole)?.permissions ?? [] : [];
  const messages: Record<string, string> = { updated: "Đã cập nhật hồ sơ nhân viên.", invalid: "Thông tin chưa hợp lệ.", failed: "Không cập nhật được hồ sơ. Hãy kiểm tra quyền và thử lại.",
    "role-assigned": "Đã lưu vai trò. Nhân viên thấy quyền mới ở lần tải trang tiếp theo.", "role-removed": "Đã gỡ vai trò: nhân viên không còn vào được khu quản trị.",
    "role-invalid": "Vai trò không hợp lệ hoặc tài khoản không phải tài khoản nhân viên.", "role-full-admin": "Tài khoản đang có quyền admin toàn nền tảng: thu hồi trước khi giao vai trò giới hạn.",
    "role-migration": "Cần chạy migration 202612040004_platform_role_permissions.sql trước.", "role-failed": "Chưa lưu được vai trò. Hãy thử lại." };
  return <main className="admin-content ui-page">
    {back}
    {query.message && messages[query.message] && <Toast message={messages[query.message]} variant={["updated", "role-assigned", "role-removed"].includes(query.message) ? "success" : "error"} />}
    <header className="ui-page-head">
      <div className="al-record al-avatar">
        <AccountAvatar className="ui-avatar" initial={String(name).charAt(0).toLocaleUpperCase("vi-VN")} url={accountAvatarUrl(profile.data?.avatar_path, user.user_metadata)} />
        <div><h1>{name}</h1><p className="ui-page-meta">{user.email ?? "Chưa có email"}{selectedRole ? `, mời với vai trò ${selectedRole}` : ""}</p></div>
      </div>
      <div className="ui-page-actions">
        <span className={`ui-badge ${locked ? "ui-badge-danger" : "ui-badge-success"}`}>{locked ? "Đã khóa" : "Hoạt động"}</span>
        {role.data && actor !== userId && <RevokeAdminForm userId={user.id} email={user.email ?? "Nhân viên này"} />}
      </div>
    </header>
    <div className="al-columns">
      <div>
        <section className="ui-card" id="vai-tro" aria-labelledby="role-title">
          <header className="ui-card-head"><div><h2 id="role-title">Vai trò và quyền</h2><p>{role.data ? "Quản trị viên nền tảng, toàn quyền." : currentRole ? `${staffRoleLabels[currentRole] ?? currentRole}, ${rolePermissions.length} quyền.` : scopedRole.error ? "Chưa xác định quyền." : "Chưa có vai trò, không vào được khu quản trị."}</p></div><Link href="/admin/roles">Bảng quyền các vai trò</Link></header>
          {role.data ? <p className="ui-note">Thu hồi quyền quản trị trước nếu muốn giao một vai trò giới hạn.</p>
            : <form className="al-form" action={assignStaffRole}>
              <input type="hidden" name="user_id" value={user.id} />
              <label className="ui-field">Vai trò<select className="ui-select" name="role" defaultValue={currentRole ?? ""}>
                <option value="">Không có vai trò (không vào được khu quản trị)</option>
                {Object.entries(staffRoleLabels).filter(([code]) => code !== "super_admin").map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select></label>
              <div className="al-form-actions"><button type="submit" className="ui-btn ui-btn-primary">Lưu vai trò</button></div>
            </form>}
          {!role.data && scopedRole.error && <p className="ui-alert ui-alert-danger" role="alert">Không tải được vai trò; kiểm tra migration.</p>}
          {!role.data && rolePermissions.length > 0 && <><h3 className="al-sub">Quyền hiện có</h3>
            <ul className="al-rows">{rolePermissions.map((p) => <li key={p}><div><b>{platformPermissions[p as PlatformPermission]?.label ?? p}</b><small>{platformPermissions[p as PlatformPermission]?.detail}</small></div></li>)}</ul></>}
        </section>
        <section id="account-settings" className="ui-card" aria-labelledby="staff-info-title">
          <header className="ui-card-head"><div><h2 id="staff-info-title">Thông tin nhân viên</h2><p>Thông tin liên hệ dùng trong hệ thống.</p></div></header>
          {profile.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được hồ sơ.</p> : <form className="al-form" action={updatePlatformAdminProfile}>
            <input type="hidden" name="user_id" value={user.id} />
            <div className="ui-form-grid">
              <label className="ui-field">Họ và tên<input className="ui-input" name="name" required minLength={2} maxLength={120} defaultValue={profile.data?.display_name || String(user.user_metadata?.display_name ?? "")} /></label>
              <label className="ui-field">Số điện thoại liên hệ<input className="ui-input" name="phone" type="tel" maxLength={30} defaultValue={profile.data?.phone ?? ""} /></label>
            </div>
            <div className="al-form-actions"><button className="ui-btn" type="submit">Lưu thay đổi</button></div>
          </form>}
        </section>
      </div>
      <div>
        <section className="ui-card" aria-labelledby="staff-login-title">
          <header className="ui-card-head"><div><h2 id="staff-login-title">Tài khoản và đăng nhập</h2><p>Trang này chưa hỗ trợ khóa và mở khóa nhân viên.</p></div></header>
          <dl className="al-fields">
            <div><dt>Trạng thái</dt><dd>{locked ? "Đã khóa" : "Chưa bị khóa"}</dd></div>
            <div><dt>Email</dt><dd>{user.email_confirmed_at ? "Đã xác minh" : "Chưa xác minh"}</dd></div>
            <div><dt>Đăng nhập gần nhất</dt><dd>{date(user.last_sign_in_at)}</dd></div>
            <div><dt>Ngày cấp quyền</dt><dd>{date(role.data?.created_at ?? scopedRole.data?.granted_at)}</dd></div>
            <div><dt>Ngày tạo tài khoản</dt><dd>{date(user.created_at)}</dd></div>
            <div><dt>Mã tài khoản</dt><dd>{user.id}</dd></div>
          </dl>
          <div className="al-form-actions al-copy">
            {user.email && <Link className="ui-btn ui-btn-sm" href={`/admin/security/login-log?q=${encodeURIComponent(user.email)}`}>Nhật ký đăng nhập</Link>}
            <Link className="ui-btn ui-btn-sm" href={`/admin/security/staff-activity?actor=${user.id}`}>Nhật ký thao tác</Link>
          </div>
        </section>
      </div>
    </div>
  </main>;
}
