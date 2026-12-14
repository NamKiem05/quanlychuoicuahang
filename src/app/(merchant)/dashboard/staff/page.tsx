import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { getMerchantContext } from "../data";
import { CancelInvite, ChangeStaffRole, InviteStaff, RemoveStaff, ResendInvite } from "./staff-forms";
import "./staff.css";
import {saveThemeStaffPermissions} from "../themes/actions";
import { featureEnabled } from "@/lib/mvp-features";
import {themePermissionLabels} from "@/lib/store-theme-menu";
import { isStaffRole, staffRoleLabels } from "@/lib/store-permissions";
import AccountAvatar from "@/components/ui/account-avatar";
import { uploadedAvatarUrl } from "@/lib/avatar/url";

type Member = { user_id: string; role: string; joined_at: string; email: string | null; display_name: string | null; avatar_path: string | null };
type Invitation = { id: string; email: string; created_at: string; expires_at: string; staff_role?: string };
const roleLabel = (value: unknown) => isStaffRole(value) ? staffRoleLabels[value] : "Nhân viên";
const messages: Record<string, string> = {
  "theme-permissions-saved": "Đã cập nhật quyền quản lý giao diện.",
  removed: "Đã gỡ nhân viên khỏi cửa hàng.",
  "role-updated": "Đã đổi vai trò nhân viên. Quyền mới áp dụng từ lần tải trang tiếp theo của họ.",
  cancelled: "Đã hủy lời mời.",
  failed: "Chưa thực hiện được thao tác. Hãy thử lại.",
};

export default async function StoreStaffPage({ searchParams }: { searchParams: Promise<{ message?: string; q?: string }> }) {
  const [{ supabase, store, membership, userId }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store) redirect("/dashboard");
  if (membership?.role !== "owner") return <main className="admin-content store-staff-page"><h1>Quản lý nhân viên</h1><p className="store-staff-error">Chỉ chủ cửa hàng được quản lý nhân viên.</p></main>;
  const [themeGrants, roleResult] = await Promise.all([
    supabase.from("store_theme_staff_permissions").select("user_id,permissions").eq("store_id",store.id),
    supabase.from("store_members").select("user_id, staff_role").eq("store_id", store.id).eq("role", "staff"),
  ]);
  // Staff roles exist from migration 202612060001; before it the column is missing and every staff member is a manager.
  const rolesEnabled = !roleResult.error;
  const staffRoleOf = new Map((roleResult.data ?? []).map((row) => [row.user_id as string, row.staff_role as unknown]));
  const members: Member[] = [], invitations: Invitation[] = [];
  let loadError = false;
  for (let offset = 0; ; offset += 1000) {
    const result = await supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(offset, offset + 999);
    if (result.error) { loadError = true; break; }
    members.push(...result.data as Member[]);
    if (result.data.length < 1000) break;
  }
  for (let offset = 0; ; offset += 1000) {
    const result = await supabase.from("store_staff_invitations").select(rolesEnabled ? "id, email, created_at, expires_at, staff_role" : "id, email, created_at, expires_at").eq("store_id", store.id).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
    if (result.error) { loadError = true; break; }
    invitations.push(...result.data as unknown as Invitation[]);
    if (result.data.length < 1000) break;
  }
  const search = (query.q ?? "").trim().slice(0, 100).toLocaleLowerCase("vi-VN");
  const filtered = members.filter((member) => `${member.display_name ?? ""} ${member.email ?? ""}`.toLocaleLowerCase("vi-VN").includes(search));
  const staffCount = members.filter((member) => member.role === "staff").length;
  const date = (value: string) => new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

  return <main className="admin-content store-staff-page">
    <header className="store-staff-header">
      <div className="dashboard-kicker">QUẢN LÝ CỬA HÀNG / NHÂN SỰ</div>
      <h1>Quản lý nhân viên</h1>
    </header>
    <Toast message={query.message ? messages[query.message] : undefined} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

    {loadError ? <p className="store-staff-error" role="alert">Chưa tải được dữ liệu. Hãy kiểm tra migration 202611180027_store_staff_invitations.sql và quyền truy cập.</p> : <>
      <section className="store-staff-stats" aria-label="Tổng quan nhân sự">
        <article><span className="store-staff-stat-icon" data-tone="blue" aria-hidden="true"><Icon name="team" /></span><div><span>Tổng thành viên</span><b>{members.length}</b><small>Bao gồm chủ cửa hàng</small></div></article>
        <article><span className="store-staff-stat-icon" data-tone="green" aria-hidden="true"><Icon name="user" /></span><div><span>Nhân viên</span><b>{staffCount}</b><small>Đã tham gia cửa hàng</small></div></article>
        <article><span className="store-staff-stat-icon" data-tone="amber" aria-hidden="true"><Icon name="mail" /></span><div><span>Lời mời chờ</span><b>{invitations.length}</b><small>Còn hiệu lực</small></div></article>
      </section>

      <section className="store-staff-card">
        <div className="store-staff-card-heading"><div><h2>Mời nhân viên</h2><p>Tạo lời mời qua email cho người đã có hoặc sẽ đăng ký tài khoản GrowDesk.</p></div></div>
        <InviteStaff rolesEnabled={rolesEnabled} />
        {!rolesEnabled && <p className="store-staff-warning">Chưa chọn được vai trò (quản lý, thu ngân, phục vụ, bếp, giao hàng): cơ sở dữ liệu cần chạy migration 202612060001_store_staff_roles.sql. Hiện mọi nhân viên có quyền như quản lý.</p>}
        <p className="store-staff-note">Lời mời có hiệu lực 7 ngày. Nhân viên đăng nhập bằng đúng email đã xác minh rồi mở <Link href="/staff-invitations">Lời mời cửa hàng</Link> để chấp nhận. Cần cấu hình email ứng dụng và địa chỉ website công khai.</p>
      </section>

      <section className="store-staff-card">
        <div className="store-staff-card-heading"><div><h2>Thành viên cửa hàng</h2><p>Tài khoản có quyền truy cập cửa hàng này.</p></div><span className="store-staff-count">{filtered.length} / {members.length}</span></div>
        <form className="store-staff-search" method="get">
          <label><span className="sr-only">Tìm nhân viên</span><Icon name="search" /><input name="q" type="search" defaultValue={search} maxLength={100} placeholder="Tìm theo tên hoặc email" /></label>
          <button type="submit">Tìm kiếm</button>
          {search && <Link href="/dashboard/staff">Xóa lọc</Link>}
        </form>
        <div className="store-staff-list">
          {filtered.map((member) => {
            const name = member.display_name || member.email || "Tài khoản";
            const owner = member.role === "owner";
            const staffRole = staffRoleOf.get(member.user_id);
            return <article key={member.user_id} data-owner={owner || undefined}>
              <AccountAvatar className="store-staff-avatar" initial={name.charAt(0).toLocaleUpperCase("vi-VN")} url={uploadedAvatarUrl(member.avatar_path)} />
              <div className="store-staff-person">
                <b>{name}{member.user_id === userId && <em>Bạn</em>}</b>
                <small>{member.email ?? "Không có email"} · Tham gia {date(member.joined_at)}</small>
              </div>
              {owner || !rolesEnabled
                ? <span className="store-staff-role" data-role={owner ? "owner" : undefined}>{owner ? "Chủ cửa hàng" : roleLabel(staffRole)}</span>
                : <ChangeStaffRole userId={member.user_id} name={name} current={isStaffRole(staffRole) ? staffRole : "manager"} />}
              {!owner && <div className="store-staff-actions">
                <RemoveStaff userId={member.user_id} name={name} />
              </div>}
              {!owner && featureEnabled("themeStudio") && <details className="store-staff-theme"><summary>Quyền giao diện</summary>{themeGrants.error ? <p>Chưa tải được quyền giao diện.</p> : <form action={saveThemeStaffPermissions}><input type="hidden" name="store" value={store.id}/><input type="hidden" name="member" value={member.user_id}/>{Object.entries(themePermissionLabels).map(([key,label]) => <label key={key}><input name="permission" type="checkbox" value={key} defaultChecked={themeGrants.data?.find(g => g.user_id === member.user_id)?.permissions?.includes(key) ?? false}/>{label}</label>)}<button>Lưu quyền</button></form>}</details>}
            </article>;
          })}
          {!filtered.length && <p className="store-staff-empty">Không tìm thấy thành viên phù hợp.</p>}
        </div>
      </section>

      <section className="store-staff-card">
        <div className="store-staff-card-heading"><div><h2>Lời mời đang chờ</h2><p>Lời mời chưa được chấp nhận và còn hiệu lực.</p></div><span className="store-staff-count">{invitations.length} lời mời</span></div>
        <div className="store-staff-list">
          {invitations.map((invite) => <article key={invite.id}>
            <span className="store-staff-avatar" data-tone="pending" aria-hidden="true"><Icon name="mail" /></span>
            <div className="store-staff-person">
              <b>{invite.email}</b>
              <small>Hết hạn {new Date(invite.expires_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}</small>
            </div>
            <span className="store-staff-role" data-role="pending">Chờ chấp nhận{rolesEnabled ? ` · ${roleLabel(invite.staff_role)}` : ""}</span>
            <div className="store-staff-actions">
              <ResendInvite id={invite.id} />
              <CancelInvite id={invite.id} email={invite.email} />
            </div>
          </article>)}
          {!invitations.length && <p className="store-staff-empty">Không có lời mời đang chờ.</p>}
        </div>
      </section>
    </>}
  </main>;
}

/** Line icons of this page (stroke follows the text colour). */
function Icon({ name }: { name: "team" | "user" | "mail" | "search" }) {
  const paths: Record<typeof name, string> = {
    team: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M16 3.5a4 4 0 0 1 0 7 M18 14a6 6 0 0 1 4 7",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
    mail: "M3 7l9 6 9-6 M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
    search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
