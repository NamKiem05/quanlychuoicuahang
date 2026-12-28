"use client";

import { useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import "./option-group-fields.css";

type OptionRow = { key: number; name: string; price: string };
export type OptionGroupDraft = { name: string; mode: "single" | "multiple"; required: boolean; options: { name: string; price: number }[] };

/** Field names posted to the server action; create and edit forms use different names. */
export type OptionGroupFieldNames = { name: string; mode: string; required: string; options: string };

const MAX_OPTIONS = 20;

/** Common groups for food & drink stores, editable after picking. */
const presets: { label: string; group: OptionGroupDraft }[] = [
  { label: "Kích cỡ", group: { name: "Kích cỡ", mode: "single", required: true, options: [{ name: "Nhỏ", price: 0 }, { name: "Vừa", price: 5000 }, { name: "Lớn", price: 10000 }] } },
  { label: "Topping", group: { name: "Topping", mode: "multiple", required: false, options: [{ name: "Trân châu", price: 5000 }, { name: "Thạch", price: 5000 }, { name: "Pudding", price: 7000 }] } },
  { label: "Mức đường", group: { name: "Mức đường", mode: "single", required: false, options: [{ name: "Ít đường", price: 0 }, { name: "Bình thường", price: 0 }, { name: "Nhiều đường", price: 0 }] } },
  { label: "Mức đá", group: { name: "Mức đá", mode: "single", required: false, options: [{ name: "Không đá", price: 0 }, { name: "Ít đá", price: 0 }, { name: "Bình thường", price: 0 }] } },
];

let rowKey = 0;
const toRows = (options: OptionGroupDraft["options"]): OptionRow[] =>
  options.map((option) => ({ key: rowKey++, name: option.name, price: option.price ? String(option.price) : "" }));

/**
 * One option group (size, topping…) edited as rows instead of "name|price" lines.
 * The rows are posted as the same "name|price" text the server already parses and validates.
 */
export default function OptionGroupFields({ names, initial, requiredValue = "on", showPresets = false }: {
  names: OptionGroupFieldNames;
  initial?: OptionGroupDraft;
  /** Value posted when "Bắt buộc chọn" is ticked (the edit action expects "true"). */
  requiredValue?: string;
  showPresets?: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [mode, setMode] = useState<"single" | "multiple">(initial?.mode ?? "single");
  const [required, setRequired] = useState(initial?.required ?? false);
  const [rows, setRows] = useState<OptionRow[]>(() => toRows(initial?.options ?? [{ name: "", price: 0 }, { name: "", price: 0 }]));

  const applyPreset = (group: OptionGroupDraft) => {
    setName(group.name);
    setMode(group.mode);
    setRequired(group.required);
    setRows(toRows(group.options));
  };
  const updateRow = (key: number, patch: Partial<OptionRow>) => setRows(rows.map((row) => row.key === key ? { ...row, ...patch } : row));
  const serialized = rows.filter((row) => row.name.trim()).map((row) => `${row.name.trim()}|${row.price || "0"}`).join("\n");
  const filledCount = rows.filter((row) => row.name.trim()).length;

  return (
    <div className="option-group-fields">
      {showPresets && (
        <div className="option-group-presets" role="group" aria-label="Mẫu nhóm có sẵn">
          <span>Mẫu nhanh:</span>
          {presets.map((preset) => <button key={preset.label} type="button" className="ui-btn ui-btn-sm" onClick={() => applyPreset(preset.group)}>{preset.label}</button>)}
        </div>
      )}
      <label className="ui-field">Tên nhóm
        <input className="ui-input" name={names.name} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ví dụ: Kích cỡ, Topping" />
      </label>
      <div className="option-group-rules">
        <div className="option-group-mode" role="radiogroup" aria-label="Khách được chọn">
          <label className={mode === "single" ? "is-active" : undefined}><input type="radio" name={names.mode} value="single" checked={mode === "single"} onChange={() => setMode("single")} />Khách chọn 1</label>
          <label className={mode === "multiple" ? "is-active" : undefined}><input type="radio" name={names.mode} value="multiple" checked={mode === "multiple"} onChange={() => setMode("multiple")} />Khách chọn nhiều</label>
        </div>
        <label className="option-group-required">
          <input type="checkbox" name={names.required} value={requiredValue} checked={required} onChange={(event) => setRequired(event.target.checked)} />
          Bắt buộc chọn
        </label>
      </div>
      <div className="option-group-rows">
        <div className="option-group-row option-group-row-head" aria-hidden="true"><span>Lựa chọn</span><span>Phụ thu (₫)</span><span /></div>
        {rows.map((row, index) => (
          <div className="option-group-row" key={row.key}>
            <input className="ui-input" aria-label={`Tên lựa chọn ${index + 1}`} required maxLength={80} value={row.name} placeholder={index === 0 ? "Ví dụ: Lớn" : "Tên lựa chọn"}
              onChange={(event) => updateRow(row.key, { name: event.target.value.replace(/\r?\n/g, " ") })} />
            <input className="ui-input" aria-label={`Phụ thu cho lựa chọn ${index + 1}`} type="number" inputMode="numeric" min={0} max={1000000000} step={1} value={row.price} placeholder="0"
              onChange={(event) => updateRow(row.key, { price: event.target.value })} />
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`Xóa lựa chọn ${index + 1}`} disabled={rows.length <= 2}
              onClick={() => setRows(rows.filter((item) => item.key !== row.key))}><SidebarIcon name="close" /></button>
          </div>
        ))}
        <div className="option-group-rows-foot">
          <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" disabled={rows.length >= MAX_OPTIONS}
            onClick={() => setRows([...rows, { key: rowKey++, name: "", price: "" }])}><SidebarIcon name="plus" />Thêm lựa chọn</button>
          <p className="ui-hint">{filledCount < 2 ? "Cần ít nhất 2 lựa chọn." : `${filledCount}/${MAX_OPTIONS} lựa chọn · để trống phụ thu nếu không tính thêm tiền.`}</p>
        </div>
      </div>
      <input type="hidden" name={names.options} value={serialized} />
    </div>
  );
}
