import type { Metadata } from "next";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { dishUnitMargin } from "@/lib/finance";
import { foodCostLevel, foodCostPercent } from "@/lib/inventory";
import ConfirmButton from "../../../../finance/confirm-button";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../../stock-data";
import StockDialog from "../../../stock-dialog";
import { Money, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../../../stock-ui";
import { deleteRecipe, setDishCosting } from "../../actions";
import { RecipeLinesTable, RecipeVersions, editorLines, loadRecipeOptions, recipeMigrationText, type RecipePage } from "../../recipe-data";
import RecipeForm from "../../recipe-form";

export const metadata: Metadata = { title: "Công thức món | GrowDesk" };

const messages = {
  ...stockMessages,
  "costing-recipe": { text: "Giá vốn ở Tài chính giờ tự tính theo công thức này.", tone: "success" as const },
  "costing-direct": { text: "Giá vốn ở Tài chính giờ là số bạn nhập tay.", tone: "success" as const },
  "missing-price": { text: "Còn nguyên liệu chưa có giá. Nhập kho hoặc ghi giá tham khảo cho nguyên liệu đó trước.", tone: "error" as const },
  "prep-in-use": { text: "Bán thành phẩm đang được dùng trong công thức khác nên chưa xóa được.", tone: "error" as const },
};
const back = { href: "/dashboard/stock/recipes", label: "Công thức món" };

/* One dish: its recipe per portion, the cost it gives, the versions, and (owner) whether Finance uses it. */
export default async function DishRecipePage({ params, searchParams }: {
  params: Promise<{ productId: string }>; searchParams: Promise<{ message?: string; add?: string }>;
}) {
  const { productId } = await params;
  const path = `/dashboard/stock/recipes/dishes/${productId}`;
  const access = await requireStockPage("/dashboard/stock/recipes");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const notice = messages[(query.message ?? "") as keyof typeof messages];
  const failed = (text: string) => <StockError header={<StockHeader title="Công thức món" active="/dashboard/stock/recipes" back={back} description="" />} text={text} />;
  if (!uuidPattern.test(productId)) return failed("Không tìm thấy món này.");

  const { data, error } = await supabase.rpc("inventory_recipe", { p_store: store.id, p_recipe: null, p_product: productId });
  if (error || !data) {
    const failure = stockFailure(error);
    return failed(error?.code === "P0002" ? "Không tìm thấy món này trong thực đơn." : failure === "migration" ? recipeMigrationText : stockErrorText[failure]);
  }
  const page = data as RecipePage;
  const product = page.product!;
  const recipe = page.recipe;
  const canSeeCost = page.can_see_cost;
  const recipeOptions = await loadRecipeOptions(supabase, store.id, recipe?.lines ?? []);

  const selling = dishUnitMargin(Number(product.price_vnd), product.sale_price_vnd === null ? null : Number(product.sale_price_vnd), null).selling;
  const cost = recipe && !recipe.missing && recipe.cost !== null ? Math.round(Number(recipe.cost)) : null;
  const percent = foodCostPercent(cost, selling);
  const level = foodCostLevel(percent);
  const method = page.costing?.method ?? "direct";

  const editor = (
    <StockDialog wide trigger={recipe ? "Sửa công thức" : "+ Tạo công thức"} triggerClassName={recipe ? "fi-button is-ghost" : "fi-button"}
      title={recipe ? `Sửa công thức: ${product.name}` : `Công thức: ${product.name}`} detailBase="/dashboard/stock/recipes/dishes" openOnLoad={query.add === "1"}
      description="Định lượng cho một phần. Hao hụt là phần bỏ đi khi sơ chế (vỏ, xương, rơi vãi); giá vốn tính trên lượng đã cộng hao hụt.">
      {recipeOptions.error ? <p className="admin-error" role="alert">Chưa tải được danh sách nguyên liệu cho công thức.</p>
        : recipeOptions.options.length ? (
          <RecipeForm key={recipe?.version ?? 0} target={{ kind: "dish", productId, sellingPrice: selling }} canSeeCost={canSeeCost} options={recipeOptions.options}
            initial={{ name: "", yieldQty: "1", yieldUnit: "phần", note: recipe?.note ?? "", version: recipe?.version ?? null, lines: recipe ? editorLines(recipe.lines) : [] }} />
        ) : <div className="fi-empty"><b>Chưa có nguyên liệu nào</b><p>Thêm nguyên liệu vào kho trước, rồi quay lại ghi công thức.</p>
          <Link className="fi-button" href="/dashboard/stock/ingredients?add=1">+ Thêm nguyên liệu</Link></div>}
    </StockDialog>
  );

  return (
    <main className="admin-content fi-page">
      <StockHeader title={product.name} active="/dashboard/stock/recipes" back={back} actions={editor}
        description={`${product.category ?? "Chưa phân loại"}${product.status !== "active" ? " · Nháp" : ""}${recipe ? ` · Phiên bản ${recipe.version}, sửa ${formatTime(recipe.updated_at)}${recipe.updated_by_name ? ` bởi ${recipe.updated_by_name}` : ""}` : ""}`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}

      {canSeeCost && recipe && (
        <section className="fi-kpis st-recipe-kpis" aria-label="Giá vốn món">
          <div className="fi-kpi"><span>Giá bán</span><strong><Money value={selling} /></strong></div>
          <div className="fi-kpi"><span>Giá vốn một phần</span><strong>{cost === null ? <span className="st-diff-minus">Thiếu giá {recipe.missing} dòng</span> : <Money value={cost} />}</strong></div>
          <div className="fi-kpi"><span>Lãi gộp một phần</span><strong>{cost === null ? "—" : <Money value={selling - cost} />}</strong></div>
          <div className="fi-kpi"><span>Tỷ lệ giá vốn</span><strong>{percent === null ? "—" : <span className={`st-food-cost is-${level}`}>{percent.toLocaleString("vi-VN")}%</span>}</strong>
            <small>{level === "high" ? "Cao: thường nên dưới 35%" : level === "watch" ? "Hơi cao, nên xem lại" : percent === null ? "" : "Trong mức thường gặp"}</small></div>
        </section>
      )}

      <section className="fi-card" aria-label="Công thức">
        <h2 className="fi-card-title">Định lượng cho một phần</h2>
        {recipe && recipe.lines.length ? (
          <>
            <RecipeLinesTable lines={recipe.lines} canSeeCost={canSeeCost} total={recipe.cost === null ? null : Number(recipe.cost)} missing={recipe.missing} totalLabel="Giá vốn một phần" />
            {recipe.note && <p className="fi-note">{recipe.note}</p>}
          </>
        ) : (
          <div className="fi-empty"><b>Món này chưa có công thức</b>
            <p>Ghi định lượng nguyên liệu cho một phần để biết giá vốn thật của món, theo giá nhập kho mới nhất.</p></div>
        )}
      </section>

      {isOwner && recipe && (
        <section className="fi-card" aria-label="Giá vốn ở Tài chính">
          <h2 className="fi-card-title">Giá vốn dùng cho báo cáo lợi nhuận</h2>
          {method === "recipe" ? (
            <>
              <p className="fi-note">Đang <b>tự tính theo công thức</b>: mỗi lần sửa công thức hoặc nhập kho làm đổi giá nguyên liệu, giá vốn của món được cập nhật. Đơn đã ghi nhận giữ nguyên giá vốn lúc bán.</p>
              <form action={setDishCosting} className="st-inline-form">
                <input type="hidden" name="product_id" value={productId} />
                <input type="hidden" name="method" value="direct" />
                <ConfirmButton className="fi-button is-ghost" message="Chuyển về nhập tay? Giá vốn giữ số hiện tại và không tự cập nhật theo công thức nữa.">Chuyển về nhập tay</ConfirmButton>
              </form>
            </>
          ) : (
            <>
              <p className="fi-note">Đang dùng <b>giá nhập tay</b>{page.costing?.unit_cost_vnd !== null && page.costing?.unit_cost_vnd !== undefined ? <>: <Money value={Number(page.costing.unit_cost_vnd)} /></> : " (chưa nhập)"}.
                Chọn tự tính để giá vốn của món luôn theo công thức và giá nhập kho.</p>
              <form action={setDishCosting} className="st-inline-form">
                <input type="hidden" name="product_id" value={productId} />
                <input type="hidden" name="method" value="recipe" />
                {cost === null ? <button type="button" className="fi-button" disabled title="Còn nguyên liệu chưa có giá">Tự tính theo công thức</button>
                  : <ConfirmButton className="fi-button" message={`Dùng giá vốn theo công thức (${cost.toLocaleString("vi-VN")}đ) cho báo cáo lợi nhuận? Đơn đã ghi nhận không đổi.`}>Tự tính theo công thức</ConfirmButton>}
              </form>
            </>
          )}
        </section>
      )}

      {recipe && (
        <section className="fi-card" aria-label="Lịch sử phiên bản">
          <h2 className="fi-card-title">Lịch sử phiên bản</h2>
          <RecipeVersions versions={page.versions ?? []} current={recipe.version} />
          <form action={deleteRecipe} className="st-inline-form st-danger-zone">
            <input type="hidden" name="id" value={recipe.id} />
            <input type="hidden" name="back" value={path} />
            <input type="hidden" name="kind" value="dish" />
            <ConfirmButton message={`Xóa công thức của ${product.name}? Lịch sử phiên bản cũng bị xóa.${method === "recipe" ? " Giá vốn ở Tài chính chuyển về nhập tay, giữ số hiện tại." : ""}`}>Xóa công thức</ConfirmButton>
          </form>
        </section>
      )}
    </main>
  );
}
