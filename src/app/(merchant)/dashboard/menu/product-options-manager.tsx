"use client";

import { useState } from "react";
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
        <button className="secondary-submit" type="submit">{group ? "Lưu nhóm" : "Thêm nhóm"}</button>
        {onCancel && <button type="button" className="option-group-text-button" onClick={onCancel}>Hủy</button>}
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
        <div><b>{mode === "food" ? "Size, topping và lựa chọn món" : "Tùy chọn sản phẩm"}</b><small>{mode === "food" ? "Ví dụ: size, topping, mức đường hoặc đá" : "Ví dụ: lựa chọn bổ sung hoặc dịch vụ đi kèm"}</small></div>
        <span>{groups.length} nhóm</span>
      </div>
      {groups.map((group) => (
        <details className="product-option-group-editor" key={group.id}>
          <summary>
            <span><b>{group.name}</b><small>{group.selection_mode === "single" ? "Khách chọn 1" : "Khách chọn nhiều"} · {group.min_selections > 0 ? "Bắt buộc" : "Không bắt buộc"} · {group.options.map((option) => option.name).join(", ")}</small></span>
            <span aria-hidden="true">⌄</span>
          </summary>
          <div className="product-option-group-body">
            <OptionGroupForm productId={productId} group={group} />
            <form action={deleteProductOptionGroup} onSubmit={(event) => {
              if (!window.confirm(`Xóa nhóm “${group.name}” và các lựa chọn của nhóm?`)) event.preventDefault();
            }}>
              <input type="hidden" name="group_id" value={group.id} />
              <input type="hidden" name="product_id" value={productId} />
              <button className="option-group-text-button" type="submit">Xóa nhóm này</button>
            </form>
          </div>
        </details>
      ))}
      {groups.length >= 40
        ? <p className="dashboard-help">Mỗi món có thể có tối đa 40 nhóm tùy chọn.</p>
        : adding
          ? <OptionGroupForm productId={productId} onCancel={groups.length ? () => setAdding(false) : undefined} />
          : <button type="button" className="option-group-new-button" onClick={() => setAdding(true)}>+ Thêm nhóm (kích cỡ, topping…)</button>}
    </section>
  );
}
