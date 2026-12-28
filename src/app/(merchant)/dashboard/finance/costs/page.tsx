import type { Metadata } from "next";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { financeErrorText, financeFailure, requireFinancePage } from "../finance-data";
import { FinanceHeader, FinanceNotice, ownerOnlyNotice } from "../finance-ui";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import CostTable, { type CostDish } from "./cost-table";
import { fillMissingCosts } from "./actions";

export const metadata: Metadata = { title: "Giá vốn món | GrowDesk" };

type Search = { message?: string; count?: string };
type CostHistory = { product_name: string; old_cost_vnd: number | null; new_cost_vnd: number | null; changed_at: string; changed_by_name: string | null; source?: "manual" | "recipe" | "system" };
const sourceLabels = { recipe: "Tự cập nhật theo công thức", system: "Bỏ giá nhập tay (giá vốn chỉ tính từ nguyên liệu)" } as const;
type CostData = { dishes: CostDish[]; history: CostHistory[]; uncosted_orders: number };

function messageFor(query: Search): { text: string; tone: "success" | "error" } | null {
  const count = Number.parseInt(query.count ?? "0", 10) || 0;
  switch (query.message) {
    case "filled": return { text: count ? `Đã áp giá vốn cho ${count} đơn đã bán trước đây.` : "Không có đơn nào cần áp giá vốn (món vẫn chưa có giá vốn).", tone: "success" };
    case "migration": return { text: financeErrorText.migration, tone: "error" };
    case "forbidden": return { text: "Chỉ chủ quán được áp giá vốn cho đơn cũ.", tone: "error" };
    case "failed": return { text: "Chưa lưu được. Hãy thử lại.", tone: "error" };
    default: return null;
  }
}

/*
 * Dish costs, read only: each comes from the dish's recipe (Kho › Công thức món, 202612260008), so a dish
 * without a complete recipe has none. A cost is copied into each sale when the order is recognised, so a
 * later change never changes past reports; every change is kept in the history.
 */
export default async function DishCostsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const notice = messageFor(await searchParams);
  const header = <FinanceHeader title="Giá vốn món" active="/dashboard/finance/costs"
    description="Giá vốn một phần của mỗi món, tính từ công thức và giá nhập nguyên liệu. Lợi nhuận gộp = giá bán thực tế − giá vốn." />;

  const { data, error } = await supabase.rpc("finance_costs", { p_store: store.id });
  if (error || !data) return <main className="admin-content ui-page fi-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[financeFailure(error)]}</p></main>;
  const costs = data as CostData;
  const uncostedOrders = Number(costs.uncosted_orders);

  return (
    <main className="admin-content ui-page fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}

      {uncostedOrders > 0 && (
        <div className="ui-alert ui-alert-warning" role="status">
          <span>{uncostedOrders.toLocaleString("vi-VN")} đơn đã bán có món chưa có giá vốn. Ghi công thức đủ giá cho các món đó, rồi bấm để áp giá vốn hiện tại cho các đơn đó (giữ đúng ngày bán).</span>
          <form action={fillMissingCosts}>
            <ConfirmSubmit className="ui-btn" message="Áp giá vốn hiện tại cho các món đã bán khi chưa có giá vốn? Báo cáo các ngày đó sẽ được cập nhật.">Áp giá vốn cho đơn cũ</ConfirmSubmit>
          </form>
        </div>
      )}

      <section className="ui-card" aria-label="Giá vốn từng món">
        {costs.dishes.length ? (
          <CostTable dishes={costs.dishes.map((dish) => ({
            ...dish, price_vnd: Number(dish.price_vnd),
            sale_price_vnd: dish.sale_price_vnd === null ? null : Number(dish.sale_price_vnd),
            unit_cost_vnd: dish.unit_cost_vnd === null ? null : Number(dish.unit_cost_vnd),
            recipe_missing: dish.recipe_missing === null || dish.recipe_missing === undefined ? null : Number(dish.recipe_missing),
          }))} />
        ) : (
          <div className="ui-empty"><b>Quán chưa có món nào</b><p>Thêm món vào thực đơn trước, rồi ghi công thức cho món ở Kho › Công thức món.</p>
            <Link className="ui-btn ui-btn-primary" href="/dashboard/menu">Đến thực đơn</Link></div>
        )}
      </section>
      <p className="ui-note">Khi quán bật &quot;Tự trừ kho theo đơn&quot;, món có công thức lấy giá vốn bằng giá trị nguyên liệu mà đơn đó đã trừ kho. Giá vốn ở bảng này dùng cho các đơn trước lúc bật.</p>

      <section className="ui-card" aria-labelledby="fi-cost-history">
        <div className="ui-card-head"><h2 id="fi-cost-history">Lịch sử thay đổi giá vốn</h2><span>30 lần gần nhất</span></div>
        {costs.history.length ? (
          <ul className="fi-history">
            {costs.history.map((row, index) => (
              <li key={`${row.changed_at}-${index}`}>
                <b>{row.product_name}</b>
                <span>{row.old_cost_vnd === null ? "Chưa có" : `${Number(row.old_cost_vnd).toLocaleString("vi-VN")} đ`} → {row.new_cost_vnd === null ? "Bỏ giá vốn" : `${Number(row.new_cost_vnd).toLocaleString("vi-VN")} đ`}</span>
                <small>{row.source === "recipe" || row.source === "system" ? sourceLabels[row.source] : row.changed_by_name ?? "—"} · {new Date(row.changed_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</small>
              </li>
            ))}
          </ul>
        ) : <p className="ui-note">Chưa có thay đổi nào.</p>}
      </section>
      <p className="ui-note">Giá vốn tính theo món, chưa tính riêng cho tùy chọn (topping, size). Món chưa có công thức, hoặc có nguyên liệu chưa có giá, thì chưa có giá vốn: báo cáo lợi nhuận sẽ cảnh báo cho tới khi bạn ghi đủ công thức ở Kho › Công thức món.</p>
    </main>
  );
}
