import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { staffRoleLabels, type StaffRole } from "@/lib/store-permissions";

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const day = (value: string | null) => value ? dateFormat.format(new Date(value)) : "—";
const roleLabel = (role: string, staffRole: string | null) => role === "owner" ? "Chủ quán" : staffRoleLabels[staffRole as StaffRole] ?? "Nhân viên";

type Member = { user_id: string; role: string; staff_role: string | null; created_at: string };
type Invitation = { id: string; email: string; staff_role: string | null; created_at: string; expires_at: string };

/**
 * Read-only list of who belongs to a store and who has been invited, for answering support calls
 * ("my cashier cannot sign in"). Admins cannot add, change or remove members here: only the owner can.
 */
export default async function StoreStaff({ storeId }: { storeId: string }) {
  const admin = createAdminClient();
  const [members, invitations] = await Promise.all([
    admin.from("store_members").select("user_id, role, staff_role, created_at").eq("store_id", storeId).order("role").order("created_at").limit(200),
    admin.from("store_staff_invitations").select("id, email, staff_role, created_at, expires_at").eq("store_id", storeId).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50),
  ]);
  const rows = (members.data ?? []) as Member[];
  const ids = rows.map((row) => row.user_id);
  const [profiles, users] = await Promise.all([
    ids.length ? admin.from("profiles").select("id, display_name, phone").in("id", ids) : Promise.resolve({ data: [], error: null }),
    Promise.all(ids.map(async (id) => {
      try { return (await admin.auth.admin.getUserById(id)).data.user; } catch { return null; }
    })),
  ]);
  const profileById = new Map(((profiles.data ?? []) as { id: string; display_name: string | null; phone: string | null }[]).map((profile) => [profile.id, profile]));
  const userById = new Map(users.filter((user) => user !== null).map((user) => [user.id, user]));
  const pending = (invitations.data ?? []) as Invitation[];
  const staffCount = rows.filter((row) => row.role !== "owner").length;

  return <section className="ui-card" aria-labelledby="store-staff-title">
    <div className="ui-card-head">
      <div><h2 id="store-staff-title">Nhân viên</h2><p>Chỉ xem. Thêm, đổi vai trò hoặc gỡ nhân viên do chủ quán làm trong trang quản lý quán.</p></div>
      {rows.length > 0 && <span>{rows.length - staffCount} chủ quán, {staffCount} nhân viên</span>}
    </div>
    {members.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách thành viên.</p> : rows.length === 0 ? <p className="ui-note">Chưa có thành viên.</p>
      : <div className="ui-table-wrap al-wrap"><table className="ui-table">
        <thead><tr><th scope="col">Tên</th><th scope="col">Vai trò</th><th scope="col">Email</th><th scope="col">Số điện thoại</th><th scope="col">Tham gia</th><th scope="col"><span className="sr-only">Tài khoản</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const profile = profileById.get(row.user_id);
          const user = userById.get(row.user_id);
          const name = profile?.display_name || user?.email?.split("@")[0] || "Chưa đặt tên";
          return <tr key={row.user_id}>
            <td><b>{name}</b></td>
            <td><span className={`ui-badge${row.role === "owner" ? " ui-badge-info" : ""}`}>{roleLabel(row.role, row.staff_role)}</span></td>
            <td>{user?.email ?? "—"}</td>
            <td>{profile?.phone || user?.phone || "—"}</td>
            <td className="al-nowrap">{day(row.created_at)}</td>
            <td className="al-end"><Link className="ui-link" href={`/admin/accounts/${row.user_id}`}>Xem tài khoản</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
    <h3 className="al-sub">Lời mời đang chờ</h3>
    {invitations.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được lời mời.</p> : pending.length
      ? <ul className="al-rows">{pending.map((invite) => <li key={invite.id}>
        <div><b>{invite.email}</b><small>Gửi {day(invite.created_at)}, hết hạn {day(invite.expires_at)}</small></div>
        <div><span className="ui-badge">{roleLabel("staff", invite.staff_role)}</span></div>
      </li>)}</ul>
      : <p className="ui-note">Không có lời mời nào đang chờ.</p>}
  </section>;
}
