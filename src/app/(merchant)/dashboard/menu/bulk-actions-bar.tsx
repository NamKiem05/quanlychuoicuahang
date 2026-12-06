"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { bulkUpdateProducts } from "../actions";

export const maxBulkSelection = 200;

function Submit({ value, children, tone, disabled }: { value: string; children: React.ReactNode; tone: "show" | "hide" | "move" | "danger"; disabled?: boolean }) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get("bulk_action") === value;
  return <button type="submit" name="bulk_action" value={value} className={`products-bulk-button is-${tone}`} disabled={pending || disabled}>
    {mine ? "Đang cập nhật…" : children}
  </button>;
}

/** Actions on the dishes chosen in the list: show, hide, move to a category, delete (asks first). */
export default function BulkActionsBar({ ids, noun, categories, visibleCount, onSelectVisible, onClear, onDone }: {
  ids: string[]; noun: string; categories: { id: string; name: string }[]; visibleCount: number;
  onSelectVisible: () => void; onClear: () => void; onDone: () => void;
}) {
  const [category, setCategory] = useState("__pick");
  const [confirming, setConfirming] = useState(false);
  const tooMany = ids.length > maxBulkSelection;
  const none = ids.length === 0;

  return (
    <form action={bulkUpdateProducts} className="products-bulk-bar" aria-label={`Thao tác với ${noun} đã chọn`}>
      {ids.map((id) => <input key={id} type="hidden" name="product_id" value={id} />)}
      <div className="products-bulk-count">
        <b>{ids.length ? `Đã chọn ${ids.length} ${noun}` : `Chọn ${noun} để thao tác`}</b>
        <span>
          {ids.length < visibleCount && <button type="button" onClick={onSelectVisible}>Chọn tất cả {visibleCount} {noun} đang hiện</button>}
          {ids.length > 0 && <button type="button" onClick={() => { setConfirming(false); onClear(); }}>Bỏ chọn</button>}
        </span>
        {tooMany && <small role="alert">Mỗi lần chỉ thao tác được tối đa {maxBulkSelection} {noun}.</small>}
      </div>
      {confirming ? <div className="products-bulk-actions" role="group" aria-label="Xác nhận xóa">
        <span className="products-bulk-warning">Xóa {ids.length} {noun}? Không hoàn tác được.</span>
        <button type="button" className="products-bulk-button" onClick={() => setConfirming(false)}>Hủy</button>
        <Submit value="delete" tone="danger" disabled={none || tooMany}>Xóa {ids.length} {noun}</Submit>
      </div> : <div className="products-bulk-actions">
        <Submit value="show" tone="show" disabled={none || tooMany}>Bật bán</Submit>
        <Submit value="hide" tone="hide" disabled={none || tooMany}>Ẩn</Submit>
        <span className="products-bulk-move">
          <select name="category_id" value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Chuyển sang danh mục" disabled={none}>
            <option value="__pick" disabled>Chuyển danh mục…</option>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            <option value="">Chưa phân loại</option>
          </select>
          <Submit value="move" tone="move" disabled={none || tooMany || category === "__pick"}>Chuyển</Submit>
        </span>
        <button type="button" className="products-bulk-button is-delete" disabled={none || tooMany} onClick={() => setConfirming(true)}>Xóa</button>
        <button type="button" className="products-bulk-button is-quiet" onClick={onDone}>Xong</button>
      </div>}
    </form>
  );
}
