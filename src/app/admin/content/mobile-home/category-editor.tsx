"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { categoryImageMaxBytes } from "@/lib/image-info";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { categoryIcons, inputTime, type HomeSectionItem } from "@/lib/mobile-home";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import { ColorField } from "./color-field";
import Navigation from "./navigation-fields";
import { categoryGlyphs } from "./category-glyphs";

type Props = {
  sectionId: string;
  item?: HomeSectionItem;
  categories: { slug: string; name: string }[];
  saveAction: (data: FormData) => Promise<void>;
};

function Fields({ item, categories, close }: Pick<Props, "item" | "categories"> & { close: () => void }) {
  const { pending } = useFormStatus();
  const [title, setTitle] = useState(item?.title ?? "");
  const start = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLInputElement>(null);
  function checkSchedule() {
    const from = start.current?.value;
    const until = end.current?.value;
    end.current?.setCustomValidity(from && until && from >= until ? "Thời gian kết thúc phải sau thời gian bắt đầu." : "");
  }
  const [icon, setIcon] = useState(item?.icon ?? "food");
  const [tint, setTint] = useState(item?.tint ?? "");
  const [soft, setSoft] = useState(item?.soft ?? "");
  const [fileUrl, setFileUrl] = useState("");
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const image = fileUrl || (!removed && item?.image_url);
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);

  function selectFile(input: HTMLInputElement) {
    const selected = input.files?.[0];
    if (!selected) { setFileUrl(""); setError(""); return; }
    const problem = selected.size > categoryImageMaxBytes ? "Ảnh vượt quá 3 MB. Hãy chọn tệp nhỏ hơn."
      : !["image/png", "image/jpeg", "image/webp"].includes(selected.type) ? "Hãy chọn ảnh PNG, JPG hoặc WebP." : "";
    setError(problem);
    setFileUrl(problem ? "" : URL.createObjectURL(selected));
    if (problem) input.value = "";
    else setRemoved(false);
  }

  function clearImage(remove: boolean) {
    if (file.current) file.current.value = "";
    setFileUrl("");
    setRemoved(remove);
    setError("");
  }

  return <>
    <fieldset className="ui-dialog-body mh-dialog-fields" disabled={pending}>
      <section className="ui-form-section">
        <label className="ui-field"><span className="ui-required">Tiêu đề danh mục</span><input className="ui-input" name="title" required maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <div className="ui-form-grid">
          <div className="ui-field">
            <span>Ảnh danh mục</span>
            <div className="mh-media">
              <div className="mh-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {image ? <img alt="Ảnh danh mục" src={image} onError={() => setError("Không đọc được ảnh. Hãy chọn ảnh khác hoặc gỡ ảnh.")} /> : <SidebarIcon name="image" />}
              </div>
              <div>
                <input hidden type="file" name="image_file" accept="image/png,image/jpeg,image/webp" ref={file} onChange={e => selectFile(e.target)} />
                <div className="mh-media-actions">
                  <button type="button" className="ui-btn ui-btn-sm" onClick={() => file.current?.click()}>{image ? "Đổi ảnh" : "Tải ảnh lên"}</button>
                  {image && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => clearImage(true)}>Gỡ ảnh</button>}
                  {!image && item?.image_url && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => clearImage(false)}>Hoàn tác</button>}
                </div>
                <span className="ui-hint">PNG, JPG hoặc WebP, tối đa 3 MB. Nên dùng ảnh vuông 256 × 256 px.</span>
              </div>
            </div>
            {removed && <input type="hidden" name="remove_image" value="on" />}
            {error && <span className="ui-error" role="alert">{error}</span>}
          </div>
          <div className="mh-tile-preview">
            <span>Xem trước trên app</span>
            <div className="mh-tile">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {image ? <img src={image} alt="" /> : <span style={{ backgroundColor: /^#[a-f0-9]{6}$/i.test(soft) ? soft : "#F1F5F9", color: /^#[a-f0-9]{6}$/i.test(tint) ? tint : "#2563EB" }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{categoryGlyphs[icon as keyof typeof categoryGlyphs] ?? categoryGlyphs.all}</svg>
              </span>}
              <b title={title}>{title.trim() || "Danh mục"}</b>
            </div>
          </div>
        </div>
      </section>
      <section className="ui-form-section">
        <h3>Khi không có ảnh</h3>
        <label className="ui-field">Biểu tượng<select className="ui-select" name="icon" value={icon} onChange={e => setIcon(e.target.value)}>
          {Object.entries(categoryIcons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <div className="ui-form-grid">
          <ColorField name="tint" label="Màu biểu tượng" defaultValue={item?.tint} onValue={setTint} placeholder="#2563EB" hint="Để trống: màu mặc định." />
          <ColorField name="soft" label="Màu nền" defaultValue={item?.soft} onValue={setSoft} placeholder="#F1F5F9" hint="Để trống: màu mặc định." />
        </div>
      </section>
      <section className="ui-form-section">
        <h3>Khi khách bấm vào</h3>
        <Navigation item={item} categories={categories} />
      </section>
      <section className="ui-form-section">
        <h3>Thời gian hiển thị</h3>
        <div className="ui-form-grid">
          <label className="ui-field">Bắt đầu<input className="ui-input" type="datetime-local" ref={start} onChange={checkSchedule} name="start_at" defaultValue={inputTime(item?.start_at ?? null)} /></label>
          <label className="ui-field">Kết thúc<input className="ui-input" type="datetime-local" ref={end} onChange={checkSchedule} name="end_at" defaultValue={inputTime(item?.end_at ?? null)} /></label>
        </div>
        <p className="ui-note">Giờ Việt Nam. Để trống cả hai mốc để hiển thị không giới hạn sau khi xuất bản.</p>
      </section>
    </fieldset>
    <div className="ui-dialog-actions">
      <button type="button" disabled={pending} className="ui-btn" onClick={close}>Hủy</button>
      <button className="ui-btn ui-btn-primary" type="submit" disabled={pending || (!!fileUrl && !!error)} aria-live="polite">{pending ? "Đang lưu…" : item ? "Lưu thay đổi" : "Thêm danh mục"}</button>
    </div>
  </>;
}

export default function CategoryEditor({ sectionId, item, categories, saveAction }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const heading = useId();
  const close = () => dialog.current?.close();
  return <>
    <button type="button" aria-haspopup="dialog" className={item ? "ui-btn ui-btn-sm" : "ui-btn"} aria-label={item ? `Sửa "${item.title}"` : undefined}
      onClick={() => { setOpened(true); dialog.current?.showModal(); }}>
      {item ? "Sửa" : <><SidebarIcon name="plus" />Thêm danh mục</>}
    </button>
    <dialog ref={dialog} className="ui-dialog al-dialog-wide" aria-labelledby={heading} onMouseDown={closeOnBackdrop} onClose={() => setOpened(false)}>
      <DialogHead id={heading} title={item ? "Sửa danh mục" : "Thêm danh mục"} onClose={close} />
      {opened && <form action={saveAction} onReset={close}>
        <input type="hidden" name="section_id" value={sectionId} />
        {item && <><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} /></>}
        <Fields item={item} categories={categories} close={close} />
      </form>}
    </dialog>
  </>;
}
