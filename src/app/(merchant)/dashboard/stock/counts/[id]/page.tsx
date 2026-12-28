import StatCard from "@/components/ui/stat-card";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { formatQuantity } from "@/lib/inventory";
import ConfirmButton from "@/components/ui/confirm-submit";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StatusBadge, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../../stock-ui";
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
        <ConfirmButton className="ui-btn ui-btn-danger-quiet" danger message={`Hủy phiếu kiểm kê ${count.code}? Số đã đếm không được dùng.`}>Hủy phiếu</ConfirmButton>
      </form>
    );
    return (
      <main className="admin-content sk-page">
        <StockHeader title={`Kiểm kê ${count.code}`} active="/dashboard/stock/counts" back={back} actions={actions}
          description={`${scope} · nháp, lập bởi ${count.created_by_name ?? "—"} lúc ${formatTime(count.created_at)}.`} />
        {notice && <Toast message={notice.text} variant={notice.tone} />}
        <CountSheet id={id} countedOn={count.counted_on} today={vietnamDay(new Date())} lines={count.lines} />
      </main>
    );
  }

  const counted = count.lines.filter((line) => line.counted_qty !== null);
  const skipped = count.lines.filter((line) => line.counted_qty === null);
  const changed = counted.filter((line) => line.diff_qty !== null && Number(line.diff_qty) !== 0);
  const totalValue = count.lines.reduce((sum, line) => sum + Number(line.diff_value ?? 0), 0);
  const confirmed = count.status === "confirmed";
  // Lines that moved the stock first (largest value first), then the counts that matched.
  const rows = [...counted].sort((a, b) => Math.abs(Number(b.diff_value ?? 0)) - Math.abs(Number(a.diff_value ?? 0))
    || Math.abs(Number(b.diff_qty ?? 0)) - Math.abs(Number(a.diff_qty ?? 0)));
  const quantity = (value: number, unit: string, signed = false) => `${signed && value > 0 ? "+" : ""}${formatQuantity(value)} ${unit}`;
  return (
    <main className="admin-content sk-page">
      <StockHeader title={`Kiểm kê ${count.code}`} active="/dashboard/stock/counts" back={back}
        description={confirmed ? `${scope} · đã xác nhận, tồn kho đã được đưa về số đếm.` : `${scope} · đã hủy, không thay đổi tồn kho.`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      {confirmed && (
        <section className="ui-stats" data-count={count.can_see_cost ? 3 : 2} aria-label="Kết quả kiểm kê">
          <StatCard label="Đã đếm" value={<>{counted.length}/{count.lines.length}</>} note="nguyên liệu" />
          <StatCard label="Có chênh lệch" value={changed.length} note={changed.length ? "đã điều chỉnh tồn kho" : "khớp với hệ thống"} />
          {count.can_see_cost && <StatCard label="Giá trị chênh lệch" value={<Money value={totalValue} signed />} note={totalValue < 0 ? "thiếu so với hệ thống" : totalValue > 0 ? "dư so với hệ thống" : "không chênh"} />}
        </section>
      )}
      <section className="ui-card" aria-label="Thông tin phiếu">
        <dl className="sk-facts">
          <div><dt>Trạng thái</dt><dd><StatusBadge status={count.status} /></dd></div>
          <div><dt>Ngày kiểm</dt><dd>{formatDay(count.counted_on)}</dd></div>
          <div><dt>Kho</dt><dd>{count.warehouse ?? "—"}</dd></div>
          <div><dt>Người lập</dt><dd>{count.created_by_name ?? "—"}<br /><small>{formatTime(count.created_at)}</small></dd></div>
          {count.confirmed_at && <div><dt>Người xác nhận</dt><dd>{count.confirmed_by_name ?? "—"}<br /><small>{formatTime(count.confirmed_at)}</small></dd></div>}
          {count.note && <div className="sk-fact-wide"><dt>Ghi chú</dt><dd className="sk-fact-text">{count.note}</dd></div>}
        </dl>
      </section>
      <section className="ui-card" aria-labelledby="sk-count-lines">
        <div className="ui-card-head"><h2 id="sk-count-lines">Nguyên liệu đã đếm</h2><span className="ui-hint">{counted.length} dòng</span></div>
        {rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table sk-receipt-lines">
            <thead><tr><th>Nguyên liệu</th><th className="ui-num">Tồn hệ thống</th><th className="ui-num">Số đếm</th><th className="ui-num">Chênh lệch</th>{count.can_see_cost && <th className="ui-num">Giá trị</th>}</tr></thead>
            <tbody>{rows.map((line) => {
              const diff = line.diff_qty === null ? 0 : Number(line.diff_qty);
              return (
                <tr key={line.ingredient_id} className={diff ? "sk-count-moved" : undefined}>
                  <td><b>{line.ingredient}</b><small>{line.code}{line.category ? ` · ${line.category}` : ""}</small></td>
                  <td className="ui-num">{quantity(Number(line.system_qty), line.base_unit)}</td>
                  <td className="ui-num"><b>{quantity(Number(line.counted_qty), line.base_unit)}</b></td>
                  <td className="ui-num">{diff ? <span className={diff > 0 ? "sk-diff-plus" : "sk-diff-minus"}>{quantity(diff, line.base_unit, true)}</span> : <small className="sk-count-ok">Khớp</small>}</td>
                  {count.can_see_cost && <td className="ui-num">{diff && line.diff_value !== null ? <Money value={Number(line.diff_value)} signed /> : <small>—</small>}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <p className="sk-note">Phiếu này không đếm nguyên liệu nào.</p>}
        {skipped.length > 0 && (
          <details className="sk-count-skipped">
            <summary>{skipped.length} nguyên liệu không đếm, giữ nguyên tồn kho</summary>
            <ul>{skipped.map((line) => <li key={line.ingredient_id}><span>{line.ingredient}</span><small>{quantity(Number(line.system_qty), line.base_unit)}</small></li>)}</ul>
          </details>
        )}
        {confirmed && count.can_see_cost && changed.length > 0 && (
          <p className="sk-note sk-gap-top">Giá trị chênh lệch tính theo giá bình quân lúc xác nhận. Phần thiếu là nguyên liệu đã ra khỏi kho mà không có phiếu xuất (hao hụt, dùng không ghi lại).</p>
        )}
      </section>
    </main>
  );
}
