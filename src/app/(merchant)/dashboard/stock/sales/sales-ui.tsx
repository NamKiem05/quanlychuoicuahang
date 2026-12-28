import Link from "next/link";
import ConfirmButton from "@/components/ui/confirm-submit";
import { formatTime } from "../stock-ui";
import type { WarehouseChoice } from "../warehouse-field";
import { retrySales, setSalesDeduct } from "./actions";

/** A warehouse in use as the overview lists it (value for the owner only). */
export type OverviewWarehouse = { id: string; name: string; is_default: boolean; sales: boolean; in_stock: number; negative: number; value: number | null };

export type SalesState = { since: string | null; failed: number; today: number; unrecipe: number; warehouse_id?: string | null; warehouse?: string | null };

/** Messages of the sales actions (overview and sales page). */
export function salesMessage(query: { message?: string; posted?: string; left?: string }): { text: string; tone: "success" | "error" } | null {
  const posted = Number.parseInt(query.posted ?? "0", 10) || 0;
  const left = Number.parseInt(query.left ?? "0", 10) || 0;
  switch (query.message) {
    case "sales-on": return { text: "Đã bật tự trừ kho. Đơn hoàn tất từ bây giờ sẽ trừ nguyên liệu theo công thức.", tone: "success" };
    case "sales-moved": return { text: "Đã đổi kho trừ khi bán. Đơn hoàn tất từ bây giờ trừ nguyên liệu ở kho mới.", tone: "success" };
    case "sales-off": return { text: "Đã tắt tự trừ kho. Đơn hoàn tất từ bây giờ không trừ kho nữa.", tone: "success" };
    case "retried": return left
      ? { text: `Đã ghi lại ${posted} đơn, còn ${left} đơn chưa ghi được.`, tone: "error" }
      : { text: posted ? `Đã ghi lại ${posted} đơn vào kho.` : "Không còn đơn nào cần ghi lại.", tone: "success" };
    default: return null;
  }
}

/*
 * The "stock follows sales" card: the switch (owner), what it did today, and what needs attention
 * (sales that could not be written, dishes sold without a recipe). With several warehouses the owner
 * picks the one sales take from when turning it on, and can move it while it is on.
 */
export function SalesCard({ sales, isOwner, back, warehouses = [] }: {
  sales: SalesState; isOwner: boolean; back: "overview" | "sales"; warehouses?: WarehouseChoice[];
}) {
  const on = Boolean(sales.since);
  const several = warehouses.length > 1;
  const preferred = (warehouses.find((item) => item.is_default) ?? warehouses[0])?.id;
  return (
    <section className="ui-card" aria-labelledby="sk-sales-title">
      <div className="sk-sales-head">
        <div>
          <div className="ui-card-head"><h2 id="sk-sales-title">Tự trừ kho theo đơn <span className={`ui-badge${on ? " ui-badge-success" : ""}`}>{on ? "Đang bật" : "Đang tắt"}</span></h2></div>
          <p className="sk-note">{on
            ? <>Từ {formatTime(sales.since)}, mỗi đơn hoàn tất trừ nguyên liệu theo công thức món (bán thành phẩm quy về nguyên liệu gốc, đã cộng hao hụt). Đơn đang làm được tính là tồn giữ chỗ; đơn hủy không trừ.</>
            : <>Khi bật, mỗi đơn hoàn tất sẽ tự trừ nguyên liệu theo công thức món. Hãy kiểm tra công thức trước khi bật; đơn hoàn tất trước lúc bật không bị trừ.</>}</p>
          {on && several && sales.warehouse && <p className="sk-note">Đang trừ ở kho <b>{sales.warehouse}</b>.</p>}
        </div>
        {isOwner && (
          <form action={setSalesDeduct} className="sk-sales-switch">
            <input type="hidden" name="on" value={on ? "false" : "true"} />
            {!on && several && (
              <label className="ui-field"><span>Trừ ở kho</span>
                <select className="ui-select" name="warehouse_id" defaultValue={preferred}>
                  {warehouses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
            )}
            <ConfirmButton className={on ? "ui-btn" : "ui-btn ui-btn-primary"} message={on
              ? "Tắt tự trừ kho? Đơn hoàn tất từ bây giờ không trừ nguyên liệu nữa; những gì đã trừ vẫn giữ nguyên."
              : "Bật tự trừ kho theo đơn? Từ bây giờ mỗi đơn hoàn tất sẽ trừ nguyên liệu theo công thức. Kho có thể âm nếu chưa nhập đủ."}>
              {on ? "Tắt tự trừ kho" : "Bật tự trừ kho"}
            </ConfirmButton>
          </form>
        )}
      </div>
      {on && isOwner && several && (
        <form action={setSalesDeduct} className="sk-filters sk-sales-move">
          <input type="hidden" name="on" value="true" />
          <input type="hidden" name="move" value="true" />
          <label className="ui-field"><span>Đổi kho trừ khi bán</span>
            <select className="ui-select" name="warehouse_id" defaultValue={sales.warehouse_id ?? preferred}>
              {warehouses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
          <ConfirmButton className="ui-btn" message="Đổi kho trừ khi bán? Đơn hoàn tất từ bây giờ trừ nguyên liệu ở kho mới; những gì đã trừ vẫn giữ ở kho cũ.">
            Đổi kho</ConfirmButton>
        </form>
      )}
      {on && (
        <ul className="sk-sales-facts">
          <li><b>{Number(sales.today).toLocaleString("vi-VN")}</b> đơn đã trừ kho hôm nay · <Link className="ui-link" href="/dashboard/stock/sales">Xem các đơn</Link></li>
          {Number(sales.unrecipe) > 0 && (
            <li className="is-warning">{Number(sales.unrecipe).toLocaleString("vi-VN")} món bán trong 7 ngày qua chưa có công thức nên không được trừ kho ·{" "}
              <Link className="ui-link" href="/dashboard/stock/recipes?filter=missing">Ghi công thức</Link></li>
          )}
        </ul>
      )}
      {Number(sales.failed) > 0 && (
        <div className="ui-alert ui-alert-warning sk-sales-failed" role="status">
          <span>{Number(sales.failed).toLocaleString("vi-VN")} đơn hoàn tất chưa ghi được vào kho. Đơn hàng vẫn bình thường; bấm để ghi lại.</span>
          <form action={retrySales}>
            <input type="hidden" name="back" value={back} />
            <button type="submit" className="ui-btn">Ghi lại vào kho</button>
          </form>
        </div>
      )}
      {!on && !isOwner && <p className="sk-note">Chỉ chủ quán bật được tính năng này.</p>}
    </section>
  );
}
