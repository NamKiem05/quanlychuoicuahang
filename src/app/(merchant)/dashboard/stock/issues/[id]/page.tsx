import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { formatQuantity, isIssueKind, issueKinds } from "@/lib/inventory";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../../stock-ui";

export const metadata: Metadata = { title: "Phiếu xuất | GrowDesk" };

type Issue = {
  id: string; code: string; kind: string; reason: string; issued_on: string; warehouse: string | null; created_at: string; can_see_cost: boolean; value: number | null; created_by_name: string | null;
  lines: { ingredient: string; code: string; unit_label: string; base_unit: string; quantity: number; base_quantity: number; unit_cost: number | null; value: number | null }[];
};

const messages = { ...stockMessages, created: { text: "Đã ghi phiếu xuất. Tồn kho đã được trừ.", tone: "success" as const } };

export default async function IssuePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/issues/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/issues", label: "Xuất kho" };
  const { data, error } = await supabase.rpc("inventory_issue", { p_store: store.id, p_id: id });
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Phiếu xuất" active="/dashboard/stock/issues" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const issue = data as Issue;
  const notice = messages[(query.message ?? "") as keyof typeof messages];
  return (
    <main className="admin-content fi-page">
      <StockHeader title={`Phiếu xuất ${issue.code}`} active="/dashboard/stock/issues" back={back}
        actions={<Link className="fi-button is-ghost" href="/dashboard/stock/issues?add=1">+ Phiếu xuất mới</Link>}
        description="Phiếu xuất đã ghi không sửa được. Xuất nhầm thì lập phiếu kiểm kê để đưa tồn kho về đúng thực tế." />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin phiếu">
        <dl className="st-facts">
          <div><dt>Loại xuất</dt><dd>{isIssueKind(issue.kind) ? issueKinds[issue.kind] : issue.kind}</dd></div>
          <div><dt>Ngày xuất</dt><dd>{formatDay(issue.issued_on)}</dd></div>
          <div><dt>Xuất từ kho</dt><dd>{issue.warehouse ?? "—"}</dd></div>
          <div><dt>Người xuất</dt><dd>{issue.created_by_name ?? "—"}<br /><small>{formatTime(issue.created_at)}</small></dd></div>
          {issue.can_see_cost && <div><dt>Giá trị xuất</dt><dd><Money value={Number(issue.value ?? 0)} /></dd></div>}
        </dl>
        <p className="fi-note st-gap-top">Lý do: {issue.reason}</p>
      </section>
      <section className="fi-card" aria-label="Nguyên liệu xuất">
        <div className="fi-table-wrap"><table className="fi-table">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Số lượng</th><th className="is-num">Quy ra tồn kho</th>
            {issue.can_see_cost && <><th className="is-num">Giá vốn / đơn vị tồn</th><th className="is-num">Thành tiền</th></>}</tr></thead>
          <tbody>{issue.lines.map((line, index) => (
            <tr key={index}>
              <td>{line.ingredient}<small>{line.code}</small></td>
              <td className="is-num">{formatQuantity(line.quantity)} {line.unit_label}</td>
              <td className="is-num">{formatQuantity(line.base_quantity)} {line.base_unit}</td>
              {issue.can_see_cost && <>
                <td className="is-num">{Number(line.unit_cost ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} đ/{line.base_unit}</td>
                <td className="is-num"><Money value={Number(line.value ?? 0)} /></td>
              </>}
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    </main>
  );
}
