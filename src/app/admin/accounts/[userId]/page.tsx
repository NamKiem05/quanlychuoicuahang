import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Toast from "@/components/ui/toast";
import AccountAvatar from "@/components/ui/account-avatar";
import { accountAvatarUrl } from "@/lib/avatar/url";
import { accountDisplayName, socialProfileName } from "@/lib/auth/social-name";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { updateAccountProfile } from "../actions";
import { accountMessages } from "../messages";
import AccountDetailActions from "./detail-actions";
import ChangeEmailForm from "./change-email-form";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StoreBadge from "../../stores/store-badge";
import "../../admin-list.css";

const formatDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? formatDate.format(new Date(value)) : "Chưa có dữ liệu"; }
function suspended(value: string | null | undefined) { return Boolean(value && Date.parse(value) > Date.now()); }

type Membership = { role: string; created_at: string; stores: { id: string; name: string; slug: string; status: string } | null };
type AuditRow = { id: string; action: string; actor_email: string | null; occurred_at: string };

const roleLabels: Record<string, string> = { owner: "Chủ cửa hàng", staff: "Nhân viên" };
const auditLabels: Record<string, string> = {
  created: "Tạo tài khoản",
  profile_updated: "Cập nhật hồ sơ",
  suspended: "Khóa tài khoản",
  reactivated: "Mở khóa tài khoản",
  mfa_removed: "Gỡ xác thực hai lớp",
  email_changed: "Đổi email đăng nhập",
};

export default async function AccountDetail({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [{ userId }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) notFound();
  const session = await createClient();
  await requirePlatformPermission(session, "accounts.view");
  const canManage = hasPermission(await myPlatformPermissions(session), "accounts.manage");
  let admin: ReturnType<typeof createAdminClient>;
  try { admin = createAdminClient(); } catch { return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Chưa cấu hình quyền quản trị Supabase.</p></main>; }
  const [adminRole, userResult, profileResult, membershipsResult, auditResult] = await Promise.all([
    admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("display_name, phone, avatar_path").eq("id", userId).maybeSingle(),
    admin.from("store_members").select("role, created_at, stores(id, name, slug, status)").eq("user_id", userId).order("created_at").overrideTypes<Membership[], { merge: false }>(),
    admin.from("admin_account_audit").select("id, action, actor_email, occurred_at").eq("target_user_id", userId).order("occurred_at", { ascending: false }).limit(20).overrideTypes<AuditRow[], { merge: false }>(),
  ]);
  if (adminRole.error) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không xác minh được loại tài khoản.</p></main>;
  if (userResult.error || !userResult.data.user) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không tải được tài khoản.</p><Link className="ui-link" href="/admin/accounts">Về danh sách tài khoản</Link></main>;
  const user = userResult.data.user;
  // Platform admins and staff accounts are managed under Quản trị viên, as on the list.
  if (adminRole.data || user.app_metadata?.account_kind === "platform_admin") notFound();

  const locked = suspended(user.banned_until);
  const twoFactor = (user.factors ?? []).some((factor) => factor.status === "verified");
  const profile = profileResult.data;
  const socialName = socialProfileName(user.user_metadata, user.app_metadata.providers);
  const profileName = accountDisplayName(profile?.display_name, user.email, socialName);
  const name = profileName || String(user.user_metadata?.display_name ?? "") || user.email || "Tài khoản";
  const memberships = (membershipsResult.data ?? []).filter((membership) => membership.stores);
  const roles = [...new Set(memberships.map((membership) => membership.role))];
  const message = query.message && Object.hasOwn(accountMessages, query.message) ? accountMessages[query.message] : undefined;
  const auditMissing = auditResult.error && ["42P01", "PGRST205"].includes(auditResult.error.code);

  return <main className="admin-content ui-page">
    <Toast message={message?.text} variant={message?.variant} />
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/accounts"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
    <header className="ui-page-head">
      <div className="al-record">
        <span className="al-avatar"><AccountAvatar className="ui-avatar" initial={name.charAt(0).toLocaleUpperCase("vi-VN")} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} /></span>
        <div>
          <h1>{name}</h1>
          <p className="ui-page-meta">{user.email || "Chưa có email"}
            <span className="al-badges">
              <span className={`ui-badge ${locked ? "ui-badge-danger" : "ui-badge-success"}`}>{locked ? "Đã khóa" : "Hoạt động"}</span>
              {roles.length ? roles.map((role) => <span className={`ui-badge${role === "owner" ? " ui-badge-info" : ""}`} key={role}>{roleLabels[role] ?? role}</span>) : <span className="ui-badge">Người mua</span>}
              {user.email && !user.email_confirmed_at && <span className="ui-badge ui-badge-warning">Chưa xác minh email</span>}
            </span>
          </p>
        </div>
      </div>
      {canManage && <AccountDetailActions userId={user.id} name={name} suspended={locked} twoFactor={twoFactor} />}
    </header>

    <div className="al-columns">
      <div>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Hồ sơ liên hệ</h2><p>Tên và số điện thoại hiển thị trên nền tảng.</p></div></div>
          {profileResult.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được hồ sơ.</p> : canManage ? <form className="al-form" action={updateAccountProfile}>
            <input type="hidden" name="user_id" value={user.id} />
            <div className="ui-form-grid">
              <label className="ui-field"><span className="ui-required">Họ và tên</span><input className="ui-input" name="name" defaultValue={profileName ?? ""} required minLength={2} maxLength={120} /></label>
              <label className="ui-field">Số điện thoại liên hệ<input className="ui-input" name="phone" type="tel" defaultValue={profile?.phone ?? ""} maxLength={30} /></label>
            </div>
            <div className="al-form-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu thông tin</button></div>
          </form> : <dl className="al-fields"><div><dt>Họ và tên</dt><dd>{profileName || "—"}</dd></div><div><dt>Số điện thoại liên hệ</dt><dd>{profile?.phone || "—"}</dd></div></dl>}
        </section>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Đăng nhập và xác minh</h2><p>Trạng thái do Supabase Auth ghi nhận. Số điện thoại liên hệ trong hồ sơ không đồng nghĩa với số đã xác minh.</p></div></div>
          <dl className="al-fields">
            <div><dt>Email</dt><dd>{user.email ? `${user.email} (${user.email_confirmed_at ? "đã xác minh" : "chưa xác minh"})` : "Chưa có"}</dd></div>
            <div><dt>Số điện thoại Auth</dt><dd>{user.phone ? `${user.phone} (${user.phone_confirmed_at ? "đã xác minh" : "chưa xác minh"})` : "Chưa đăng ký"}</dd></div>
            <div><dt>Xác thực hai lớp</dt><dd>{twoFactor ? "Đang bật (ứng dụng xác thực)" : "Chưa bật"}</dd></div>
            <div><dt>Đăng nhập gần nhất</dt><dd>{user.last_sign_in_at ? date(user.last_sign_in_at) : "Chưa đăng nhập"}</dd></div>
            <div><dt>Ngày tạo</dt><dd>{date(user.created_at)}</dd></div>
            <div><dt>Mã tài khoản</dt><dd>{user.id}</dd></div>
          </dl>
          {canManage && <ChangeEmailForm userId={user.id} name={name} currentEmail={user.email ?? null} />}
        </section>
      </div>

      <div>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Cửa hàng</h2><p>Cửa hàng tài khoản sở hữu hoặc làm nhân viên.</p></div></div>
          {membershipsResult.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách cửa hàng.</p> : memberships.length ? <ul className="al-rows">
            {memberships.map((membership) => membership.stores && <li key={membership.stores.id}>
              <div><Link className="ui-link" href={`/admin/stores/${membership.stores.id}`}>{membership.stores.name}</Link><small>/{membership.stores.slug}, {(roleLabels[membership.role] ?? membership.role).toLocaleLowerCase("vi-VN")}</small></div>
              <div><StoreBadge status={membership.stores.status} /></div>
            </li>)}
          </ul> : <p className="ui-note">Chưa thuộc cửa hàng nào.</p>}
        </section>

        <section className="ui-card"><div className="ui-card-head"><div><h2>Lịch sử quản trị</h2><p>20 thao tác gần nhất của quản trị viên trên tài khoản này.</p></div></div>
          {auditMissing ? <p className="ui-note">Chưa có bảng nhật ký. Hãy chạy migration 202612040001_admin_account_audit.sql.</p>
            : auditResult.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được lịch sử quản trị.</p>
            : auditResult.data?.length ? <ol className="al-rows">
              {auditResult.data.map((row) => <li key={row.id}><div><b>{auditLabels[row.action] ?? row.action}</b><small>{date(row.occurred_at)}, {row.actor_email ?? "Quản trị viên"}</small></div></li>)}
            </ol> : <p className="ui-note">Chưa có thao tác nào được ghi nhận.</p>}
        </section>
      </div>
    </div>
  </main>;
}
