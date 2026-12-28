import StatCard from "@/components/ui/stat-card";
import type { Metadata } from "next";
import Link from "next/link";
import { dishUnitMargin } from "@/lib/finance";
import { costSourceLabel, foodCostLevel, foodCostPercent, formatUnitCost } from "@/lib/inventory";
import { requireStockPage, stockErrorText, stockFailure, stockNotices } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice } from "../../stock-ui";
import { RecipeViews, recipeMigrationText } from "../recipe-data";

export const metadata: Metadata = { title: "Phân tích giá vốn | GrowDesk" };

type Dish = {
  product_id: string; name: string; category: string | null; price_vnd: number; sale_price_vnd: number | null;
  recipe_id: string | null; method: "direct" | "recipe" | null; recipe_cost: number | null; missing: number | null;
};
type Ingredient = { id: string; code: string; name: string; category: string; unit: string; active: boolean; unit_cost: number | null; cost_source: string | null; used_in: number };
const levelText = { high: "Cao", watch: "Cần xem", ok: "Ổn" } as const;
const description = "Giá vốn từng món theo công thức và giá nguyên liệu hiện tại, xếp từ tỷ lệ giá vốn cao nhất. Chỉ chủ quán xem được.";

/* Owner: which dishes cost the most against their price, and what each ingredient costs right now. */
export default async function RecipeCostsPage() {
  const access = await requireStockPage("/dashboard/stock/recipes");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const header = <StockHeader title="Phân tích giá vốn" active="/dashboard/stock/recipes" description={description} />;
  if (!isOwner) return <StockError header={header} text="Chỉ chủ quán xem được phân tích giá vốn." />;

  const [overview, analysis] = await Promise.all([
    supabase.rpc("inventory_recipes_overview", { p_store: store.id }),
    supabase.rpc("inventory_cost_analysis", { p_store: store.id }),
  ]);
  const error = overview.error ?? analysis.error;
  if (error || !overview.data || !analysis.data) {
    const failure = stockFailure(error);
    return <StockError header={header} text={failure === "migration" ? recipeMigrationText : stockErrorText[failure]} />;
  }

  const rows = ((overview.data as { dishes: Dish[] }).dishes).filter((dish) => dish.recipe_id).map((dish) => {
    const selling = dishUnitMargin(Number(dish.price_vnd), dish.sale_price_vnd === null ? null : Number(dish.sale_price_vnd), null).selling;
    const cost = dish.recipe_cost === null || Number(dish.missing) > 0 ? null : Math.round(Number(dish.recipe_cost));
    const percent = foodCostPercent(cost, selling);
    return { dish, selling, cost, percent, level: foodCostLevel(percent) };
  }).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1) || a.dish.name.localeCompare(b.dish.name, "vi"));
  const ingredients = (analysis.data as { ingredients: Ingredient[] }).ingredients;
  const priced = rows.filter((row) => row.percent !== null);
  const high = priced.filter((row) => row.level === "high").length;
  const average = priced.length ? Math.round(priced.reduce((sum, row) => sum + (row.percent ?? 0), 0) / priced.length * 10) / 10 : null;
  const unpriced = ingredients.filter((item) => item.unit_cost === null && item.used_in > 0).length;

  return (
    <main className="admin-content sk-page">
      {header}
      <RecipeViews active="costs" owner />

      <section className="ui-stats" aria-label="Tóm tắt">
        <StatCard label="Món có công thức" value={rows.length} note={<>{priced.length} món đủ giá để tính</>} />
        <StatCard label="Tỷ lệ giá vốn trung bình" value={average === null ? "—" : `${average.toLocaleString("vi-VN")}%`} note="Trung bình cộng các món, chưa theo số lượng bán" />
        <StatCard label="Món giá vốn cao (≥ 40%)" value={high} note="Nên xem lại định lượng hoặc giá bán" />
        <StatCard label="Nguyên liệu thiếu giá" value={unpriced} note="Đang dùng trong công thức nhưng chưa có giá" />
      </section>

      <section className="ui-card" aria-labelledby="sk-costs-dishes">
        <div className="ui-card-head"><h2 id="sk-costs-dishes">Giá vốn theo món</h2><span className="ui-hint">Giá vốn ÷ giá bán</span></div>
        {rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Món</th><th className="ui-num">Giá bán</th><th className="ui-num">Giá vốn công thức</th><th className="ui-num">Lãi gộp một phần</th><th className="ui-num">Tỷ lệ giá vốn</th><th>Tài chính dùng</th></tr></thead>
            <tbody>{rows.map(({ dish, selling, cost, percent, level }) => (
              <tr key={dish.product_id}>
                <td><Link className="ui-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>{dish.name}</Link><small>{dish.category ?? "Chưa phân loại"}</small></td>
                <td className="ui-num"><Money value={selling} /></td>
                <td className="ui-num">{cost === null ? <span className="sk-diff-minus">Thiếu giá</span> : <Money value={cost} />}</td>
                <td className="ui-num">{cost === null ? "—" : <Money value={selling - cost} />}</td>
                <td className="ui-num">{percent === null ? "—" : <span className={`sk-food-cost is-${level}`}>{percent.toLocaleString("vi-VN")}%<small>{level ? levelText[level] : ""}</small></span>}</td>
                <td>{dish.method === "recipe" ? <span className="ui-badge">Theo công thức</span> : <small>Nhập tay</small>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty"><b>Chưa có món nào có công thức</b><p>Ghi công thức cho món để thấy giá vốn thật theo giá nhập kho.</p>
            <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/recipes?filter=missing">Chọn món để ghi công thức</Link></div>
        )}
      </section>

      <section className="ui-card" aria-labelledby="sk-costs-ingredients">
        <div className="ui-card-head"><h2 id="sk-costs-ingredients">Giá nguyên liệu đang dùng để tính</h2><span className="ui-hint">Theo đơn vị tồn kho</span></div>
        <p className="sk-note">Thứ tự ưu tiên: giá vốn bình quân khi còn tồn, rồi giá của lần nhập gần nhất, rồi giá mua tham khảo.</p>
        {ingredients.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Nguyên liệu</th><th>Nhóm</th><th className="ui-num">Giá 1 đơn vị</th><th>Lấy từ</th><th className="ui-num">Dùng trong</th></tr></thead>
            <tbody>{ingredients.map((item) => (
              <tr key={item.id}>
                <td><Link className="ui-link" href={`/dashboard/stock/ingredients/${item.id}`}>{item.name}</Link><small>{item.code}{item.active ? "" : " · ngừng dùng"}</small></td>
                <td>{item.category || "—"}</td>
                <td className="ui-num">{item.unit_cost === null ? <span className="sk-diff-minus">Chưa có giá</span> : formatUnitCost(Number(item.unit_cost), item.unit)}</td>
                <td>{costSourceLabel(item.cost_source)}</td>
                <td className="ui-num">{item.used_in ? `${item.used_in} công thức` : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="sk-note">Kho chưa có nguyên liệu nào.</p>}
      </section>
    </main>
  );
}
