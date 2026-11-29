"use client";

import { blockColors, blockDimensions, type BlockAppearance } from "@/lib/theme-pages";

const defaultColors = { background: "#ffffff", text: "#171717", button: "#5741d9" };

export default function BlockAppearanceFields({ value = {}, onChange, showButtonColor = true }: {
  value?: BlockAppearance;
  onChange: (next?: BlockAppearance) => void;
  showButtonColor?: boolean;
}) {
  return <fieldset>
    <legend>Giao diện</legend>
    {(Object.keys(blockColors) as (keyof typeof blockColors)[]).filter(key => showButtonColor || key !== "button").map(key => <label key={key}>{blockColors[key]}
      <input type="color" value={value[key] ?? defaultColors[key]} onChange={event => onChange({ ...value, [key]: event.target.value })} />
    </label>)}
    {(Object.keys(blockDimensions) as (keyof typeof blockDimensions)[]).map(key => {
      const field = blockDimensions[key];
      return <label key={key}>{field.label} · {value[key] === undefined ? "Tự động" : `${value[key]} px`}
        <input type="range" min={field.min} max={field.max} step={field.step} value={value[key] ?? field.min}
          aria-valuetext={value[key] === undefined ? "Tự động" : `${value[key]} pixel`}
          onChange={event => onChange({ ...value, [key]: Number(event.target.value) })} />
      </label>;
    })}
    <button type="button" disabled={Object.keys(value).length === 0} onClick={() => onChange(undefined)}>Dùng giao diện mặc định</button>
  </fieldset>;
}
