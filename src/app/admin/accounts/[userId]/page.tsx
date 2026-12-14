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
import "../account-detail.css";

const formatDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? formatDate.format(new Date(value)) : "Chưa có dữ liệu"; }
function suspended(value: string | null | undefined) { return Boolean(value && Date.parse(value) > Date.now()); }

type Membership = { role: string; created_at: string; stores: { id: string; name: string; slug: string; status: string } | null };
type AuditRow = { id: string; action: string; actor_email: string | null; occurred_at: string };

const roleLabels: Record<string, string> = { owner: "Chủ cửa hàng", staff: "Nhân viên" };
const storeStatusLabels: Record<string, string> = { draft: "Chờ duyệt", active: "Đang hoạt động", paused: "Tạm dừng", suspended: "Đã khóa" };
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
  try { admin = createAdminClient(); } catch { return <main className="admin-content"><p className="admin-error">Chưa cấu hình quyền quản trị Supabase.</p></main>; }
  const [adminRole, userResult, profileResult, membershipsResult, auditResult] = await Promise.all([
    admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("display_name, phone, avatar_path").eq("id", userId).maybeSingle(),
    admin.from("store_members").select("role, created_at, stores(id, name, slug, status)").eq("user_id", userId).order("created_at").overrideTypes<Membership[], { merge: false }>(),
    admin.from("admin_account_audit").select("id, action, actor_email, occurred_at").eq("target_user_id", userId).order("occurred_at", { ascending: false }).limit(20).overrideTypes<AuditRow[], { merge: false }>(),
  ]);
  if (adminRole.error) return <main className="admin-content"><p className="admin-error">Không xác minh được loại tài khoản.</p></main>;
  if (userResult.error || !userResult.data.user) return <main className="admin-content"><p className="admin-error">Không tải được tài khoản.</p><Link href="/admin/accounts">← Danh sách tài khoản</Link></main>;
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

  return <main className="admin-content account-detail">
    <Link className="account-detail-back" href="/admin/accounts">← Danh sách tài khoản</Link>
    <Toast message={message?.text} variant={message?.variant} />
    <header className="account-detail-hero">
      <AccountAvatar className={`account-detail-avatar${locked ? " is-suspended" : ""}`} initial={name.charAt(0).toLocaleUpperCase("vi-VN")} url={accountAvatarUrl(profile?.avatar_path, user.user_metadata)} />
      <div className="account-detail-identity">
        <span>HỒ SƠ TÀI KHOẢN</span>
        <h1>{name}</h1>
        <p>{user.email || "Chưa có email"}</p>
        <div className="account-detail-badges">
          <span className={`account-detail-status ${locked ? "is-suspended" : "is-active"}`}>{locked ? "Đã khóa" : "Hoạt động"}</span>
          {roles.length ? roles.map((role) => <span className={`account-detail-role is-${role}`} key={role}>{roleLabels[role] ?? role}</span>) : <span className="account-detail-role">Người mua</span>}
          {user.email && !user.email_confirmed_at && <span className="account-detail-role is-warning">Chưa xác minh email</span>}
        </div>
      </div>
      {canManage && <AccountDetailActions userId={user.id} name={name} suspended={locked} twoFactor={twoFactor} />}
    </header>

    <div className="account-detail-grid">
      <div className="account-detail-side">
        <section className="account-detail-card"><h2>Thông tin tài khoản</h2><p>Chỉnh sửa hồ sơ liên hệ trên nền tảng.</p>
          {profileResult.error ? <p className="admin-error">Không tải được hồ sơ.</p> : (canManage ? <form className="dashboard-form account-detail-form" action={updateAccountProfile}><input type="hidden" name="user_id" value={user.id} /><label>Họ và tên<input name="name" defaultValue={profileName ?? ""} required minLength={2} maxLength={120} /></label><label>Số điện thoại liên hệ<input name="phone" type="tel" defaultValue={profile?.phone ?? ""} maxLength={30} /></label><button className="secondary-submit" type="submit">Lưu thông tin</button></form> : <dl className="account-detail-fields"><div><dt>Họ và tên</dt><dd>{profileName || "—"}</dd></div><div><dt>Số điện thoại liên hệ</dt><dd>{profile?.phone || "—"}</dd></div></dl>)}
          <dl className="account-detail-fields">
            <div><dt>Mã tài khoản</dt><dd>{user.id}</dd></div>
            <div><dt>Ngày tạo</dt><dd>{date(user.created_at)}</dd></div>
            <div><dt>Đăng nhập gần nhất</dt><dd>{user.last_sign_in_at ? date(user.last_sign_in_at) : "Chưa đăng nhập"}</dd></div>
          </dl>
        </section>
        <section className="account-detail-card"><h2>Xác minh liên hệ</h2><p>Trạng thái do Supabase Auth ghi nhận. Số điện thoại liên hệ trong hồ sơ không đồng nghĩa với số đã xác minh.</p>
          <dl className="account-detail-fields">
            <div><dt>Email</dt><dd>{user.email || "Chưa có"} · {user.email ? (user.email_confirmed_at ? "Đã xác minh" : "Chưa xác minh") : "—"}</dd></div>
            <div><dt>Xác thực hai lớp</dt><dd>{twoFactor ? "Đang bật (ứng dụng xác thực)" : "Chưa bật"}</dd></div>
            <div><dt>Số điện thoại Auth</dt><dd>{user.phone || "Chưa đăng ký"}{user.phone ? ` · ${user.phone_confirmed_at ? "Đã xác minh" : "Chưa xác minh"}` : ""}</dd></div>
          </dl>
          {canManage && <ChangeEmailForm userId={user.id} name={name} currentEmail={user.email ?? null} />}
        </section>
      </div>

      <div className="account-detail-side">
        <section className="account-detail-card"><h2>Cửa hàng</h2><p>Cửa hàng tài khoản sở hữu hoặc làm nhân viên.</p>
          {membershipsResult.error ? <p className="admin-error">Không tải được danh sách cửa hàng.</p> : memberships.length ? <ul className="account-detail-stores">
            {memberships.map((membership) => membership.stores && <li key={membership.stores.id}>
              <div><Link href={`/admin/stores/${membership.stores.id}`}>{membership.stores.name}</Link><small>/{membership.stores.slug} · {storeStatusLabels[membership.stores.status] ?? membership.stores.status}</small></div>
              <span className={`account-detail-role is-${membership.role}`}>{roleLabels[membership.role] ?? membership.role}</span>
            </li>)}
          </ul> : <p className="account-detail-empty">Chưa thuộc cửa hàng nào.</p>}
        </section>

        <section className="account-detail-card"><h2>Lịch sử quản trị</h2><p>Các thao tác của quản trị viên trên tài khoản này (20 thao tác gần nhất).</p>
          {auditMissing ? <p className="account-detail-empty">Chưa có bảng nhật ký. Hãy chạy migration 202612040001_admin_account_audit.sql.</p>
            : auditResult.error ? <p className="admin-error">Không tải được lịch sử quản trị.</p>
            : auditResult.data?.length ? <ol className="account-detail-audit">
              {auditResult.data.map((row) => <li key={row.id}>
                <b>{auditLabels[row.action] ?? row.action}</b>
                <small>{date(row.occurred_at)} · {row.actor_email ?? "Quản trị viên"}</small>
              </li>)}
            </ol> : <p className="account-detail-empty">Chưa có thao tác nào được ghi nhận.</p>}
        </section>
      </div>
    </div>
  </main>;
}
