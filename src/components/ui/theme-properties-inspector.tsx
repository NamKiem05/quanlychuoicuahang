"use client";

import "./theme-color-field.css";
import { useState } from "react";
import { ImagePreview } from "@/components/ui/image-field";
import { themeImagePublicUrl } from "@/lib/theme-pages";
import { readProperty } from "@/lib/theme-property-access";
import { maxThemeImageBytes } from "@/lib/theme-studio-image";
import type { PropertyChange, PropertyContext, PropertyField, PropertyNode, PropertyTab } from "@/lib/theme-property-schema";

const tabs = { content: "Nội dung", design: "Thiết kế", advanced: "Nâng cao" } as const;
type Upload = (form: FormData) => Promise<{ key?: string; error?: string }>;
type Change = (fieldId: string, change: PropertyChange) => void;

function InspectorField({ field, context, change, upload }: {
  field: PropertyField; context: PropertyContext; change: Change; upload?: Upload;
}) {
  const { control } = field;
  const { effective, canReset, source } = readProperty(field, context);
  const [invalid, setInvalid] = useState<{ text: string; at: typeof effective }>();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const invalidText = invalid?.at === effective ? invalid?.text : undefined;
  const disabled = !context.canEdit || field.access === "read" || uploading;
  const reset = () => { setInvalid(undefined); change(field.id, { kind: "reset" }); };
  const commit = (value: unknown, text = String(value)) => {
    if (!field.validate(value)) { setInvalid({ text, at: effective }); return; }
    setInvalid(undefined);
    change(field.id, { kind: "set", value });
  };

  async function uploadFile(file: File) {
    if (!upload || disabled) return;
    if (!file.size || file.size > maxThemeImageBytes) { setMessage("Chọn ảnh có dung lượng tối đa 3 MB."); return; }
    const form = new FormData();
    form.set("image", file);
    setUploading(true);
    setMessage("Đang tải ảnh…");
    try {
      const result = await upload(form);
      if (!result.key || !field.validate(result.key)) { setMessage(result.error ?? "Chưa tải được ảnh."); return; }
      commit(result.key);
      setMessage("Đã tải ảnh.");
    } catch {
      setMessage("Chưa tải được ảnh. Kiểm tra kết nối và thử lại.");
    } finally {
      setUploading(false);
    }
  }

  const text = invalidText ?? String(effective ?? "");
  const inputProps = { disabled, title: field.help ?? field.label, "aria-invalid": invalidText !== undefined || undefined };
  return <div className="theme-property-field">
    <label>
      {field.label}{(control.kind === "number" || control.kind === "size") && control.unit ? ` (${control.unit})` : ""}
      {control.kind === "textarea" ? <textarea {...inputProps} value={text} maxLength={control.max} onChange={event => commit(event.target.value)} />
        : control.kind === "text" || control.kind === "link" ? <input {...inputProps} type="text" value={text}
          maxLength={control.max} inputMode={control.kind === "link" ? "url" : undefined} onChange={event => commit(event.target.value)} />
        : control.kind === "number" || control.kind === "size" ? <input {...inputProps} type="number" value={text}
          min={control.min} max={control.max} step={1} placeholder="Tự động"
          onChange={event => commit(event.currentTarget.valueAsNumber, event.currentTarget.value)} />
        : control.kind === "boolean" ? <input {...inputProps} type="checkbox" checked={effective === true}
          onChange={event => commit(event.target.checked)} />
        : control.kind === "select" || control.kind === "alignment" ? <select {...inputProps} value={text}
          onChange={event => event.target.value === "" ? reset() : commit(event.target.value)}>
          <option value="">Mặc định</option>
          {Object.entries(control.options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        : control.kind === "color" ? <span className="theme-color-field" data-unset={source === "default" || undefined}>
          {/* Swatch picker plus hex text; empty text means "follow the theme". */}
          <input {...inputProps} type="color" aria-label={`${field.label}: chọn màu`}
            value={typeof effective === "string" && /^#[0-9a-f]{6}$/i.test(effective) ? effective : "#ffffff"}
            onChange={event => commit(event.target.value)} />
          <input {...inputProps} type="text" aria-label={`${field.label}: mã màu`} maxLength={7} spellCheck={false}
            placeholder="Theo giao diện" value={source === "default" && invalidText === undefined ? "" : text}
            onChange={event => {
              const raw = event.target.value.trim();
              if (!raw) { reset(); return; }
              commit(raw.startsWith("#") ? raw.toLowerCase() : `#${raw.toLowerCase()}`, raw);
            }} />
        </span>
        : <input {...inputProps} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || !upload}
          onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadFile(file); }} />}
    </label>
    {control.kind === "image" && (typeof effective === "string" && effective
      ? <ImagePreview src={themeImagePublicUrl(effective) ?? effective} alt={field.label} />
      : <small>Chưa chọn ảnh.</small>)}
    {field.help && <small>{field.help}</small>}
    {invalidText !== undefined && <small role="alert">Giá trị chưa hợp lệ.</small>}
    {message && <small role="status">{message}</small>}
    {(canReset || invalidText !== undefined) && <button type="button" disabled={disabled} onClick={reset}>
      {control.kind === "image" ? "Gỡ ảnh" : "Đặt lại"}
    </button>}
  </div>;
}

export default function ThemePropertiesInspector({ node, context, change, upload, children, advancedActions }: {
  node: PropertyNode; context: PropertyContext; change: Change; upload?: Upload;
  children?: React.ReactNode; advancedActions?: React.ReactNode;
}) {
  const [tab, setTab] = useState<PropertyTab>(node.kind === "component" && node.children ? "design" : "content");
  const groups = node.groups.map(group => ({ ...group, fields: group.fields.filter(field => field.available?.(context) !== false) }))
    .filter(group => group.fields.length);
  const availableTabs = (Object.keys(tabs) as PropertyTab[]).filter(candidate => groups.some(group => group.tab === candidate));
  const activeTab = availableTabs.includes(tab) ? tab : availableTabs[0];

  return <aside className="theme-studio-panel theme-properties-inspector" aria-label="Thuộc tính">
    <h3>{node.label}</h3>
    {children}
    <div className="theme-editor-tabs" role="group" aria-label="Nhóm thuộc tính">
      {availableTabs.map(candidate => <button key={candidate} type="button" aria-pressed={candidate === activeTab}
        onClick={() => setTab(candidate)}>{tabs[candidate]}</button>)}
    </div>
    {groups.map(group => <details key={group.id} open hidden={group.tab !== activeTab}>
      <summary>{group.label}{group.id === "position" ? context.device === "mobile" ? " · Mobile" : " · Desktop / Tablet" : ""}</summary>
      {group.fields.map(field => <InspectorField key={group.id === "position" ? `${field.id}:${context.device}` : field.id}
        field={field} context={context} change={change} upload={upload} />)}
    </details>)}
    {activeTab === "advanced" && advancedActions}
  </aside>;
}
