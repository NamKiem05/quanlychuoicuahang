import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { legalAdminBase, legalDateTime } from "@/lib/legal/admin";
import { listLegalAcceptances } from "@/lib/legal/documents";
import { readAcceptanceFilters, acceptanceQuery, type AcceptanceSearchParams } from "@/lib/legal/acceptance-filters";
import Pager from "@/components/ui/pager";
import SidebarIcon from "@/components/ui/sidebar-icon";
import LegalAdminHeader from "../legal-admin-header";
import "../../admin-list.css";
import "../legal-admin.css";

export const metadata = { title: "Lịch sử chấp thuận | Pháp lý | Quản trị" };

const pageSize = 50;
const methodLabels = { signup_form: "Form đăng ký", acceptance_page: "Trang chấp thuận" } as const;

export default async function LegalAcceptancesPage({ searchParams }: { searchParams: Promise<AcceptanceSearchParams> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const filters = readAcceptanceFilters(query);
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const [documents, result] = await Promise.all([
    supabase.from("legal_documents").select("id, title").eq("scope", "platform").order("sort_order"),
    listLegalAcceptances(supabase, { ...filters.rpc, pageSize, offset: (page - 1) * pageSize }),
  ]);
  const rows = result.data ?? [];
  const total = Number(result.total);
  const href = (next: number) => `${legalAdminBase}/chap-thuan${acceptanceQuery(filters.form, next)}`;
  const hasFilters = Object.values(filters.form).some(Boolean);

  return (
    <main className="admin-content ui-page">
      <LegalAdminHeader
        title="Lịch sử chấp thuận"
        description="Mỗi lần người dùng đồng ý hoặc từ chối một phiên bản cụ thể. Bản ghi không thể sửa hay xóa."
        active={`${legalAdminBase}/chap-thuan`}
        actions={<a className="ui-btn" href={`${legalAdminBase}/chap-thuan/export${acceptanceQuery(filters.form, 1)}`}><SidebarIcon name="download" />Xuất CSV</a>}
      />

      <section className="ui-card" aria-label="Bản ghi chấp thuận">
        <form className="al-tools al-tools-many al-tools-first" action={`${legalAdminBase}/chap-thuan`}>
          <label className="ui-field al-search">Email<input className="ui-input" type="search" name="email" defaultValue={filters.form.email} maxLength={120} placeholder="Tìm theo email" /></label>
          <label className="ui-field">Tài liệu
            <select className="ui-select" name="document" defaultValue={filters.form.document}>
              <option value="">Tất cả</option>
              {(documents.data ?? []).map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
            </select>
          </label>
          <label className="ui-field">Quyết định
            <select className="ui-select" name="decision" defaultValue={filters.form.decision}>
              <option value="">Tất cả</option><option value="accepted">Đồng ý</option><option value="declined">Từ chối</option>
            </select>
          </label>
          <label className="ui-field">Từ ngày<input className="ui-input" type="date" name="from" defaultValue={filters.form.from} /></label>
          <label className="ui-field">Đến ngày<input className="ui-input" type="date" name="to" defaultValue={filters.form.to} /></label>
          <button type="submit" className="ui-btn">Lọc</button>
          {hasFilters && <Link className="ui-link" href={`${legalAdminBase}/chap-thuan`}>Xóa bộ lọc</Link>}
        </form>

        {result.error ? (
          <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được lịch sử chấp thuận. Kiểm tra migration 202612010005 và thử lại.</p>
        ) : rows.length === 0 ? (
          <div className="ui-empty">{hasFilters ? <b>Không có bản ghi nào khớp bộ lọc</b> : <><b>Chưa có bản ghi nào</b><p>Khi người dùng đồng ý hoặc từ chối một văn bản, bản ghi sẽ hiện ở đây.</p></>}</div>
        ) : (
          <>
            <div className="ui-table-wrap al-wrap">
              <table className="ui-table">
                <thead>
                  <tr><th scope="col">Thời điểm</th><th scope="col">Người dùng</th><th scope="col">Tài liệu</th><th scope="col">Quyết định</th><th scope="col">Cách ghi nhận</th><th scope="col">Bằng chứng</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="al-nowrap">{legalDateTime(row.created_at)}</td>
                      <td className="la-email">{row.email}</td>
                      <td className="la-doc">{row.document_title}<small>Phiên bản {row.version_number}</small></td>
                      <td><span className={`ui-badge ${row.decision === "accepted" ? "ui-badge-success" : "ui-badge-danger"}`}>{row.decision === "accepted" ? "Đồng ý" : "Từ chối"}</span></td>
                      <td className="al-nowrap">{methodLabels[row.method]}<small>{row.source}</small></td>
                      <td>
                        <details className="la-evidence">
                          <summary>Chi tiết</summary>
                          <dl>
                            {typeof row.evidence.statement === "string" && <><dt>Nội dung đồng ý</dt><dd>{row.evidence.statement}</dd></>}
                            {row.session_id && <><dt>Phiên đăng nhập</dt><dd>{row.session_id}</dd></>}
                            {typeof row.evidence.client_time === "string" && row.evidence.client_time && <><dt>Giờ trên thiết bị</dt><dd>{row.evidence.client_time}</dd></>}
                            {typeof row.evidence.user_agent === "string" && row.evidence.user_agent && <><dt>Trình duyệt</dt><dd>{row.evidence.user_agent}</dd></>}
                            {typeof row.evidence.ip === "string" && row.evidence.ip && <><dt>IP (tham khảo)</dt><dd>{row.evidence.ip}</dd></>}
                          </dl>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={Math.ceil(total / pageSize)} total={total} unit="bản ghi" href={href} />
          </>
        )}
      </section>
    </main>
  );
}
