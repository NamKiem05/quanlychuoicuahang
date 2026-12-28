import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { formatQuantity, formatStock, ingredientImageBucket, isMovementKind, movementKinds } from "@/lib/inventory";
import ConfirmButton from "@/components/ui/confirm-submit";
import { requireStockPage, signedImages, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { LevelBadge, Money, Qty, StockError, StockHeader, StockNotice, Thumb, formatDay, formatTime, stockMessages } from "../../stock-ui";
import StockDialog from "../../stock-dialog";
import { setIngredientActive } from "../actions";
import IngredientForm from "../ingredient-form";

export const metadata: Metadata = { title: "Nguyên liệu | GrowDesk" };

type Ingredient = {
  id: string; code: string; name: string; category: string; image_path: string | null; base_unit: string; purchase_unit: string | null;
  purchase_factor: number | null; min_stock: number; active: boolean; note: string; qty: number; can_see_cost: boolean; locked_unit: boolean;
  reference_price: number | null; average_cost: number | null; value: number | null;
  warehouses?: { id: string; name: string; qty: number; value: number | null; average_cost: number | null }[];
  lots: { received_on: string; expiry_date: string | null; qty_received: number; qty_remaining: number; source: string; unit_cost: number | null; warehouse?: string | null }[];
  movements: { id: number; kind: string; occurred_on: string; created_at: string; qty_delta: number; qty_after: number; unit_cost: number | null; value_delta: number | null; document: string | null; warehouse?: string | null }[];
  prices: { old: number | null; new: number | null; source: string; at: string; by: string | null }[] | null;
};

export default async function IngredientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/ingredients/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/ingredients", label: "Nguyên liệu" };
  const [{ data, error }, listResult] = await Promise.all([
    supabase.rpc("inventory_ingredient", { p_store: store.id, p_id: id }),
    supabase.rpc("inventory_ingredients_list", { p_store: store.id, p_search: null, p_category: null, p_filter: "all", p_limit: 1, p_offset: 0 }),
  ]);
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Nguyên liệu" active="/dashboard/stock/ingredients" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const item = data as Ingredient;
  // Per warehouse once the store has more than one (an inactive warehouse is listed while it holds some).
  const stockByWarehouse = item.warehouses ?? [];
  const several = stockByWarehouse.length > 1;
  const images = await signedImages(supabase, ingredientImageBucket, [item.image_path]);
  const notice = stockMessages[query.message ?? ""];
  // The edit form is mounted afresh when the saved values change (see StockDialog).
  const savedKey = JSON.stringify([item.code, item.name, item.category, item.base_unit, item.purchase_unit, item.purchase_factor, item.reference_price, item.min_stock, item.note, item.image_path, item.locked_unit]);
  const purchase = { unit: item.purchase_unit, factor: item.purchase_factor === null ? null : Number(item.purchase_factor) };

  const actions = <>
    <StockDialog trigger="Sửa" triggerClassName="ui-btn" title="Sửa nguyên liệu" detailBase="/dashboard/stock/ingredients"
      description="Mọi thay đổi được ghi vào Lịch sử thay đổi của quán. Tồn kho không sửa ở đây: hãy dùng phiếu kiểm kê.">
      <IngredientForm key={savedKey} storeId={store.id} canSeeCost={item.can_see_cost} categories={(listResult.data as { categories?: string[] } | null)?.categories ?? []} initial={{
        id: item.id, code: item.code, name: item.name, category: item.category, baseUnit: item.base_unit, purchaseUnit: item.purchase_unit ?? "",
        purchaseFactor: item.purchase_factor === null ? null : Number(item.purchase_factor), referencePrice: item.reference_price === null ? null : Number(item.reference_price),
        minStock: Number(item.min_stock), note: item.note, imagePath: item.image_path, imageUrl: images.get(item.image_path ?? "") ?? null, lockedUnit: item.locked_unit,
      }} />
    </StockDialog>
    <form action={setIngredientActive}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={item.active ? "0" : "1"} />
      {item.active
        ? <ConfirmButton className="ui-btn" message={`Ngừng dùng "${item.name}"? Nguyên liệu không hiện khi lập phiếu mới, lịch sử vẫn được giữ.`}>Ngừng dùng</ConfirmButton>
        : <button type="submit" className="ui-btn">Dùng lại</button>}
    </form>
  </>;

  return (
    <main className="admin-content sk-page">
      <StockHeader title={item.name} active="/dashboard/stock/ingredients" back={back} actions={actions}
        description={`${item.code}${item.category ? ` · ${item.category}` : ""}${item.active ? "" : " · Ngừng dùng"}`} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}

      <section className="ui-card" aria-label="Thông tin nguyên liệu">
        <div className="sk-photo sk-summary">
          <Thumb url={images.get(item.image_path ?? "")} name={item.name} />
          <div className="sk-stack">
            <strong><Qty value={Number(item.qty)} unit={item.base_unit} /></strong>
            {item.active ? <LevelBadge qty={Number(item.qty)} minStock={Number(item.min_stock)} /> : <span className="ui-badge">Ngừng dùng</span>}
          </div>
        </div>
        <dl className="sk-facts">
          <div><dt>Tồn kho</dt><dd>{formatStock(Number(item.qty), item.base_unit, purchase)}</dd></div>
          <div><dt>Tồn tối thiểu</dt><dd>{Number(item.min_stock) > 0 ? `${formatQuantity(item.min_stock)} ${item.base_unit}` : "Chưa đặt"}</dd></div>
          <div><dt>Đơn vị mua</dt><dd>{item.purchase_unit && item.purchase_factor ? `1 ${item.purchase_unit} = ${formatQuantity(item.purchase_factor)} ${item.base_unit}` : "Như đơn vị tồn"}</dd></div>
          {item.can_see_cost && <>
            <div><dt>Giá vốn bình quân</dt><dd>{item.average_cost === null ? "—" : <><Money value={Number(item.average_cost) * (item.purchase_factor ? Number(item.purchase_factor) : 1)} />/{item.purchase_unit ?? item.base_unit}</>}</dd></div>
            <div><dt>Giá trị tồn</dt><dd><Money value={Number(item.value ?? 0)} /></dd></div>
            <div><dt>Giá mua tham khảo</dt><dd>{item.reference_price === null ? "Chưa có" : <><Money value={Number(item.reference_price)} />/{item.purchase_unit ?? item.base_unit}</>}</dd></div>
          </>}
        </dl>
        {item.note && <p className="sk-note sk-gap-top">{item.note}</p>}
      </section>

      {several && (
        <section className="ui-card" aria-labelledby="sk-by-warehouse">
          <div className="ui-card-head"><h2 id="sk-by-warehouse">Tồn theo kho</h2></div>
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Kho</th><th className="ui-num">Tồn kho</th>{item.can_see_cost && <><th className="ui-num">Giá vốn bình quân</th><th className="ui-num">Giá trị tồn</th></>}</tr></thead>
            <tbody>{stockByWarehouse.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td className="ui-num"><Qty value={Number(row.qty)} unit={item.base_unit} /></td>
                {item.can_see_cost && <>
                  <td className="ui-num">{row.average_cost === null ? <small>—</small> : `${Number(row.average_cost).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} đ/${item.base_unit}`}</td>
                  <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>
                </>}
              </tr>
            ))}</tbody>
          </table></div>
          <p className="sk-note">Mang hàng giữa các kho bằng <Link className="ui-link" href="/dashboard/stock/transfers?add=1">phiếu điều chuyển</Link>.</p>
        </section>
      )}

      <section className="ui-card" aria-labelledby="sk-lots">
        <div className="ui-card-head"><h2 id="sk-lots">Lô hàng còn tồn</h2></div>
        {item.lots.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Ngày nhập</th><th>Hạn sử dụng</th>{several && <th>Kho</th>}<th>Nguồn</th><th className="ui-num">Đã nhập</th><th className="ui-num">Còn lại</th>{item.can_see_cost && <th className="ui-num">Giá vốn / {item.base_unit}</th>}</tr></thead>
            <tbody>{item.lots.map((lot, index) => (
              <tr key={index}>
                <td>{formatDay(lot.received_on)}</td><td>{lot.expiry_date ? formatDay(lot.expiry_date) : <small>Không có</small>}</td>
                {several && <td>{lot.warehouse ?? "—"}</td>}
                <td>{lot.source === "receipt" ? "Phiếu nhập" : lot.source === "transfer" ? "Điều chuyển" : "Kiểm kê"}</td>
                <td className="ui-num"><Qty value={Number(lot.qty_received)} unit={item.base_unit} /></td>
                <td className="ui-num"><Qty value={Number(lot.qty_remaining)} unit={item.base_unit} /></td>
                {item.can_see_cost && <td className="ui-num">{Number(lot.unit_cost ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} đ</td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="sk-note">Không còn lô nào trong kho.</p>}
        <p className="sk-note">Khi xuất kho, lô có hạn sử dụng gần nhất được dùng trước.</p>
      </section>

      <section className="ui-card" aria-labelledby="sk-moves">
        <div className="ui-card-head"><h2 id="sk-moves">Nhập xuất gần đây</h2></div>
        {item.movements.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Ngày</th><th>Loại</th><th>Chứng từ</th>{several && <th>Kho</th>}<th className="ui-num">Thay đổi</th><th className="ui-num">{several ? "Tồn kho đó sau" : "Tồn sau"}</th>{item.can_see_cost && <th className="ui-num">Giá trị</th>}</tr></thead>
            <tbody>{item.movements.map((row) => (
              <tr key={row.id}>
                <td className="sk-nowrap">{formatDay(row.occurred_on)}<small>{formatTime(row.created_at)}</small></td>
                <td><span className="ui-badge">{isMovementKind(row.kind) ? movementKinds[row.kind] : row.kind}</span></td>
                <td>{row.document ?? "—"}</td>
                {several && <td>{row.warehouse ?? "—"}</td>}
                <td className="ui-num"><Qty value={Number(row.qty_delta)} unit={item.base_unit} signed /></td>
                <td className="ui-num"><Qty value={Number(row.qty_after)} unit={item.base_unit} /></td>
                {item.can_see_cost && <td className="ui-num"><Money value={Number(row.value_delta ?? 0)} signed /></td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="sk-note">Chưa có lần nhập, xuất hay kiểm kê nào.</p>}
        <Link className="ui-link" href={`/dashboard/stock/history?ingredient=${id}`}>Xem toàn bộ lịch sử của nguyên liệu này</Link>
      </section>

      {item.can_see_cost && item.prices && (
        <section className="ui-card" aria-labelledby="sk-prices">
          <div className="ui-card-head"><h2 id="sk-prices">Lịch sử giá mua tham khảo</h2></div>
          {item.prices.length ? (
            <ul className="sk-list">{item.prices.map((row, index) => (
              <li key={index}>
                <span>{row.old === null ? "Đặt giá" : <>Từ <Money value={Number(row.old)} /> thành </>}{row.new === null ? "Bỏ giá" : <Money value={Number(row.new)} />}</span>
                <small>{row.source === "receipt" ? "Theo phiếu nhập" : "Sửa tay"} · {row.by ?? "—"} · {formatTime(row.at)}</small>
              </li>
            ))}</ul>
          ) : <p className="sk-note">Chưa có thay đổi giá nào.</p>}
        </section>
      )}
    </main>
  );
}
