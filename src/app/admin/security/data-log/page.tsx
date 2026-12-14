import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { changeGroups, changeLines, operationLabels, tableLabels, type ChangeGroup } from "@/lib/security/data-change-labels";
import "../security.css";

export const metadata = { title: "Nhật ký thay đổi dữ liệu | Quản trị" };

const pageSize = 50;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const operationTone: Record<string, string> = { insert: "is-good", update: "is-current", delete: "is-critical" };

type Row = { id: number; occurred_at: string; table_name: string; operation: string; row_key: string; store_id: string | null; store_name: string | null; actor_id: string | null; actor_email: string | null; changes: Record<string, unknown>; total: number };

export default async function DataLogPage({ searchParams }: { searchParams: Promise<{ group?: string; store?: string; actor?: string; page?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const group: ChangeGroup = typeof query.group === "string" && Object.hasOwn(changeGroups, query.group) ? query.group as ChangeGroup : "";
  const store = typeof query.store === "string" && uuid.test(query.store) ? query.store : null;
  const actor = typeof query.actor === "string" && uuid.test(query.actor) ? query.actor : null;
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const { data, error } = await supabase.rpc("admin_data_changes", {
    p_group: group || null, p_store: store, p_actor: actor, p_offset: (page - 1) * pageSize, p_limit: pageSize,
  });
  const rows = (data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const href = (next: { group?: ChangeGroup; store?: string | null; actor?: string | null; page?: number }) => {
    const params = new URLSearchParams();
    const g = next.group ?? group;
    const s = next.store === undefined ? store : next.store;
    const a = next.actor === undefined ? actor : next.actor;
    if (g) params.set("group", g);
    if (s) params.set("store", s);
    if (a) params.set("actor", a);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/security/data-log${q ? `?${q}` : ""}`;
  };
  const storeName = store ? rows.find((row) => row.store_id === store)?.store_name ?? "cửa hàng đã chọn" : null;
  const actorName = actor ? rows.find((row) => row.actor_id === actor)?.actor_email ?? "người đã chọn" : null;

  return <main className="admin-content security-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / NHẬT KÝ THAY ĐỔI DỮ LIỆU</div>
        <h1 className="admin-page-title">Nhật ký thay đổi dữ liệu</h1>
        <p>Ai đã thêm, sửa, xóa dữ liệu quan trọng, lúc nào, giá trị trước và sau. Ghi trong database nên có cả thay đổi của chủ quán, nhân viên và hệ thống. Lưu 180 ngày.</p>
      </div>
      <Link className="security-secondary" href="/admin/security">Tổng quan bảo mật →</Link>
    </header>
    <section className="security-panel" aria-labelledby="data-log-title">
      <header><div><h2 id="data-log-title">Thay đổi</h2><p>{error ? "Không tải được nhật ký." : `${total.toLocaleString("vi-VN")} thay đổi${group || store || actor ? " phù hợp" : ""} · mới nhất trước.`}</p></div></header>
      <nav className="security-tabs" aria-label="Lọc theo loại dữ liệu">{(Object.keys(changeGroups) as ChangeGroup[]).map((key) =>
        <Link key={key || "all"} href={href({ group: key, page: 1 })} aria-current={group === key ? "true" : undefined}>{changeGroups[key]}</Link>)}</nav>
      {(storeName || actorName) && <p className="security-filter">
        Đang lọc{storeName && <> cửa hàng <b>{storeName}</b> <Link href={href({ store: null, page: 1 })}>Bỏ lọc</Link></>}
        {actorName && <> người thay đổi <b>{actorName}</b> <Link href={href({ actor: null, page: 1 })}>Bỏ lọc</Link></>}
      </p>}
      <p className="security-note">Số tài khoản ngân hàng chỉ giữ 4 số cuối; mật khẩu SMTP và mã QR bàn chỉ ghi là đã đổi. “Hệ thống” là thay đổi do máy chủ thực hiện (thanh toán tự động, tác vụ nền, thao tác admin qua khóa máy chủ).</p>
      {error ? <p className="security-note is-error" role="alert">Không tải được nhật ký. Cần chạy migration 202612140008_data_change_audit.sql.</p>
        : rows.length === 0 ? <p className="security-empty">Chưa có thay đổi nào{group || store || actor ? " phù hợp" : ""}.</p>
          : <div className="security-table-wrap"><table className="security-table security-changes">
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Dữ liệu</th><th scope="col">Cửa hàng</th><th scope="col">Người thay đổi</th><th scope="col">Thay đổi</th></tr></thead>
            <tbody>{rows.map((row) => {
              const lines = changeLines(row.operation, row.changes);
              return <tr key={row.id}>
                <td><time dateTime={row.occurred_at}>{clock.format(new Date(row.occurred_at))}</time></td>
                <td><span className={`security-pill ${operationTone[row.operation] ?? ""}`}>{operationLabels[row.operation] ?? row.operation}</span><small>{tableLabels[row.table_name] ?? row.table_name}</small></td>
                <td>{row.store_id ? <Link href={href({ store: row.store_id, page: 1 })}>{row.store_name ?? "Cửa hàng đã xóa"}</Link> : "—"}</td>
                <td>{row.actor_id ? <><Link href={href({ actor: row.actor_id, page: 1 })}>{row.actor_email ?? "Tài khoản đã xóa"}</Link><small><Link href={`/admin/accounts/${row.actor_id}`}>Xem tài khoản</Link></small></> : <span className="security-system">Hệ thống</span>}</td>
                <td><ul className="security-change-lines">{lines.slice(0, 8).map((line, index) => <li key={`${index}-${line.label}`}>
                  <span>{line.label}</span>{line.from !== null ? <><del>{line.from}</del><i aria-hidden="true">→</i><ins>{line.to}</ins></> : <b>{line.to}</b>}
                </li>)}{lines.length > 8 && <li className="security-change-more">và {lines.length - 8} mục khác</li>}</ul></td>
              </tr>;
            })}</tbody>
          </table></div>}
      {(page > 1 || page * pageSize < total) && <nav className="security-pagination" aria-label="Phân trang nhật ký">
        <span>Trang {page}</span>
        <div>{page > 1 && <Link href={href({ page: page - 1 })}>← Mới hơn</Link>}{page * pageSize < total && <Link href={href({ page: page + 1 })}>Cũ hơn →</Link>}</div>
      </nav>}
    </section>
  </main>;
}
