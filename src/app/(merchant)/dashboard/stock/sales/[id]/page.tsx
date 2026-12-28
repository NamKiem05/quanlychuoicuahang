import type { Metadata } from "next";
import Link from "next/link";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, Qty, StockError, StockHeader, StockNotice, formatDay, formatTime } from "../../stock-ui";
import { retrySales } from "../actions";

export const metadata: Metadata = { title: "Đơn trừ kho | GrowDesk" };

type Sale = {
  can_see_cost: boolean; id: string; order_id: string; code: string; status: "posted" | "failed"; occurred_on: string; created_at: string;
  items: number; unrecipe_items: number; value: number | null; attempts: number; warehouse: string;
  dishes: { name: string; quantity: number; product_id: string | null; has_recipe: boolean }[];
  lines: { ingredient_id: string; name: string; code: string; unit: string; qty: number; qty_before: number; unit_cost: number | null; value: number | null }[];
};
const back = { href: "/dashboard/stock/sales", label: "Bán hàng trừ kho" };

/* One completed order and the ingredients it took (recipe quantities with waste, at the cost of that moment). */
export default async function StockSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await requireStockPage("/dashboard/stock/sales");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const failed = (text: string) => <StockError header={<StockHeader title="Đơn trừ kho" active="/dashboard/stock/sales" back={back} description="" />} text={text} />;
  if (!uuidPattern.test(id)) return failed("Không tìm thấy đơn này.");
  const { data, error } = await supabase.rpc("inventory_sale", { p_store: store.id, p_id: id });
  if (error || !data) return failed(error?.code === "P0002" ? "Không tìm thấy đơn này." : stockErrorText[stockFailure(error)]);
  const sale = data as Sale;

  return (
    <main className="admin-content sk-page">
      <StockHeader title={`Đơn ${sale.code}`} active="/dashboard/stock/sales" back={back}
        description={`Trừ kho ${formatTime(sale.created_at)} (ngày ${formatDay(sale.occurred_on)}) từ ${sale.warehouse}.`} />
      {sale.status === "failed" && (
        <div className="ui-alert ui-alert-warning" role="status">
          <span>Đơn này chưa ghi được vào kho (đã thử {sale.attempts} lần). Đơn hàng vẫn bình thường.</span>
          <form action={retrySales}><input type="hidden" name="back" value="sales" /><button type="submit" className="ui-btn">Ghi lại vào kho</button></form>
        </div>
      )}
      <div className="sk-grid">
        <section className="ui-card" aria-labelledby="sk-sale-dishes">
          <div className="ui-card-head"><h2 id="sk-sale-dishes">Món trong đơn</h2></div>
          <ul className="sk-list">{sale.dishes.map((dish, index) => (
            <li key={index}>
              <span>{dish.quantity} × {dish.product_id && dish.has_recipe
                ? <Link className="ui-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>{dish.name}</Link> : dish.name}</span>
              {dish.has_recipe ? <small>Theo công thức</small>
                : <span className="ui-badge ui-badge-warning">{dish.product_id ? <Link href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>Chưa có công thức</Link> : "Món đã xóa"}</span>}
            </li>
          ))}</ul>
          {Number(sale.unrecipe_items) > 0 && <p className="sk-note">Món chưa có công thức không trừ kho. Ghi công thức để những đơn sau được trừ.</p>}
        </section>
        <section className="ui-card" aria-labelledby="sk-sale-lines">
          <div className="ui-card-head"><h2 id="sk-sale-lines">Nguyên liệu đã trừ</h2>{sale.can_see_cost && <span>Giá vốn <Money value={Number(sale.value ?? 0)} /></span>}</div>
          {sale.lines.length ? (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>Nguyên liệu</th><th className="ui-num">Đã trừ</th><th className="ui-num">Tồn trước</th>
                {sale.can_see_cost && <th className="ui-num">Giá vốn</th>}</tr></thead>
              <tbody>{sale.lines.map((line) => (
                <tr key={line.ingredient_id}>
                  <td><Link className="ui-link" href={`/dashboard/stock/ingredients/${line.ingredient_id}`}>{line.name}</Link><small>{line.code}</small></td>
                  <td className="ui-num"><Qty value={Number(line.qty)} unit={line.unit} /></td>
                  <td className="ui-num"><Qty value={Number(line.qty_before)} unit={line.unit} />
                    {Number(line.qty_before) < Number(line.qty) && <small className="sk-diff-minus">Không đủ, kho bị âm</small>}</td>
                  {sale.can_see_cost && <td className="ui-num"><Money value={Number(line.value ?? 0)} /></td>}
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="sk-note">{sale.status === "failed" ? "Chưa trừ nguyên liệu nào." : "Không có nguyên liệu nào được trừ (các món chưa có công thức)."}</p>}
        </section>
      </div>
    </main>
  );
}
