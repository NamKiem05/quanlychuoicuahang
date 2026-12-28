"use client";

import { useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import { deleteProductOptionGroup, saveProductOptionGroup } from "../actions";
import OptionGroupFields, { type OptionGroupFieldNames } from "./option-group-fields";

export type ProductOption = {
  id: string;
  name: string;
  price_adjustment_vnd: number;
};

export type ProductOptionGroup = {
  id: string;
  name: string;
  selection_mode: "single" | "multiple";
  min_selections: number;
  max_selections: number;
  options: ProductOption[];
};

/** Field names expected by saveProductOptionGroup. */
const editNames: OptionGroupFieldNames = { name: "group_name", mode: "selection_mode", required: "required", options: "options" };

function OptionGroupForm({ productId, group, onCancel }: { productId: string; group?: ProductOptionGroup; onCancel?: () => void }) {
  return (
    <form className="option-group-card" action={saveProductOptionGroup}>
      <input type="hidden" name="product_id" value={productId} />
      {group && <input type="hidden" name="group_id" value={group.id} />}
      <OptionGroupFields
        names={editNames}
        requiredValue="true"
        showPresets={!group}
        initial={group && {
          name: group.name,
          mode: group.selection_mode,
          required: group.min_selections > 0,
          options: group.options.map((option) => ({ name: option.name, price: Number(option.price_adjustment_vnd) })),
        }}
      />
      <div className="option-group-card-actions">
        <button className="ui-btn ui-btn-sm" type="submit">{group ? "Lưu nhóm" : "Thêm nhóm"}</button>
        {onCancel && <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={onCancel}>Hủy</button>}
      </div>
    </form>
  );
}

export default function ProductOptionsManager({
  productId,
  groups,
  mode,
}: {
  productId: string;
  groups: ProductOptionGroup[];
  mode: MerchandiseMode;
}) {
  const [adding, setAdding] = useState(groups.length === 0);
  return (
    <section className="product-options-manager" aria-label="Tùy chọn sản phẩm">
      <div className="product-options-heading">
        <div><h3>{mode === "food" ? "Size, topping và lựa chọn món" : "Tùy chọn sản phẩm"}</h3><small>{mode === "food" ? "Ví dụ: size, topping, mức đường hoặc đá" : "Ví dụ: lựa chọn bổ sung hoặc dịch vụ đi kèm"}</small></div>
      </div>
      {groups.map((group) => (
        <details className="product-option-group-editor" key={group.id}>
          <summary>
            <span><b>{group.name}</b><small>{group.selection_mode === "single" ? "Khách chọn 1" : "Khách chọn nhiều"} · {group.min_selections > 0 ? "Bắt buộc" : "Không bắt buộc"} · {group.options.map((option) => option.name).join(", ")}</small></span>
            <SidebarIcon name="chevronDown" />
          </summary>
          <div className="product-option-group-body">
            <OptionGroupForm productId={productId} group={group} />
            <form action={deleteProductOptionGroup}>
              <input type="hidden" name="group_id" value={group.id} />
              <input type="hidden" name="product_id" value={productId} />
              <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger pendingLabel="Đang xóa…" message={`Xóa nhóm “${group.name}”? Các lựa chọn của nhóm cũng bị xóa.`}>Xóa nhóm</ConfirmSubmit>
            </form>
          </div>
        </details>
      ))}
      {groups.length >= 40
        ? <p className="ui-hint">Mỗi món có thể có tối đa 40 nhóm tùy chọn.</p>
        : adding
          ? <OptionGroupForm productId={productId} onCancel={groups.length ? () => setAdding(false) : undefined} />
          : <button type="button" className="ui-btn option-group-new-button" onClick={() => setAdding(true)}><SidebarIcon name="plus" />Thêm nhóm (kích cỡ, topping…)</button>}
    </section>
  );
}
