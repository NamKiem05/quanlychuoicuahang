import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { dishUnitMargin } from "@/lib/finance";
import { foodCostLevel, foodCostPercent, formatQuantity } from "@/lib/inventory";
import { requireStockPage, stockFailure, stockNotices } from "../stock-data";
import StockDialog from "../stock-dialog";
import { Money, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../stock-ui";
import { RecipeViews, loadRecipeOptions, recipeMigrationText } from "./recipe-data";
import RecipeForm from "./recipe-form";

export const metadata: Metadata = { title: "Công thức món | GrowDesk" };

type Dish = {
  product_id: string; name: string; status: string; category: string | null; price_vnd: number; sale_price_vnd: number | null;
  recipe_id: string | null; version: number | null; updated_at: string | null; lines: number; method: "direct" | "recipe" | null;
  recipe_cost: number | null; missing: number | null; unit_cost_vnd: number | null;
};
type Prep = {
  id: string; name: string; yield_qty: number; yield_unit: string; active: boolean; version: number; updated_at: string;
  lines: number; used_in: number; batch_cost: number | null; missing: number;
};
type Overview = { can_see_cost: boolean; dishes: Dish[]; preps: Prep[] };

const messages = {
  ...stockMessages,
  "recipe-deleted": { text: "Đã xóa công thức.", tone: "success" as const },
  "prep-in-use": { text: "Bán thành phẩm đang được dùng trong công thức khác nên chưa xóa được.", tone: "error" as const },
};
const levelText = { high: "Cao", watch: "Cần xem", ok: "Ổn" } as const;

/*
 * Recipes: what goes into one portion of each dish, and the semi-finished items (broth, sauce) made in
 * batches. Kitchen and managers edit quantities; the owner also sees the cost and the food-cost share.
 */
export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ view?: string; filter?: string; message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/recipes");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const view = query.view === "preps" ? "preps" : "dishes";
  const notice = messages[(query.message ?? "") as keyof typeof messages];
  const description = view === "preps"
    ? "Nước dùng, nước sốt… nấu theo mẻ. Ghi công thức một lần rồi dùng lại trong công thức món."
    : "Ghi mỗi món dùng bao nhiêu nguyên liệu cho một phần. Giá vốn của món chỉ tính từ công thức này và giá nhập kho.";

  const [{ data, error }, recipeOptions] = await Promise.all([
    supabase.rpc("inventory_recipes_overview", { p_store: store.id }),
    view === "preps" ? loadRecipeOptions(supabase, store.id) : Promise.resolve(null),
  ]);
  if (error || !data) {
    const failure = stockFailure(error);
    return <StockError header={<StockHeader title="Công thức món" active="/dashboard/stock/recipes" description={description} />}
      text={failure === "migration" ? recipeMigrationText : failure === "forbidden" ? "Bạn không có quyền xem công thức của quán này." : "Chưa tải được công thức. Vui lòng tải lại trang."} />;
  }
  const overview = data as Overview;
  const canSeeCost = overview.can_see_cost;

  const addPrep = view === "preps" && recipeOptions ? (
    <StockDialog wide trigger={<><SidebarIcon name="plus" />Thêm bán thành phẩm</>} title="Thêm bán thành phẩm" detailBase="/dashboard/stock/recipes/preps" openOnLoad={query.add === "1"}
      description="Nước dùng, nước sốt, thịt ướp… làm theo mẻ rồi dùng trong công thức món.">
      <RecipeForm key={overview.preps.length} target={{ kind: "prep", id: null, requestKey: randomUUID() }} canSeeCost={canSeeCost}
        options={recipeOptions.options} initial={{ name: "", yieldQty: "", yieldUnit: "lít", note: "", version: null, lines: [] }} />
    </StockDialog>
  ) : undefined;

  const dishes = overview.dishes;
  const withRecipe = dishes.filter((dish) => dish.recipe_id).length;
  const shown = query.filter === "missing" ? dishes.filter((dish) => !dish.recipe_id) : dishes;

  return (
    <main className="admin-content sk-page">
      <StockHeader title="Công thức món" active="/dashboard/stock/recipes" description={description} actions={addPrep} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <RecipeViews active={view} owner={isOwner} />

      {view === "dishes" ? (
        <section className="ui-card" aria-label="Công thức từng món">
          <div className="sk-filters">
            <p className="sk-note"><b>{withRecipe}/{dishes.length}</b> món đã có công thức. Bấm tên món để xem hoặc sửa.</p>
            <div className="ui-segmented" role="group" aria-label="Lọc món">
              <Link href="/dashboard/stock/recipes" aria-current={query.filter !== "missing" ? "true" : undefined}>Tất cả <span>{dishes.length}</span></Link>
              <Link href="/dashboard/stock/recipes?filter=missing" aria-current={query.filter === "missing" ? "true" : undefined}>Chưa có công thức <span>{dishes.length - withRecipe}</span></Link>
            </div>
          </div>
          {shown.length ? (
            <div className="ui-table-wrap"><table className="ui-table sk-recipe-list">
              <thead><tr><th>Món</th><th>Công thức</th>
                {canSeeCost && <><th className="ui-num">Giá bán</th><th className="ui-num">Giá vốn 1 phần</th><th className="ui-num">Tỷ lệ giá vốn</th></>}
              </tr></thead>
              <tbody>{shown.flatMap((dish, index) => {
                const selling = dishUnitMargin(Number(dish.price_vnd), dish.sale_price_vnd === null ? null : Number(dish.sale_price_vnd), null).selling;
                // The dish cost is its recipe's (202612260008): none until every line has a price.
                const cost = !dish.recipe_id || dish.recipe_cost === null || Number(dish.missing) > 0 ? null : Math.round(Number(dish.recipe_cost));
                const percent = foodCostPercent(cost, selling);
                const level = foodCostLevel(percent);
                const heading = index === 0 || shown[index - 1].category !== dish.category;
                return [
                  heading ? <tr key={`c-${dish.product_id}`} className="sk-group-row"><th colSpan={canSeeCost ? 5 : 2}>{dish.category ?? "Chưa phân loại"}</th></tr> : null,
                  <tr key={dish.product_id}>
                    <td><Link className="ui-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>{dish.name}</Link>{dish.status !== "active" && <small>Nháp</small>}</td>
                    <td>{dish.recipe_id ? <>{dish.lines} nguyên liệu{Number(dish.missing) > 0 && canSeeCost && <small className="sk-diff-minus">Thiếu giá {dish.missing} dòng</small>}
                      <small>Phiên bản {dish.version} · {formatTime(dish.updated_at)}</small></>
                      : <Link className="ui-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}?add=1`} aria-label={`Tạo công thức cho ${dish.name}`}>Tạo công thức</Link>}</td>
                    {canSeeCost && <>
                      <td className="ui-num"><Money value={selling} /></td>
                      <td className="ui-num">{cost === null ? "—" : <Money value={cost} />}
                        {Number(dish.missing) > 0 && dish.recipe_id ? <small className="sk-cost-warn">Thiếu giá nguyên liệu</small> : !dish.recipe_id && <small>Chưa có công thức</small>}</td>
                      <td className="ui-num">{percent === null ? "—" : <span className={`sk-food-cost is-${level}`}>{percent.toLocaleString("vi-VN")}%<small>{level ? levelText[level] : ""}</small></span>}</td>
                    </>}
                  </tr>,
                ];
              })}</tbody>
            </table></div>
          ) : null}
          {shown.length > 0 && canSeeCost && <p className="sk-note sk-recipe-legend">
            <b>Giá vốn 1 phần</b> chỉ tính từ công thức và giá nhập nguyên liệu. Món chưa có công thức, hoặc còn nguyên liệu chưa có giá, thì chưa có giá vốn và báo cáo lợi nhuận sẽ cảnh báo.
            {" "}<b>Tỷ lệ giá vốn</b> = giá vốn ÷ giá bán. Quán ăn thường giữ dưới 35%; từ 40% là Cao.
          </p>}
          {shown.length ? null : (
            <div className="ui-empty">{dishes.length ? <><b>Món nào cũng đã có công thức</b><p>Mở từng món để xem hoặc sửa định lượng.</p></>
              : <><b>Quán chưa có món nào</b><p>Thêm món vào thực đơn trước, rồi quay lại ghi công thức.</p><Link className="ui-btn ui-btn-primary" href="/dashboard/menu">Đến thực đơn</Link></>}</div>
          )}
        </section>
      ) : (
        <section className="ui-card" aria-label="Bán thành phẩm">
          {recipeOptions?.error && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh sách nguyên liệu cho công thức.</p>}
          {overview.preps.length ? (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>Bán thành phẩm</th><th className="ui-num">Sản lượng mỗi mẻ</th><th className="ui-num">Nguyên liệu</th><th className="ui-num">Dùng trong</th>
                {canSeeCost && <><th className="ui-num">Giá vốn 1 mẻ</th><th className="ui-num">Giá vốn 1 đơn vị</th></>}</tr></thead>
              <tbody>{overview.preps.map((prep) => (
                <tr key={prep.id}>
                  <td><Link className="ui-link" href={`/dashboard/stock/recipes/preps/${prep.id}`}>{prep.name}</Link>{!prep.active && <small>Ngừng dùng</small>}</td>
                  <td className="ui-num">{formatQuantity(prep.yield_qty)} {prep.yield_unit}</td>
                  <td className="ui-num">{prep.lines}</td>
                  <td className="ui-num">{prep.used_in ? `${prep.used_in} công thức` : "—"}</td>
                  {canSeeCost && <>
                    <td className="ui-num">{prep.missing ? <span className="sk-diff-minus">Thiếu giá</span> : <Money value={Math.round(Number(prep.batch_cost))} />}</td>
                    <td className="ui-num">{prep.missing ? "—" : <><Money value={Math.round(Number(prep.batch_cost) / Number(prep.yield_qty))} />/{prep.yield_unit}</>}</td>
                  </>}
                </tr>
              ))}</tbody>
            </table></div>
          ) : (
            <div className="ui-empty"><b>Chưa có bán thành phẩm nào</b>
              <p>Ghi công thức cho những thứ bếp nấu theo mẻ (nước dùng, nước sốt) để món dùng lại, giá vốn tính đến từng nguyên liệu.</p>
              <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/recipes?view=preps&add=1"><SidebarIcon name="plus" />Thêm bán thành phẩm</Link></div>
          )}
        </section>
      )}
    </main>
  );
}
