"use client";

import { retailBrandLimits, type RetailBrandAppearance, type RetailBrandPart } from "@/lib/theme-pages";

const labels = { logoWidth: "Chiều rộng tối đa của logo", gap: "Khoảng cách với tên cửa hàng", nameSize: "Cỡ chữ tên cửa hàng" } as const;
const defaults = { logoWidth: 44, gap: 10, nameSize: 24 } as const;

export default function RetailBrandFields({ part, value = {}, onChange }: {
  part: RetailBrandPart; value?: RetailBrandAppearance; onChange: (value?: RetailBrandAppearance) => void;
}) {
  return <>
    {part === "logo" ? <label>Căn lề cụm logo
      <select value={value.align ?? "start"} onChange={event => onChange({ ...value, align: event.target.value as RetailBrandAppearance["align"] })}>
        <option value="start">Trái</option><option value="center">Giữa</option><option value="end">Phải</option>
      </select>
    </label> : <>
      <label><input type="checkbox" checked={value.showName !== false} onChange={event => onChange({ ...value, showName: event.target.checked })} /> Hiện tên cửa hàng</label>
      <label>Màu chữ<input type="color" value={value.nameColor ?? "#142646"} onChange={event => onChange({ ...value, nameColor: event.target.value })} /></label>
    </>}
    {(part === "logo" ? ["logoWidth", "gap"] as const : ["nameSize"] as const).map(key => <label key={key}>
      {labels[key]} · {value[key] ?? defaults[key]} px
      <input type="range" min={retailBrandLimits[key].min} max={retailBrandLimits[key].max} value={value[key] ?? defaults[key]}
        onChange={event => onChange({ ...value, [key]: Number(event.target.value) })} />
    </label>)}
    <button type="button" disabled={!Object.keys(value).length} onClick={() => onChange(undefined)}>Dùng logo và tên mặc định</button>
  </>;
}
