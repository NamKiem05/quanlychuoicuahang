import StatCard from "@/components/ui/stat-card";
import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { daysUntil, formatQuantity, movementKinds, isMovementKind } from "@/lib/inventory";
import { vietnamDay } from "@/lib/finance";
import { requireStockPage, stockErrorText, stockFailure, stockNotices } from "./stock-data";
import { LevelBadge, Money, Qty, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "./stock-ui";
import { SalesCard, salesMessage, type OverviewWarehouse, type SalesState } from "./sales/sales-ui";

export const metadata: Metadata = { title: "Tổng quan kho | GrowDesk" };

type Overview = {
  can_see_cost: boolean; ingredients: number; low: number; out: number; negative: number; sales: SalesState; expiring: number; expired: number; value: number | null; drafts: number;
  warehouses: OverviewWarehouse[];
  alerts: { id: string; code: string; name: string; base_unit: string; qty: number; min_stock: number }[];
  lots: { ingredient_id: string; name: string; base_unit: string; expiry_date: string; qty: number }[];
  recent: { id: number; kind: string; occurred_on: string; created_at: string; qty_delta: number; name: string; base_unit: string; value_delta: number | null; document: string | null; warehouse: string | null }[];
};

export default async function StockOverviewPage({ searchParams }: { searchParams: Promise<{ message?: string; posted?: string; left?: string }> }) {
  const access = await requireStockPage("/dashboard/stock");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const notice = salesMessage(query) ?? stockMessages[query.message ?? ""];
  const actions = <>
    <Link className="ui-btn" href="/dashboard/stock/issues?add=1">Xuất kho</Link>
    <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/receipts?add=1"><SidebarIcon name="plus" />Nhập kho</Link>
  </>;
  const header = <StockHeader title="Tổng quan kho" active="/dashboard/stock" actions={actions}
    description="Tồn kho nguyên liệu, hàng sắp hết và lô sắp hết hạn. Tiền nhập kho nằm trong giá trị tồn, không phải chi phí." />;
  const { data, error } = await supabase.rpc("inventory_overview", { p_store: store.id });
  if (error || !data) return <StockError header={header} text={stockErrorText[stockFailure(error)]} />;
  const view = data as Overview;
  const today = vietnamDay(new Date());
  const warehouses = view.warehouses ?? [];
  const several = warehouses.length > 1;

  if (!Number(view.ingredients)) {
    return (
      <main className="admin-content sk-page">
        {header}
        <section className="ui-card">
          <div className="ui-empty">
            <b>Kho chưa có nguyên liệu nào</b>
            <p>Bắt đầu bằng danh sách nguyên liệu (thêm từng cái hoặc nhập từ Excel), rồi kiểm kê để ghi tồn đầu kỳ hoặc tạo phiếu nhập kho khi mua hàng.</p>
            <div>
              <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/ingredients?add=1"><SidebarIcon name="plus" />Thêm nguyên liệu</Link>
              <Link className="ui-btn" href="/dashboard/stock/ingredients?import=1">Nhập từ Excel</Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="admin-content sk-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      {Number(view.drafts) > 0 && (
        <p className="ui-alert ui-alert-warning">Có {view.drafts} phiếu nhập hoặc phiếu kiểm kê đang ở dạng nháp, chưa tính vào tồn kho.
          <Link href="/dashboard/stock/receipts?status=draft">Xem phiếu nháp</Link></p>
      )}
      <section className="ui-stats" aria-label="Chỉ số kho">
        {view.can_see_cost
          ? <StatCard label="Giá trị tồn kho" value={<Money value={Number(view.value ?? 0)} />} note={<Link href="/dashboard/stock/ingredients">{formatQuantity(view.ingredients)} nguyên liệu đang dùng</Link>} isKey />
          : <StatCard label="Nguyên liệu đang dùng" value={formatQuantity(view.ingredients)} note={<Link href="/dashboard/stock/ingredients">Xem danh sách</Link>} />}
        <StatCard label="Sắp hết" value={formatQuantity(view.low)} tone={Number(view.low) > 0 ? "warning" : undefined}
          note={<Link href="/dashboard/stock/ingredients?filter=low">Dưới mức tối thiểu</Link>} />
        <StatCard label="Hết hàng" value={formatQuantity(view.out)} tone={Number(view.out) > 0 ? "danger" : undefined}
          note={<Link href="/dashboard/stock/ingredients?filter=out">{Number(view.negative) > 0 ? `Trong đó ${view.negative} âm kho` : "Tồn bằng 0"}</Link>} />
        <StatCard label="Lô hết hạn" value={formatQuantity(view.expired)} tone={Number(view.expired) > 0 ? "danger" : undefined}
          note={`${formatQuantity(view.expiring)} lô sắp hết hạn trong 3 ngày tới`} />
      </section>

      <SalesCard sales={view.sales} isOwner={isOwner} back="overview" warehouses={warehouses} />

      {several && (
        <section className="ui-card" aria-labelledby="sk-warehouses">
          <div className="ui-card-head">
            <h2 id="sk-warehouses">Tồn theo kho</h2>
            <span><Link className="ui-link" href="/dashboard/stock/transfers?add=1">Điều chuyển</Link> · <Link className="ui-link" href="/dashboard/stock/warehouses">Danh sách kho</Link></span>
          </div>
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Kho</th><th className="ui-num">Nguyên liệu còn hàng</th><th className="ui-num">Âm kho</th>{view.can_see_cost && <th className="ui-num">Giá trị tồn</th>}<th><span className="sr-only">Xem</span></th></tr></thead>
            <tbody>{warehouses.map((row) => (
              <tr key={row.id}>
                <td>{row.name}{row.sales && <small>Đang trừ khi bán</small>}</td>
                <td className="ui-num">{formatQuantity(row.in_stock)}</td>
                <td className="ui-num">{Number(row.negative) > 0 ? <span className="sk-diff-minus">{formatQuantity(row.negative)}</span> : "0"}</td>
                {view.can_see_cost && <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>}
                <td><Link className="ui-link" href={`/dashboard/stock/ingredients?warehouse=${row.id}`}>Xem tồn</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}

      <div className="sk-grid">
        <section className="ui-card" aria-labelledby="sk-alerts">
          <div className="ui-card-head"><h2 id="sk-alerts">Cần nhập thêm</h2></div>
          {view.alerts.length ? (
            <ul className="sk-list">{view.alerts.map((row) => (
              <li key={row.id}>
                <Link className="ui-link" href={`/dashboard/stock/ingredients/${row.id}`}>{row.name}</Link>
                <span><Qty value={Number(row.qty)} unit={row.base_unit} />{Number(row.min_stock) > 0 && <small> / tối thiểu {formatQuantity(row.min_stock)}</small>} <LevelBadge qty={Number(row.qty)} minStock={Number(row.min_stock)} /></span>
              </li>
            ))}</ul>
          ) : <p className="ui-empty">Không có nguyên liệu nào hết hoặc dưới mức tối thiểu.</p>}
        </section>

        <section className="ui-card" aria-labelledby="sk-lots">
          <div className="ui-card-head"><h2 id="sk-lots">Hạn sử dụng</h2></div>
          {view.lots.length ? (
            <ul className="sk-list">{view.lots.map((lot, index) => {
              const days = daysUntil(lot.expiry_date, today);
              return (
                <li key={`${lot.ingredient_id}-${index}`}>
                  <Link className="ui-link" href={`/dashboard/stock/ingredients/${lot.ingredient_id}`}>{lot.name}</Link>
                  <span><Qty value={Number(lot.qty)} unit={lot.base_unit} /> <small>· {days < 0 ? `đã hết hạn ${-days} ngày` : days === 0 ? "hết hạn hôm nay" : `còn ${days} ngày`} ({formatDay(lot.expiry_date)})</small></span>
                </li>
              );
            })}</ul>
          ) : <p className="ui-empty">Không có lô nào hết hạn hoặc sắp hết hạn trong 3 ngày.</p>}
          <p className="sk-note">Hàng hết hạn hãy lập phiếu xuất &quot;Xuất hủy&quot; để tồn kho đúng thực tế.</p>
        </section>
      </div>

      <section className="ui-card" aria-labelledby="sk-recent">
        <div className="ui-card-head"><h2 id="sk-recent">Biến động gần đây</h2></div>
        {view.recent.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Thời gian</th><th>Loại</th><th>Chứng từ</th><th>Nguyên liệu</th>{several && <th>Kho</th>}<th className="ui-num">Số lượng</th>{view.can_see_cost && <th className="ui-num">Giá trị</th>}</tr></thead>
            <tbody>{view.recent.map((row) => (
              <tr key={row.id}>
                <td className="sk-nowrap">{formatTime(row.created_at)}</td>
                <td><span className="ui-badge">{isMovementKind(row.kind) ? movementKinds[row.kind] : row.kind}</span></td>
                <td>{row.document ?? "—"}</td>
                <td>{row.name}</td>
                {several && <td>{row.warehouse ?? "—"}</td>}
                <td className="ui-num"><Qty value={Number(row.qty_delta)} unit={row.base_unit} signed /></td>
                {view.can_see_cost && <td className="ui-num"><Money value={Number(row.value_delta ?? 0)} signed /></td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="sk-note">Chưa có lần nhập, xuất, kiểm kê hay bán hàng nào trừ kho.</p>}
        <Link className="ui-link" href="/dashboard/stock/history">Xem toàn bộ lịch sử kho</Link>
      </section>
    </main>
  );
}
