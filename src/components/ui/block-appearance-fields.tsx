"use client";

import "./theme-color-field.css";
import { useState } from "react";
import { ImagePreview } from "@/components/ui/image-field";
import { themeImagePublicUrl } from "@/lib/theme-pages";
import {
  blockBorderWidth, blockChoices, blockColors, blockDimensions, blockExtraColors, blockOverlay, blockSpacing,
  themeStudioImageKey, type BlockAppearance,
} from "@/lib/theme-pages";
import { maxThemeImageBytes } from "@/lib/theme-studio-image";

type Upload = (form: FormData) => Promise<{ key?: string; error?: string }>;
type NumberKey = keyof typeof blockDimensions | keyof typeof blockSpacing | keyof typeof blockBorderWidth | keyof typeof blockOverlay;
type ColorKey = keyof typeof blockColors | keyof typeof blockExtraColors;
type ChoiceKey = keyof typeof blockChoices;

/**
 * Design fields for a block or panel. `extended` adds spacing, text, border/shadow and
 * background image; it is only meant for page blocks (cart, checkout and buttons keep the base set).
 */
export default function BlockAppearanceFields({ value = {}, onChange, showButtonColor = true, extended = false, upload, backgroundImage = true }: {
  value?: BlockAppearance;
  onChange: (next?: BlockAppearance) => void;
  showButtonColor?: boolean;
  extended?: boolean;
  upload?: Upload;
  /** False for shared component templates: theme images are stored per theme. */
  backgroundImage?: boolean;
}) {
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);

  function set<K extends keyof BlockAppearance>(key: K, next: BlockAppearance[K] | undefined) {
    const copy = { ...value };
    if (next === undefined) delete copy[key];
    else copy[key] = next;
    onChange(Object.keys(copy).length ? copy : undefined);
  }

  function color(key: ColorKey, label: string) {
    const current = value[key];
    return <div className="theme-property-field" key={key}>
      <label>{label}
        <span className="theme-color-field" data-unset={current === undefined || undefined}>
          <input type="color" aria-label={`${label}: chọn màu`} value={current ?? "#ffffff"} onChange={event => set(key, event.target.value)} />
          <input type="text" aria-label={`${label}: mã màu`} maxLength={7} spellCheck={false} placeholder="Theo giao diện"
            defaultValue={current ?? ""} key={current ?? "unset"} onBlur={event => {
              const raw = event.target.value.trim().toLowerCase();
              if (!raw) set(key, undefined);
              else if (/^#?[0-9a-f]{6}$/.test(raw)) set(key, raw.startsWith("#") ? raw : `#${raw}`);
              else event.target.value = current ?? "";
            }} />
        </span>
      </label>
      {current !== undefined && <button type="button" onClick={() => set(key, undefined)}>Theo giao diện</button>}
    </div>;
  }

  function size(key: NumberKey, field: { label: string; min: number; max: number; step: number }, unit = "px") {
    const current = value[key];
    return <label key={key}>{field.label} · {current === undefined ? "Tự động" : `${current} ${unit}`}
      <input type="range" min={field.min} max={field.max} step={field.step} value={current ?? field.min}
        aria-valuetext={current === undefined ? "Tự động" : `${current} ${unit}`}
        onChange={event => set(key, Number(event.target.value))} />
    </label>;
  }

  function choice(key: ChoiceKey) {
    const { label, options } = blockChoices[key];
    return <label key={key}>{label}
      <select value={value[key] ?? ""} onChange={event => set(key, (event.target.value || undefined) as BlockAppearance[ChoiceKey])}>
        <option value="">Theo giao diện</option>
        {Object.entries(options).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </label>;
  }

  async function uploadBackground(file: File) {
    if (!upload || uploading) return;
    if (!file.size || file.size > maxThemeImageBytes) { setMessage("Chọn ảnh có dung lượng tối đa 2 MB."); return; }
    const form = new FormData();
    form.set("image", file);
    setUploading(true);
    setMessage("Đang tải ảnh…");
    try {
      const result = await upload(form);
      if (!result.key || !themeStudioImageKey.test(result.key)) { setMessage(result.error ?? "Chưa tải được ảnh."); return; }
      set("backgroundImage", result.key);
      setMessage("Đã tải ảnh nền.");
    } catch {
      setMessage("Chưa tải được ảnh. Kiểm tra kết nối và thử lại.");
    } finally {
      setUploading(false);
    }
  }

  return <>
    <fieldset>
      <legend>Giao diện</legend>
      {(Object.keys(blockColors) as (keyof typeof blockColors)[]).filter(key => showButtonColor || key !== "button").map(key => color(key, blockColors[key]))}
      {(Object.keys(blockDimensions) as (keyof typeof blockDimensions)[]).map(key => size(key, blockDimensions[key]))}
    </fieldset>
    {extended && <>
      <fieldset>
        <legend>Khoảng cách</legend>
        {(Object.keys(blockSpacing) as (keyof typeof blockSpacing)[]).map(key => size(key, blockSpacing[key]))}
      </fieldset>
      <fieldset>
        <legend>Chữ</legend>
        {choice("textAlign")}{choice("textSize")}
      </fieldset>
      <fieldset>
        <legend>Viền và đổ bóng</legend>
        {size("borderWidth", blockBorderWidth.borderWidth)}
        {color("borderColor", blockExtraColors.borderColor)}
        {choice("shadow")}
      </fieldset>
      {backgroundImage && <fieldset>
        <legend>Ảnh nền</legend>
        {upload ? <label>Ảnh nền
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={event => {
            const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadBackground(file);
          }} />
        </label> : <p>Tải ảnh nền trong Theme Studio.</p>}
        {value.backgroundImage && <ImagePreview src={themeImagePublicUrl(value.backgroundImage)} alt="Ảnh nền" />}
        {value.backgroundImage && <button type="button" disabled={uploading} onClick={() => set("backgroundImage", undefined)}>Gỡ ảnh nền</button>}
        {message && <p role="status">{message}</p>}
        {choice("backgroundFit")}
        {size("overlay", blockOverlay.overlay, "%")}
      </fieldset>}
    </>}
    <button type="button" disabled={Object.keys(value).length === 0} onClick={() => onChange(undefined)}>Dùng giao diện mặc định</button>
  </>;
}
