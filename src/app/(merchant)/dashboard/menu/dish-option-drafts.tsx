"use client";
import { useRef, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import OptionGroupFields from "./option-group-fields";

/** Option groups typed while creating a dish; sent with the dish and saved by create_dish_with_options. */
export default function DishOptionDrafts() {
  const [groups, setGroups] = useState<number[]>([]);
  const nextId = useRef(0);
  return <section className="product-options-manager" aria-label="Tùy chọn món">
    <div className="product-options-heading">
      <div><h3>Size, topping và lựa chọn món</h3><small>Không bắt buộc. Có thể thêm sau khi tạo món.</small></div>
    </div>
    {groups.map((id, index) => <fieldset className="option-group-card" key={id} aria-label={`Nhóm tùy chọn ${index + 1}`}>
      <div className="option-group-card-head">
        <b>Nhóm tùy chọn {index + 1}</b>
        <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => setGroups(groups.filter(value => value !== id))}>Bỏ nhóm</button>
      </div>
      <input type="hidden" name="dish_group" value={id} />
      <OptionGroupFields showPresets names={{ name: `group_name_${id}`, mode: `mode_${id}`, required: `required_${id}`, options: `options_${id}` }} />
    </fieldset>)}
    <button type="button" className="ui-btn option-group-new-button" disabled={groups.length >= 40} onClick={() => setGroups([...groups, nextId.current++])}>
      <SidebarIcon name="plus" />Thêm nhóm (kích cỡ, topping…)
    </button>
  </section>;
}
