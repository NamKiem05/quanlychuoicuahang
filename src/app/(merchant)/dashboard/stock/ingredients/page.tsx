import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { formatQuantity, ingredientFilters, ingredientImageBucket, readIngredientFilter } from "@/lib/inventory";
import { loadWarehouses, requireStockPage, signedImages, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import { LevelBadge, Money, Pager, Qty, StockError, StockHeader, StockNotice, Thumb, stockMessages } from "../stock-ui";
import StockDialog from "../stock-dialog";
import IngredientForm from "./ingredient-form";
import IngredientImporter from "./import/ingredient-importer";

export const metadata: Metadata = { title: "Nguyên liệu | GrowDesk" };

const pageSize = 30;
type Search = { q?: string; category?: string; filter?: string; warehouse?: string; page?: string; message?: string; add?: string; import?: string };
type Row = {
  id: string; code: string; name: string; category: string; image_path: string | null; base_unit: string; purchase_unit: string | null;
  purchase_factor: number | null; min_stock: number; active: boolean; qty: number; reserved?: number; reference_price: number | null; average_cost: number | null; value: number | null;
};
type List = { total: number; categories: string[]; counts: Record<"active" | "inactive" | "low" | "out", number>; can_see_cost: boolean; rows: Row[] };

export default async function IngredientsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireStockPage("/dashboard/stock/ingredients");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const search = String(query.q ?? "").trim().slice(0, 100);
  const category = String(query.category ?? "").trim().slice(0, 60);
  const filter = readIngredientFilter(query.filter);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = stockMessages[query.message ?? ""];
  // Stock of one warehouse (?warehouse=), only among the store's own; the database checks it again.
  const loadList = (warehouseId: string | null) => supabase.rpc("inventory_ingredients_list", {
    p_store: store.id, p_search: search, p_category: category, p_filter: filter, p_limit: pageSize, p_offset: (page - 1) * pageSize,
    p_warehouse: warehouseId,
  });
  // Without a warehouse in the address the list does not wait for the warehouses.
  const [warehouses, wholeStore] = await Promise.all([loadWarehouses(supabase, store.id), query.warehouse ? null : loadList(null)]);
  const warehouse = warehouses.rows.find((row) => row.id === query.warehouse) ?? null;
  const href = (changes: Record<string, string | number>) => {
    const values = { q: search, category, filter, warehouse: warehouse?.id ?? "", page, ...changes };
    const params = new URLSearchParams(Object.entries(values)
      .filter(([key, value]) => value !== "" && !(key === "page" && Number(value) === 1) && !(key === "filter" && value === "active"))
      .map(([key, value]) => [key, String(value)]));
    const text = params.toString();
    return `/dashboard/stock/ingredients${text ? `?${text}` : ""}`;
  };

  // The add dialog suggests the list's categories (none when the list could not be read). Its form is
  // keyed on the number of ingredients, so it comes back empty once one is added.
  const header = (categories: string[], ingredientCount = 0) => <StockHeader title="Nguyên liệu" active="/dashboard/stock/ingredients" actions={<>
    <StockDialog wide trigger="Nhập từ Excel" triggerClassName="ui-btn" title="Nhập nguyên liệu từ Excel" detailBase="/dashboard/stock/ingredients"
      openOnLoad={query.import === "1"} description="Thêm nhiều nguyên liệu cùng lúc từ file .xlsx hoặc .csv. Bạn xem trước từng dòng rồi mới xác nhận.">
      <IngredientImporter storeId={store.id} />
    </StockDialog>
    <StockDialog trigger={<><SidebarIcon name="plus" />Thêm nguyên liệu</>} title="Thêm nguyên liệu" detailBase="/dashboard/stock/ingredients" openOnLoad={query.add === "1"}
      description="Tồn kho bắt đầu từ 0. Ghi tồn đầu kỳ bằng một phiếu kiểm kê, hoặc tạo phiếu nhập khi mua hàng.">
      <IngredientForm key={ingredientCount} storeId={store.id} canSeeCost={isOwner} categories={categories} initial={{
        id: null, code: "", name: "", category: "", baseUnit: "", purchaseUnit: "", purchaseFactor: null, referencePrice: null,
        minStock: 0, note: "", imagePath: null, imageUrl: null, lockedUnit: false,
      }} />
    </StockDialog>
  </>} description="Danh sách nguyên liệu, đơn vị quy đổi và tồn kho hiện tại. Tồn kho chỉ thay đổi qua phiếu nhập, phiếu xuất và kiểm kê." />;
  const { data, error } = wholeStore ?? await loadList(warehouse?.id ?? null);
  if (error || !data) return <StockError header={header([])} text={stockErrorText[stockFailure(error)]} />;
  const list = data as List;
  const images = await signedImages(supabase, ingredientImageBucket, list.rows.map((row) => row.image_path));
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));
  const filtered = Boolean(search || category || filter !== "active" || warehouse);
  const chipCount = (key: keyof typeof ingredientFilters) => key === "all" ? null : Number(list.counts[key] ?? 0);

  return (
    <main className="admin-content sk-page">
      {header(list.categories, Number(list.counts.active ?? 0) + Number(list.counts.inactive ?? 0))}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="ui-card" aria-label="Danh sách nguyên liệu">
        {warehouse && <p className="sk-note sk-warehouse-note">Đang xem tồn tại kho <b>{warehouse.name}</b>. Tình trạng và giá trị tồn tính theo kho này. <Link className="ui-link" href={href({ warehouse: "", page: 1 })}>Xem tất cả kho</Link></p>}
        <div className="ui-segmented" role="group" aria-label="Lọc theo tình trạng">
          {(Object.keys(ingredientFilters) as (keyof typeof ingredientFilters)[]).map((key) => (
            <Link key={key} href={href({ filter: key, page: 1 })} aria-current={filter === key ? "true" : undefined}>
              {ingredientFilters[key]}{chipCount(key) !== null && <span>{chipCount(key)}</span>}
            </Link>
          ))}
        </div>
        <form className="sk-filters" method="get" role="search">
          {filter !== "active" && <input type="hidden" name="filter" value={filter} />}
          {warehouses.rows.length > 1 && (
            <label className="ui-field"><span>Kho</span>
              <select className="ui-select" name="warehouse" defaultValue={warehouse?.id ?? ""}>
                <option value="">Tất cả kho</option>
                {warehouses.rows.map((row) => <option key={row.id} value={row.id}>{row.name}{row.active ? "" : " (ngừng dùng)"}</option>)}
              </select></label>
          )}
          <label className="sk-search"><span className="sr-only">Tìm nguyên liệu</span>
            <input className="ui-input" name="q" defaultValue={search} maxLength={100} placeholder="Tìm theo tên hoặc mã" autoComplete="off" /></label>
          {list.categories.length > 0 && (
            <label className="ui-field"><span>Nhóm</span>
              <select className="ui-select" name="category" defaultValue={category}>
                <option value="">Tất cả nhóm</option>
                {list.categories.map((name) => <option key={name} value={name}>{name}</option>)}
              </select></label>
          )}
          <button type="submit" className="ui-btn">Lọc</button>
          {filtered && <Link className="ui-link" href="/dashboard/stock/ingredients">Xóa bộ lọc</Link>}
        </form>

        {list.rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr>
              <th>Nguyên liệu</th><th>Nhóm</th><th className="ui-num">Tồn kho</th><th className="ui-num">Tối thiểu</th><th>Tình trạng</th>
              {list.can_see_cost && <><th className="ui-num">Giá mua tham khảo</th><th className="ui-num">Giá trị tồn</th></>}
            </tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><div className="sk-name"><Thumb url={images.get(row.image_path ?? "")} name={row.name} />
                  <div><Link href={`/dashboard/stock/ingredients/${row.id}`}>{row.name}</Link>
                    <span className="sk-code">{row.code}{row.purchase_unit && row.purchase_factor ? ` · 1 ${row.purchase_unit} = ${formatQuantity(row.purchase_factor)} ${row.base_unit}` : ""}</span></div></div></td>
                <td>{row.category ? <span className="ui-badge">{row.category}</span> : <small>—</small>}</td>
                <td className="ui-num"><Qty value={Number(row.qty)} unit={row.base_unit} />
                  {Number(row.reserved ?? 0) > 0 && <small>Giữ chỗ {formatQuantity(Number(row.reserved))} · Khả dụng {formatQuantity(Number(row.qty) - Number(row.reserved))} {row.base_unit}</small>}</td>
                <td className="ui-num">{Number(row.min_stock) > 0 ? <Qty value={Number(row.min_stock)} unit={row.base_unit} /> : <small>—</small>}</td>
                <td>{row.active ? <LevelBadge qty={Number(row.qty)} minStock={Number(row.min_stock)} /> : <span className="ui-badge">Ngừng dùng</span>}</td>
                {list.can_see_cost && <>
                  <td className="ui-num">{row.reference_price === null ? <small>—</small> : <><Money value={Number(row.reference_price)} /><small>/{row.purchase_unit ?? row.base_unit}</small></>}</td>
                  <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>
                </>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty">
            <b>{filtered ? "Không có nguyên liệu nào khớp bộ lọc" : "Chưa có nguyên liệu nào"}</b>
            <p>{filtered ? "Hãy đổi từ khóa, nhóm hoặc tình trạng." : "Bấm \u201cThêm nguyên liệu\u201d để thêm nguyên liệu quán thường mua: thịt, rau, gia vị, bao bì… hoặc nhập cả danh sách từ Excel."}</p>
            {!filtered && <div><Link className="ui-btn" href="/dashboard/stock/ingredients?import=1">Nhập từ Excel</Link></div>}
          </div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="nguyên liệu" href={(target) => href({ page: target })} />
      </section>
    </main>
  );
}
