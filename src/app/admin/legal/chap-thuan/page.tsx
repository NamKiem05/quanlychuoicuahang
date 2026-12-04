import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { legalAdminBase, legalDateTime } from "@/lib/legal/admin";
import { listLegalAcceptances } from "@/lib/legal/documents";
import { readAcceptanceFilters, acceptanceQuery, type AcceptanceSearchParams } from "@/lib/legal/acceptance-filters";
import LegalAdminHeader from "../legal-admin-header";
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
    <main className="admin-content la-page">
      <LegalAdminHeader
        title="Lịch sử chấp thuận"
        description="Mỗi lần người dùng đồng ý hoặc từ chối một phiên bản cụ thể. Bản ghi không thể sửa hay xóa."
        current="acceptances"
        crumbs={[{ label: "Lịch sử chấp thuận" }]}
        actions={<a className="la-button" href={`${legalAdminBase}/chap-thuan/export${acceptanceQuery(filters.form, 1)}`}>Xuất CSV</a>}
      />

      <form className="la-filters is-panel" action={`${legalAdminBase}/chap-thuan`}>
        <label>Tài liệu
          <select name="document" defaultValue={filters.form.document}>
            <option value="">Tất cả</option>
            {(documents.data ?? []).map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
          </select>
        </label>
        <label>Quyết định
          <select name="decision" defaultValue={filters.form.decision}>
            <option value="">Tất cả</option><option value="accepted">Đồng ý</option><option value="declined">Từ chối</option>
          </select>
        </label>
        <label>Email<input type="search" name="email" defaultValue={filters.form.email} maxLength={120} placeholder="Tìm theo email" /></label>
        <label>Từ ngày<input type="date" name="from" defaultValue={filters.form.from} /></label>
        <label>Đến ngày<input type="date" name="to" defaultValue={filters.form.to} /></label>
        <div className="la-filter-actions">
          <button type="submit" className="la-button is-primary">Lọc</button>
          {hasFilters && <Link className="la-link" href={`${legalAdminBase}/chap-thuan`}>Xóa bộ lọc</Link>}
        </div>
      </form>

      <section className="la-panel">
        {result.error ? (
          <div className="la-state is-error" role="alert"><b>Chưa tải được lịch sử chấp thuận.</b><p>Kiểm tra migration 202612010005 và thử lại.</p></div>
        ) : rows.length === 0 ? (
          <div className="la-empty"><p>{hasFilters ? "Không có bản ghi nào khớp bộ lọc." : "Chưa có ai đồng ý hoặc từ chối văn bản nào."}</p></div>
        ) : (
          <>
            <div className="la-table-wrap">
              <table className="la-table">
                <thead>
                  <tr><th scope="col">Thời điểm</th><th scope="col">Người dùng</th><th scope="col">Tài liệu</th><th scope="col">Quyết định</th><th scope="col">Cách ghi nhận</th><th scope="col">Bằng chứng</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>{legalDateTime(row.created_at)}</td>
                      <td>{row.email}</td>
                      <td>{row.document_title}<small>Phiên bản {row.version_number}</small></td>
                      <td><span className={`la-chip ${row.decision === "accepted" ? "is-current" : "is-removed"}`}>{row.decision === "accepted" ? "Đồng ý" : "Từ chối"}</span></td>
                      <td>{methodLabels[row.method]}<small>{row.source}</small></td>
                      <td>
                        <details className="la-evidence">
                          <summary>Chi tiết</summary>
                          <dl>
                            {typeof row.evidence.statement === "string" && <><dt>Nội dung đồng ý</dt><dd>{row.evidence.statement}</dd></>}
                            {row.session_id && <><dt>Phiên đăng nhập</dt><dd><code>{row.session_id}</code></dd></>}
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
            <nav className="la-pagination" aria-label="Phân trang">
              <span>{((page - 1) * pageSize + 1).toLocaleString("vi-VN")}–{Math.min(page * pageSize, total).toLocaleString("vi-VN")} / {total.toLocaleString("vi-VN")} bản ghi</span>
              {page > 1 && <Link href={href(page - 1)}>← Trước</Link>}
              {page * pageSize < total && <Link href={href(page + 1)}>Sau →</Link>}
            </nav>
          </>
        )}
      </section>
    </main>
  );
}
