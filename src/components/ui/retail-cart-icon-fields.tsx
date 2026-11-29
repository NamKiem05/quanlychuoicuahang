"use client";

import { retailCartIconColors, retailCartIconLimits, type RetailCartIconAppearance } from "@/lib/theme-pages";

const defaults = { iconColor: "#151515", badgeColor: "#e63838", badgeText: "#ffffff" };

export default function RetailCartIconFields({ value = {}, onChange }: {
  value?: RetailCartIconAppearance; onChange: (value?: RetailCartIconAppearance) => void;
}) {
  return <>
    <label>Kích thước biểu tượng · {value.iconSize ?? 23} px
      <input type="range" min={retailCartIconLimits.min} max={retailCartIconLimits.max} value={value.iconSize ?? 23}
        onChange={event => onChange({ ...value, iconSize: Number(event.target.value) })} />
    </label>
    {(Object.keys(retailCartIconColors) as (keyof typeof retailCartIconColors)[]).map(key => <label key={key}>{retailCartIconColors[key]}
      <input type="color" value={value[key] ?? defaults[key]} onChange={event => onChange({ ...value, [key]: event.target.value })} />
    </label>)}
    <label>Kiểu huy hiệu
      <select value={value.badgeStyle ?? "round"} onChange={event => onChange({ ...value, badgeStyle: event.target.value as RetailCartIconAppearance["badgeStyle"] })}>
        <option value="round">Tròn</option><option value="pill">Viên thuốc</option><option value="square">Vuông bo góc</option>
      </select>
    </label>
    <label><input type="checkbox" checked={value.showLabel !== false} onChange={event => onChange({ ...value, showLabel: event.target.checked })} /> Hiện chữ Giỏ hàng</label>
    <button type="button" disabled={!Object.keys(value).length} onClick={() => onChange(undefined)}>Dùng biểu tượng mặc định</button>
  </>;
}
