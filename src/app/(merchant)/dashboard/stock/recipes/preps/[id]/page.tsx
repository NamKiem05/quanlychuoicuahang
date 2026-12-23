import type { Metadata } from "next";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { formatQuantity } from "@/lib/inventory";
import ConfirmButton from "../../../../finance/confirm-button";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../../stock-data";
import StockDialog from "../../../stock-dialog";
import { Money, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../../../stock-ui";
import { deleteRecipe, setPrepActive } from "../../actions";
import { RecipeLinesTable, RecipeVersions, editorLines, loadRecipeOptions, recipeMigrationText, type RecipePage } from "../../recipe-data";
import RecipeForm from "../../recipe-form";

export const metadata: Metadata = { title: "Bán thành phẩm | GrowDesk" };

const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  ...stockMessages,
  "prep-in-use": { text: "Bán thành phẩm đang được dùng trong công thức khác nên chưa xóa được. Bỏ nó khỏi các công thức đó, hoặc chọn Ngừng dùng.", tone: "error" },
};
const back = { href: "/dashboard/stock/recipes?view=preps", label: "Bán thành phẩm" };

/* One semi-finished item (broth, sauce): what one batch takes, what it yields, and where it is used. */
export default async function PrepPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const { id } = await params;
  const path = `/dashboard/stock/recipes/preps/${id}`;
  const access = await requireStockPage("/dashboard/stock/recipes");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const notice = messages[query.message ?? ""];
  const failed = (text: string) => <StockError header={<StockHeader title="Bán thành phẩm" active="/dashboard/stock/recipes" back={back} description="" />} text={text} />;
  if (!uuidPattern.test(id)) return failed("Không tìm thấy bán thành phẩm này.");

  const { data, error } = await supabase.rpc("inventory_recipe", { p_store: store.id, p_recipe: id, p_product: null });
  if (error || !data) {
    const failure = stockFailure(error);
    return failed(error?.code === "P0002" ? "Không tìm thấy bán thành phẩm này." : failure === "migration" ? recipeMigrationText : stockErrorText[failure]);
  }
  const page = data as RecipePage;
  const prep = page.recipe!;
  const canSeeCost = page.can_see_cost;
  const usedIn = page.used_in ?? [];
  const recipeOptions = await loadRecipeOptions(supabase, store.id, prep.lines, prep.id);
  const batchCost = prep.missing || prep.cost === null ? null : Number(prep.cost);
  const yieldQty = Number(prep.yield_qty);

  const editor = (
    <StockDialog wide trigger="Sửa công thức" triggerClassName="fi-button is-ghost" title={`Sửa: ${prep.name}`} detailBase="/dashboard/stock/recipes/preps"
      description="Định lượng cho một mẻ và sản lượng mẻ đó cho ra. Món dùng bán thành phẩm tính giá vốn theo từng đơn vị sản lượng.">
      {recipeOptions.error ? <p className="admin-error" role="alert">Chưa tải được danh sách nguyên liệu cho công thức.</p>
        : <RecipeForm key={prep.version} target={{ kind: "prep", id: prep.id, requestKey: null }} canSeeCost={canSeeCost} options={recipeOptions.options}
          initial={{ name: prep.name ?? "", yieldQty: formatQuantity(prep.yield_qty), yieldUnit: prep.yield_unit, note: prep.note, version: prep.version, lines: editorLines(prep.lines) }} />}
    </StockDialog>
  );

  return (
    <main className="admin-content fi-page">
      <StockHeader title={prep.name ?? "Bán thành phẩm"} active="/dashboard/stock/recipes" back={back} actions={editor}
        description={`Mỗi mẻ cho ${formatQuantity(prep.yield_qty)} ${prep.yield_unit}${prep.active ? "" : " · Đã ngừng dùng"} · Phiên bản ${prep.version}, sửa ${formatTime(prep.updated_at)}${prep.updated_by_name ? ` bởi ${prep.updated_by_name}` : ""}`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}

      {canSeeCost && (
        <section className="fi-kpis st-recipe-kpis" aria-label="Giá vốn bán thành phẩm">
          <div className="fi-kpi"><span>Sản lượng một mẻ</span><strong>{formatQuantity(prep.yield_qty)} {prep.yield_unit}</strong></div>
          <div className="fi-kpi"><span>Giá vốn một mẻ</span><strong>{batchCost === null ? <span className="st-diff-minus">Thiếu giá {prep.missing} dòng</span> : <Money value={Math.round(batchCost)} />}</strong></div>
          <div className="fi-kpi"><span>Giá vốn 1 {prep.yield_unit}</span><strong>{batchCost === null ? "—" : <Money value={Math.round(batchCost / yieldQty)} />}</strong></div>
        </section>
      )}

      <section className="fi-card" aria-label="Công thức">
        <h2 className="fi-card-title">Định lượng cho một mẻ</h2>
        <RecipeLinesTable lines={prep.lines} canSeeCost={canSeeCost} total={prep.cost === null ? null : Number(prep.cost)} missing={prep.missing} totalLabel="Giá vốn một mẻ" />
        {prep.note && <p className="fi-note">{prep.note}</p>}
      </section>

      <section className="fi-card" aria-label="Được dùng trong">
        <h2 className="fi-card-title">Được dùng trong <small>{usedIn.length} công thức</small></h2>
        {usedIn.length ? (
          <ul className="st-used-in">{usedIn.map((item) => (
            <li key={item.recipe_id}><Link className="fi-link" href={item.kind === "dish" ? `/dashboard/stock/recipes/dishes/${item.product_id}` : `/dashboard/stock/recipes/preps/${item.recipe_id}`}>{item.name}</Link>
              <small>{item.kind === "dish" ? "Món" : "Bán thành phẩm"}</small></li>
          ))}</ul>
        ) : <p className="fi-note">Chưa có công thức nào dùng bán thành phẩm này.</p>}
      </section>

      <section className="fi-card" aria-label="Lịch sử phiên bản">
        <h2 className="fi-card-title">Lịch sử phiên bản</h2>
        <RecipeVersions versions={page.versions ?? []} current={prep.version} />
        <div className="st-inline-form st-danger-zone">
          <form action={setPrepActive}>
            <input type="hidden" name="id" value={prep.id} />
            <input type="hidden" name="active" value={prep.active ? "false" : "true"} />
            <button type="submit" className="fi-button is-ghost">{prep.active ? "Ngừng dùng" : "Dùng lại"}</button>
          </form>
          <form action={deleteRecipe}>
            <input type="hidden" name="id" value={prep.id} />
            <input type="hidden" name="back" value={path} />
            <input type="hidden" name="kind" value="prep" />
            <ConfirmButton message={`Xóa bán thành phẩm ${prep.name}? Lịch sử phiên bản cũng bị xóa.`}>Xóa</ConfirmButton>
          </form>
        </div>
        {!prep.active && <p className="fi-note">Đã ngừng dùng: không còn hiện khi chọn nguyên liệu cho công thức mới; công thức đang dùng vẫn tính giá như cũ.</p>}
      </section>
    </main>
  );
}
