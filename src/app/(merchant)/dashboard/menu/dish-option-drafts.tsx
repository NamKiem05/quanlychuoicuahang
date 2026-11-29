"use client";
import { useRef, useState } from "react";

export default function DishOptionDrafts() {
  const [groups, setGroups] = useState<number[]>([]);
  const nextId = useRef(0);
  return <section className="product-options-manager" aria-label="Tùy chọn món">
    {groups.map(id => <fieldset key={id}>
      <legend>Nhóm tùy chọn món</legend>
      <input type="hidden" name="dish_group" value={id}/>
      <label>Tên nhóm<input name={`group_name_${id}`} required maxLength={80} placeholder="Kích cỡ, topping…"/></label>
      <label>Cách chọn<select name={`mode_${id}`}><option value="single">Chọn một</option><option value="multiple">Chọn nhiều</option></select></label>
      <label><input type="checkbox" name={`required_${id}`}/> Bắt buộc chọn</label>
      <label>Các lựa chọn (2–20 dòng, mỗi dòng gồm tên | phụ thu bằng đồng)
        <textarea name={`options_${id}`} required rows={3} maxLength={3000} placeholder={"Nhỏ|0\nLớn|5000"}/>
      </label>
      <button type="button" onClick={()=>setGroups(groups.filter(value=>value!==id))}>Bỏ nhóm</button>
    </fieldset>)}
    <button type="button" disabled={groups.length>=40} onClick={()=>setGroups([...groups,nextId.current++])}>+ Thêm nhóm kích cỡ, topping</button>
  </section>;
}
