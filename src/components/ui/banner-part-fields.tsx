"use client";

import { bannerAlignments, bannerImageRatios, bannerPosition, clampBannerCoordinate, type BannerDevice, type BannerPart, type BannerPartStyle, type BuilderBlock } from "@/lib/theme-pages";
import BlockAppearanceFields from "./block-appearance-fields";
import BuilderPropertyFields from "./builder-property-fields";

export default function BannerPartFields({ part, builder, device, onChange }: {
  part: BannerPart;
  builder: BuilderBlock;
  device: BannerDevice;
  onChange: (next: BuilderBlock) => void;
}) {
  const style = builder.parts?.[part] ?? {};
  const position = builder.freeLayout ? bannerPosition(builder.freeLayout, part, device) : undefined;
  function update(patch: Partial<BannerPartStyle>) {
    const next = { ...style, ...patch };
    for (const key of Object.keys(next) as (keyof BannerPartStyle)[]) {
      if (next[key] === undefined) delete next[key];
    }
    onChange({ ...builder, parts: { ...builder.parts, [part]: next } });
  }
  return <>
    {position && <fieldset><legend>Vị trí · {device === "mobile" ? "Điện thoại" : "Desktop / Tablet"}</legend>
      <small>Kéo phần này trên canvas hoặc nhập tọa độ bên dưới.</small>
      {(["x", "y"] as const).map(axis => <label key={axis}>{axis.toUpperCase()} (%)
        <input type="number" min={0} max={100} step={1} value={position[axis]} onChange={event => {
          if (event.target.value === "" || !Number.isFinite(event.target.valueAsNumber)) return;
          const layout = builder.freeLayout ?? {};
          onChange({ ...builder, freeLayout: {
            ...layout, [device]: { ...layout[device], [part]: { ...position, [axis]: clampBannerCoordinate(event.target.valueAsNumber) } },
          } });
        }} />
      </label>)}
    </fieldset>}
    <BuilderPropertyFields builder={builder} onChange={onChange}
      include={part === "image" ? [] : part === "button" ? ["button", "href"] : [part]} />
    {part === "image" ? <label>Tỷ lệ ảnh
      <select value={style.ratio ?? ""} onChange={event => update({ ratio: (event.target.value || undefined) as BannerPartStyle["ratio"] })}>
        <option value="">Tự nhiên</option>
        {Object.entries(bannerImageRatios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label> : <>
      <label>Căn lề
        <select value={style.align ?? ""} onChange={event => update({ align: (event.target.value || undefined) as BannerPartStyle["align"] })}>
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
