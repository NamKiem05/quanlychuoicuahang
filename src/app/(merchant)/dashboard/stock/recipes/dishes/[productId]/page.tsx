import StatCard from "@/components/ui/stat-card";
import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { dishUnitMargin } from "@/lib/finance";
import { foodCostLevel, foodCostPercent } from "@/lib/inventory";
import ConfirmButton from "@/components/ui/confirm-submit";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../../stock-data";
import StockDialog from "../../../stock-dialog";
import { Money, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../../../stock-ui";
import { deleteRecipe } from "../../actions";
import { RecipeLinesTable, RecipeVersions, editorLines, loadRecipeOptions, recipeMigrationText, type RecipePage } from "../../recipe-data";
import RecipeForm from "../../recipe-form";

export const metadata: Metadata = { title: "Công thức món | GrowDesk" };

const messages = {
  ...stockMessages,
  "prep-in-use": { text: "Bán thành phẩm đang được dùng trong công thức khác nên chưa xóa được.", tone: "error" as const },
};
const back = { href: "/dashboard/stock/recipes", label: "Công thức món" };

/* One dish: its recipe per portion, the cost it gives (the dish cost in Tài chính, 202612260008), the versions. */
export default async function DishRecipePage({ params, searchParams }: {
  params: Promise<{ productId: string }>; searchParams: Promise<{ message?: string; add?: string }>;
}) {
  const { productId } = await params;
  const path = `/dashboard/stock/recipes/dishes/${productId}`;
  const access = await requireStockPage("/dashboard/stock/recipes");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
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

  const editor = (
    <StockDialog wide trigger={recipe ? "Sửa công thức" : "Tạo công thức"} triggerClassName={recipe ? "ui-btn" : "ui-btn ui-btn-primary"}
      title={recipe ? `Sửa công thức: ${product.name}` : `Công thức: ${product.name}`} detailBase="/dashboard/stock/recipes/dishes" openOnLoad={query.add === "1"}
      description="Định lượng cho một phần. Hao hụt là phần bỏ đi khi sơ chế (vỏ, xương, rơi vãi); giá vốn tính trên lượng đã cộng hao hụt.">
      {recipeOptions.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh sách nguyên liệu cho công thức.</p>
        : recipeOptions.options.length ? (
          <RecipeForm key={recipe?.version ?? 0} target={{ kind: "dish", productId, sellingPrice: selling }} canSeeCost={canSeeCost} options={recipeOptions.options}
            initial={{ name: "", yieldQty: "1", yieldUnit: "phần", note: recipe?.note ?? "", version: recipe?.version ?? null, lines: recipe ? editorLines(recipe.lines) : [] }} />
        ) : <div className="ui-empty"><b>Chưa có nguyên liệu nào</b><p>Thêm nguyên liệu vào kho trước, rồi quay lại ghi công thức.</p>
          <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/ingredients?add=1"><SidebarIcon name="plus" />Thêm nguyên liệu</Link></div>}
    </StockDialog>
  );

  return (
    <main className="admin-content sk-page">
      <StockHeader title={product.name} active="/dashboard/stock/recipes" back={back} actions={editor}
        description={`${product.category ?? "Chưa phân loại"}${product.status !== "active" ? " · Nháp" : ""}${recipe ? ` · Phiên bản ${recipe.version}, sửa ${formatTime(recipe.updated_at)}${recipe.updated_by_name ? ` bởi ${recipe.updated_by_name}` : ""}` : ""}`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}

      {canSeeCost && recipe && (
        <section className="ui-stats" aria-label="Giá vốn món">
          <StatCard label="Giá bán" value={<Money value={selling} />} />
          <StatCard label="Giá vốn một phần" value={cost === null ? <span className="sk-diff-minus">Thiếu giá {recipe.missing} dòng</span> : <Money value={cost} />} />
          <StatCard label="Lãi gộp một phần" value={cost === null ? "—" : <Money value={selling - cost} />} />
          <StatCard label="Tỷ lệ giá vốn" value={<>{percent === null ? "—" : <span className={`sk-food-cost is-${level}`}>{percent.toLocaleString("vi-VN")}%</span>}</>} note={level === "high" ? "Cao: thường nên dưới 35%" : level === "watch" ? "Hơi cao, nên xem lại" : percent === null ? "" : "Trong mức thường gặp"} />
        </section>
      )}

      <section className="ui-card" aria-label="Công thức">
        <div className="ui-card-head"><h2>Định lượng cho một phần</h2></div>
        {recipe && recipe.lines.length ? (
          <>
            <RecipeLinesTable lines={recipe.lines} canSeeCost={canSeeCost} total={recipe.cost === null ? null : Number(recipe.cost)} missing={recipe.missing} totalLabel="Giá vốn một phần" />
            {recipe.note && <p className="sk-note">{recipe.note}</p>}
          </>
        ) : (
          <div className="ui-empty"><b>Món này chưa có công thức</b>
            <p>Ghi định lượng nguyên liệu cho một phần để biết giá vốn thật của món, theo giá nhập kho mới nhất.</p></div>
        )}
      </section>

      {canSeeCost && recipe && (
        <p className="sk-note sk-recipe-finance">{cost === null
          ? <>Còn nguyên liệu chưa có giá, nên món chưa có giá vốn và báo cáo lợi nhuận sẽ cảnh báo. Nhập kho hoặc ghi giá tham khảo cho nguyên liệu đó.</>
          : <>Báo cáo lợi nhuận dùng giá vốn này cho các đơn bán từ bây giờ và tự cập nhật khi công thức hoặc giá nhập thay đổi. Đơn đã bán giữ giá vốn lúc bán.</>}</p>
      )}

      {recipe && (
        <section className="ui-card" aria-label="Lịch sử phiên bản">
          <div className="ui-card-head"><h2>Lịch sử phiên bản</h2></div>
          <RecipeVersions versions={page.versions ?? []} current={recipe.version} />
          <form action={deleteRecipe} className="sk-inline-form sk-danger-zone">
            <input type="hidden" name="id" value={recipe.id} />
            <input type="hidden" name="back" value={path} />
            <input type="hidden" name="kind" value="dish" />
            <ConfirmButton className="ui-btn ui-btn-danger-quiet" danger message={`Xóa công thức của ${product.name}? Lịch sử phiên bản cũng bị xóa, và món sẽ chưa có giá vốn cho tới khi có công thức mới.`}>Xóa công thức</ConfirmButton>
          </form>
        </section>
      )}
    </main>
  );
}
