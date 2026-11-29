"use client";

import { productGridLimits, type ProductGridAppearance } from "@/lib/theme-pages";

const labels = { desktop: "Số cột trên desktop", mobile: "Số cột trên điện thoại" } as const;

export default function ProductGridFields({ value, onChange }: {
  value?: ProductGridAppearance;
  onChange: (value?: ProductGridAppearance) => void;
}) {
  const grid = value ?? {};
  function update(key: keyof ProductGridAppearance, value?: number) {
    const next = { ...grid, [key]: value };
    if (value === undefined) delete next[key];
    onChange(Object.keys(next).length ? next : undefined);
  }
  return <fieldset>
    <legend>Bố cục danh sách sản phẩm</legend>
    {(["desktop", "mobile"] as const).map(key => <label key={key}>{labels[key]}
      <select value={grid[key] ?? ""} onChange={event => update(key, event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">Tự động</option>
        {Array.from({ length: productGridLimits[key].max }, (_, index) => index + 1).map(count =>
          <option key={count} value={count}>{count} cột</option>)}
      </select>
    </label>)}
    <label>Khoảng cách giữa các thẻ · {grid.gap === undefined ? "Mặc định" : `${grid.gap} px`}
      <input type="range" min={productGridLimits.gap.min} max={productGridLimits.gap.max} value={grid.gap ?? 12}
        onChange={event => update("gap", Number(event.target.value))} />
    </label>
    <button type="button" disabled={!value} onClick={() => onChange(undefined)}>Dùng bố cục mặc định</button>
  </fieldset>;
}
