"use client";

import { useState } from "react";

const hex = /^#[0-9a-f]{6}$/i;

/** Hex colour input with a live swatch and the browser colour picker. Empty means "app default". */
export function ColorField({ label, name, defaultValue, placeholder }: { label: string; name: string; defaultValue?: string | null; placeholder: string }) {
  const [value, setValue] = useState(defaultValue ?? "");
  const valid = hex.test(value);
  const invalid = value !== "" && !valid;

  return <div className="mh-colorfield">
    <span className="mh-colorfield-label">{label}</span>
    <div className="mh-color">
      <label className="mh-color-swatch" data-empty={valid ? undefined : true} style={valid ? { background: value } : undefined} title="Chọn màu">
        <input type="color" aria-label={`${label}: chọn màu`} value={(valid ? value : placeholder).toLowerCase()}
          onChange={event => setValue(event.target.value.toUpperCase())} />
      </label>
      <input name={name} maxLength={7} value={value} placeholder={placeholder} spellCheck={false} aria-label={`${label}: mã màu`} aria-invalid={invalid || undefined}
        onChange={event => {
          const raw = event.target.value.trim();
          setValue(raw && !raw.startsWith("#") ? `#${raw}`.toUpperCase() : raw.toUpperCase());
        }} />
      {value ? <button type="button" className="mh-color-reset" onClick={() => setValue("")}>Mặc định</button> : null}
    </div>
    <small data-tone={invalid ? "error" : undefined}>{invalid ? "Nhập mã màu dạng #RRGGBB." : value ? "Màu riêng của mục này." : `Đang dùng màu mặc định của app (${placeholder}).`}</small>
  </div>;
}
