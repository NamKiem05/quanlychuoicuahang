import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { platformPermissions, type PlatformPermission } from "@/lib/platform-permissions";
import Toast from "@/components/ui/toast";
import GrantAdminForm from "../admins/grant-admin-form";
import "../admin-list.css";
import "./roles.css";

export const metadata = { title: "Vai trò và phân quyền | Quản trị" };

const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  "admin-invalid-email": { text: "Email hoặc thao tác chưa hợp lệ.", variant: "error" },
  "admin-list-failed": { text: "Chưa tra cứu được nhân viên.", variant: "error" },
  "admin-user-not-found": { text: "Chưa tìm thấy nhân viên theo email.", variant: "error" },
  "admin-merchant-account-invalid": { text: "Email không thuộc tài khoản nhân viên quản trị riêng.", variant: "error" },
  "admin-already-admin": { text: "Nhân viên đã có quyền admin.", variant: "error" },
  "admin-grant-failed": { text: "Chưa cấp được quyền quản trị.", variant: "error" },
  "admin-granted": { text: "Đã cấp quyền admin toàn nền tảng.", variant: "success" },
  "remove-scoped-first": { text: "Nhân viên đang có vai trò giới hạn: gỡ vai trò trước khi cấp quyền admin toàn nền tảng.", variant: "error" },
};

/*
 * Roles and their permissions. The table comes from the database (platform_role_permission_matrix,
 * migration 202612040004), the same source the permission checks use. Roles are assigned on each
 * staff member's page.
 */
export default async function PlatformRolesPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformAdminAccess(supabase);
  const [catalog, matrix, staffRoles] = await Promise.all([
    supabase.from("platform_role_catalog").select("code, display_name, responsibilities").order("sort_order"),
    supabase.rpc("platform_role_permission_matrix"),
    supabase.from("platform_staff_roles").select("role_code"),
  ]);
  const permissionsByRole = new Map(((matrix.data ?? []) as { role_code: string; permissions: string[] }[]).map((r) => [r.role_code, new Set(r.permissions)]));
  const roles = (catalog.data ?? []).filter((r) => r.code !== "super_admin");
  const counts = new Map<string, number>();
  for (const r of staffRoles.data ?? []) counts.set(r.role_code, (counts.get(r.role_code) ?? 0) + 1);
  const message = query.message && Object.hasOwn(messages, query.message) ? messages[query.message] : undefined;
  const permissionKeys = Object.keys(platformPermissions) as PlatformPermission[];

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Vai trò và phân quyền</h1>
        <p className="ui-page-meta">Mỗi nhân viên có một vai trò; vai trò quyết định các trang và thao tác được dùng. Giao vai trò trong hồ sơ từng nhân viên.</p>
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/admins">Quản lý nhân viên</Link></div>
    </header>
    <Toast message={message?.text} variant={message?.variant} />

    <section className="ui-card" aria-labelledby="roles-matrix-title">
      <header className="ui-card-head"><div><h2 id="roles-matrix-title">Bảng quyền</h2><p>Quyền cố định theo vai trò và được kiểm tra lại ở máy chủ. Quản trị viên cấp cao có mọi quyền, kể cả quản lý nhân viên.</p></div></header>
      {matrix.error ? <p className="ui-alert ui-alert-danger" role="alert">{matrix.error.code === "PGRST202" ? "Cần chạy migration 202612040004_platform_role_permissions.sql để áp dụng quyền theo vai trò." : "Chưa tải được bảng quyền."}</p>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table roles-matrix">
          <thead><tr><th scope="col">Quyền</th>{roles.map((r) => <th scope="col" key={r.code}>{r.display_name}<small>{counts.get(r.code) ?? 0} nhân viên</small></th>)}</tr></thead>
          <tbody>{permissionKeys.map((key) => <tr key={key}>
            <td><b>{platformPermissions[key].label}</b><small>{platformPermissions[key].detail}</small></td>
            {roles.map((r) => <td key={r.code}>{permissionsByRole.get(r.code)?.has(key) ? <span className="roles-yes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" /></svg><span className="sr-only">Có</span></span> : <span className="sr-only">Không</span>}</td>)}
          </tr>)}
            <tr><td><b>Tổng quan, nhân viên và phân quyền</b><small>Dashboard tiền toàn nền tảng, xóa cửa hàng, giám sát bảo mật</small></td><td colSpan={roles.length} className="al-muted">Chỉ quản trị viên cấp cao</td></tr>
          </tbody>
        </table></div>}
    </section>

    <section className="ui-card" aria-labelledby="roles-grant-title">
      <header className="ui-card-head"><div><h2 id="roles-grant-title">Cấp quyền quản trị viên cấp cao</h2><p>Toàn quyền khu vực quản trị, kể cả quản lý nhân viên và tiền. Chỉ cấp cho người thật sự cần; nhân viên đang có vai trò giới hạn phải được gỡ vai trò trước.</p></div></header>
      <GrantAdminForm />
    </section>
  </main>;
}
