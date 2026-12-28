"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { bulkUpdateProducts } from "../actions";

export const maxBulkSelection = 200;

function Submit({ value, children, disabled }: { value: string; children: React.ReactNode; disabled?: boolean }) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get("bulk_action") === value;
  return <button type="submit" name="bulk_action" value={value} className="ui-btn ui-btn-sm" disabled={pending || disabled}>
    {mine ? "Đang cập nhật…" : children}
  </button>;
}

/** Actions on the dishes chosen in the list: show, hide, move to a category, delete (asks first). */
export default function BulkActionsBar({ ids, noun, categories, visibleCount, onSelectVisible, onClear, onDone }: {
  ids: string[]; noun: string; categories: { id: string; name: string }[]; visibleCount: number;
  onSelectVisible: () => void; onClear: () => void; onDone: () => void;
}) {
  const [category, setCategory] = useState("__pick");
  const tooMany = ids.length > maxBulkSelection;
  const blocked = ids.length === 0 || tooMany;

  return (
    <form action={bulkUpdateProducts} className="dm-bulk" aria-label={`Thao tác với ${noun} đã chọn`}>
      {ids.map((id) => <input key={id} type="hidden" name="product_id" value={id} />)}
      <div className="dm-bulk-count">
        <b>{ids.length ? `Đã chọn ${ids.length} ${noun}` : `Chọn ${noun} để thao tác`}</b>
        {ids.length < visibleCount && <button type="button" className="dm-link" onClick={onSelectVisible}>Chọn tất cả {visibleCount} {noun} đang hiện</button>}
        {ids.length > 0 && <button type="button" className="dm-link" onClick={onClear}>Bỏ chọn</button>}
        {tooMany && <small className="ui-error" role="alert">Mỗi lần chỉ thao tác được tối đa {maxBulkSelection} {noun}.</small>}
      </div>
      <div className="dm-bulk-actions">
        <Submit value="show" disabled={blocked}>Bật bán</Submit>
        <Submit value="hide" disabled={blocked}>Ẩn</Submit>
        <span className="dm-bulk-move">
          <select className="ui-select" name="category_id" value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Chuyển sang danh mục" disabled={ids.length === 0}>
            <option value="__pick" disabled>Chuyển danh mục…</option>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            <option value="">Chưa phân loại</option>
          </select>
          <Submit value="move" disabled={blocked || category === "__pick"}>Chuyển</Submit>
        </span>
        <ConfirmSubmit name="bulk_action" value="delete" className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger disabled={blocked} pendingLabel="Xóa"
          confirmLabel={`Xóa ${ids.length} ${noun}`} message={`Xóa ${ids.length} ${noun}? Thao tác này không hoàn tác được.`}>Xóa</ConfirmSubmit>
        <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={onDone}>Xong</button>
      </div>
    </form>
  );
}
