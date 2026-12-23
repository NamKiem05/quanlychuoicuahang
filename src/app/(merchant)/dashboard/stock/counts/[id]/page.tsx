import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { documentStatuses, formatQuantity, isDocumentStatus } from "@/lib/inventory";
import ConfirmButton from "../../../finance/confirm-button";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../../stock-ui";
import { cancelCount } from "../actions";
import CountSheet from "../count-sheet";

export const metadata: Metadata = { title: "Phiếu kiểm kê | GrowDesk" };

type Count = {
  id: string; code: string; status: string; counted_on: string; category: string | null; note: string; created_at: string; confirmed_at: string | null;
  warehouse: string | null;
  can_see_cost: boolean; created_by_name: string | null; confirmed_by_name: string | null;
  lines: { ingredient_id: string; ingredient: string; code: string; category: string; base_unit: string; counted_qty: number | null; system_qty: number; diff_qty: number | null; diff_value: number | null }[];
};

const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  ...stockMessages,
  saved: { text: "Đã lưu số đếm. Tồn kho chưa đổi cho đến khi xác nhận.", tone: "success" },
  confirmed: { text: "Đã xác nhận kiểm kê. Tồn kho đã được đưa về số đếm.", tone: "success" },
  "bad-qty": { text: "Có ô số đếm không hợp lệ (số không âm, tối đa 3 chữ số thập phân). Chưa lưu gì.", tone: "error" },
  "bad-date": { text: "Ngày kiểm kê không hợp lệ.", tone: "error" },
  "nothing-counted": { text: "Hãy nhập số đếm cho ít nhất một nguyên liệu trước khi xác nhận.", tone: "error" },
  "confirm-failed": { text: "Đã lưu số đếm nhưng chưa xác nhận được. Hãy thử lại.", tone: "error" },
  closed: { text: "Phiếu đã xác nhận hoặc đã hủy nên không sửa được.", tone: "error" },
};

export default async function CountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/counts/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/counts", label: "Kiểm kê" };
  const { data, error } = await supabase.rpc("inventory_count", { p_store: store.id, p_id: id });
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Phiếu kiểm kê" active="/dashboard/stock/counts" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const count = data as Count;
  const notice = messages[query.message ?? ""];
  const draft = count.status === "draft";
  const scope = count.category ? `Nhóm ${count.category}` : "Tất cả nguyên liệu đang dùng";

  if (draft) {
    const actions = (
      <form action={cancelCount}>
        <input type="hidden" name="id" value={id} />
        <ConfirmButton className="fi-button is-ghost" message={`Hủy phiếu kiểm kê ${count.code}? Số đã đếm không được dùng.`}>Hủy phiếu</ConfirmButton>
      </form>
    );
    return (
      <main className="admin-content fi-page">
        <StockHeader title={`Kiểm kê ${count.code}`} active="/dashboard/stock/counts" back={back} actions={actions}
          description={`${scope} · nháp, lập bởi ${count.created_by_name ?? "—"} lúc ${formatTime(count.created_at)}.`} />
        {notice && <Toast message={notice.text} variant={notice.tone} />}
        <CountSheet id={id} countedOn={count.counted_on} today={vietnamDay(new Date())} lines={count.lines} />
      </main>
    );
  }

  const changed = count.lines.filter((line) => line.diff_qty !== null && Number(line.diff_qty) !== 0);
  const totalValue = count.lines.reduce((sum, line) => sum + Number(line.diff_value ?? 0), 0);
  return (
    <main className="admin-content fi-page">
      <StockHeader title={`Kiểm kê ${count.code}`} active="/dashboard/stock/counts" back={back}
        description={count.status === "confirmed" ? `${scope} · đã xác nhận, tồn kho đã được điều chỉnh.` : `${scope} · đã hủy, không thay đổi tồn kho.`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin phiếu">
        <dl className="st-facts">
          <div><dt>Trạng thái</dt><dd><span className={`st-status is-${count.status}`}>{isDocumentStatus(count.status) ? documentStatuses[count.status] : count.status}</span></dd></div>
          <div><dt>Ngày kiểm</dt><dd>{formatDay(count.counted_on)}</dd></div>
          <div><dt>Kho</dt><dd>{count.warehouse ?? "—"}</dd></div>
          <div><dt>Người lập</dt><dd>{count.created_by_name ?? "—"}</dd></div>
          {count.confirmed_at && <div><dt>Người xác nhận</dt><dd>{count.confirmed_by_name ?? "—"}<br /><small>{formatTime(count.confirmed_at)}</small></dd></div>}
          {count.status === "confirmed" && <div><dt>Nguyên liệu chênh lệch</dt><dd>{changed.length}</dd></div>}
          {count.status === "confirmed" && count.can_see_cost && <div><dt>Giá trị chênh lệch</dt><dd><Money value={totalValue} signed /></dd></div>}
        </dl>
        {count.note && <p className="fi-note st-gap-top">{count.note}</p>}
      </section>
      <section className="fi-card" aria-label="Kết quả kiểm kê">
        <div className="fi-table-wrap"><table className="fi-table">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Tồn hệ thống</th><th className="is-num">Số đếm</th><th className="is-num">Chênh lệch</th>{count.can_see_cost && <th className="is-num">Giá trị</th>}</tr></thead>
          <tbody>{count.lines.map((line) => {
            const diff = line.diff_qty === null ? null : Number(line.diff_qty);
            return (
              <tr key={line.ingredient_id}>
                <td>{line.ingredient}<small>{line.code}</small></td>
                <td className="is-num">{formatQuantity(line.system_qty)} {line.base_unit}</td>
                <td className="is-num">{line.counted_qty === null ? <small>Không đếm</small> : `${formatQuantity(line.counted_qty)} ${line.base_unit}`}</td>
                <td className="is-num">{diff === null ? <small>—</small> : <span className={diff > 0 ? "st-diff-plus" : diff < 0 ? "st-diff-minus" : undefined}>{diff > 0 ? "+" : ""}{formatQuantity(diff)} {line.base_unit}</span>}</td>
                {count.can_see_cost && <td className="is-num">{line.diff_value === null ? "—" : <Money value={Number(line.diff_value)} signed />}</td>}
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>
    </main>
  );
}
