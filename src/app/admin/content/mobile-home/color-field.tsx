"use client";

import { useState } from "react";

const hex = /^#[0-9a-f]{6}$/i;

/** Hex colour input with a live swatch and the browser colour picker. Empty means "app default". */
export function ColorField({ label, name, defaultValue, placeholder, onValue, hint }: {
  label: string; name: string; defaultValue?: string | null; placeholder: string;
  /** Told every change, for a live preview elsewhere. */
  onValue?: (value: string) => void;
  /** Replaces the line under the field. */
  hint?: string;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const valid = hex.test(value);
  const invalid = value !== "" && !valid;
  const change = (next: string) => { setValue(next); onValue?.(next); };

  return <div className="ui-field">
    <span>{label}</span>
    <div className="mh-color">
      <label className="mh-swatch" data-empty={valid ? undefined : true} style={{ background: valid ? value : placeholder }} title="Chọn màu">
        <input type="color" aria-label={`${label}: chọn màu`} value={(valid ? value : placeholder).toLowerCase()}
          onChange={event => change(event.target.value.toUpperCase())} />
      </label>
      <input className="ui-input" name={name} maxLength={7} value={value} placeholder={placeholder} spellCheck={false} aria-label={`${label}: mã màu`} aria-invalid={invalid || undefined}
        pattern="#[a-fA-F0-9]{6}" title="Dấu # và 6 ký tự màu hex"
        onChange={event => {
          const raw = event.target.value.trim();
          change(raw && !raw.startsWith("#") ? `#${raw}`.toUpperCase() : raw.toUpperCase());
        }} />
      {value ? <button type="button" className="ui-btn ui-btn-ghost" onClick={() => change("")}>Mặc định</button> : null}
    </div>
    {invalid ? <span className="ui-error">Nhập mã màu dạng #RRGGBB.</span>
      : <span className="ui-hint">{hint ?? (value ? "Màu riêng của mục này." : `Đang dùng màu mặc định của app (${placeholder}).`)}</span>}
  </div>;
}
