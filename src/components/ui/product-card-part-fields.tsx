"use client";

import { bannerAlignments, bannerImageRatios, type BuilderBlock, type ProductCardPart, type ProductCardStyle } from "@/lib/theme-pages";
import BlockAppearanceFields from "./block-appearance-fields";

export default function ProductCardPartFields({ part, builder, onChange }: {
  part: ProductCardPart; builder: BuilderBlock; onChange: (next: BuilderBlock) => void;
}) {
  const style = builder.card?.[part] ?? {};
  function update(patch: ProductCardStyle) {
    const next = { ...style, ...patch };
    for (const key of Object.keys(next) as (keyof ProductCardStyle)[]) if (next[key] === undefined) delete next[key];
    onChange({ ...builder, card: { ...builder.card, [part]: next } });
  }
  return <>
    {["image", "badge", "button"].includes(part) && <label>
      <input type="checkbox" checked={!style.hidden} onChange={event => update({ hidden: !event.target.checked })} /> Hiển thị
    </label>}
    {part === "image" ? <label>Tỷ lệ ảnh
      <select value={style.ratio ?? ""} onChange={event => update({ ratio: (event.target.value || undefined) as ProductCardStyle["ratio"] })}>
        <option value="">Mặc định</option>
        {Object.entries(bannerImageRatios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label> : <>
      <label>Căn lề
        <select value={style.align ?? ""} onChange={event => update({ align: (event.target.value || undefined) as ProductCardStyle["align"] })}>
          <option value="">Mặc định</option>
          {Object.entries(bannerAlignments).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Cỡ chữ
        <select value={style.fontSize ?? ""} onChange={event => update({ fontSize: event.target.value ? Number(event.target.value) : undefined })}>
          <option value="">Mặc định</option>
          {Array.from({ length: 61 }, (_, index) => index + 12).map(size => <option key={size} value={size}>{size} px</option>)}
        </select>
      </label>
    </>}
    {part === "button" && <BlockAppearanceFields value={style.appearance} onChange={appearance => update({ appearance })} />}
  </>;
}
