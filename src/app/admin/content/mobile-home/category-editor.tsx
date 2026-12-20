"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { categoryImageMaxBytes } from "@/lib/image-info";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { categoryIcons, inputTime, type HomeSectionItem } from "@/lib/mobile-home";
import Navigation from "./navigation-fields";
import { categoryGlyphs } from "./category-glyphs";

type Props = {
  sectionId: string;
  item?: HomeSectionItem;
  categories: { slug: string; name: string }[];
  saveAction: (data: FormData) => Promise<void>;
};

function ColorField({ name, label, fallback, value, change }: {
  name: string; label: string; fallback: string; value: string; change: (value: string) => void;
}) {
  const id = useId();
  return <div className="ce-field">
    <label htmlFor={id}>{label}</label>
    <div className="ce-color">
      <input type="color" aria-label={"Chọn " + label.toLowerCase()} value={/^#[0-9a-f]{6}$/i.test(value) ? value : fallback}
        onChange={e => change(e.target.value.toUpperCase())} />
      <input id={id} name={name} value={value} maxLength={7} pattern="#[a-fA-F0-9]{6}" title="Nhập dấu # và 6 ký tự màu hex" placeholder={fallback} onChange={e => change(e.target.value)} />
    </div>
  </div>;
}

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
    <div className="ce-scroll">
    <fieldset className="ce-body" disabled={pending}>
      <div className="ce-columns">
        <section>
          <h3>Thông tin danh mục</h3>
          <label>Tiêu đề danh mục<input name="title" required maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <div className="ce-field">
            <span>Ảnh danh mục</span>
            <div className="ce-media">
              <div className="ce-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {image ? <img alt="Ảnh danh mục" src={image} onError={() => setError("Không đọc được ảnh. Hãy chọn ảnh khác hoặc gỡ ảnh.")} /> : <SidebarIcon name="image" />}
              </div>
              <div>
                <input hidden type="file" name="image_file" accept="image/png,image/jpeg,image/webp" ref={file} onChange={e => selectFile(e.target)} />
                <button type="button" className="ce-link" onClick={() => file.current?.click()}>{image ? "Thay ảnh" : "Tải ảnh lên"}</button>
                {image && <button type="button" className="ce-link ce-remove" onClick={() => clearImage(true)}>Gỡ ảnh</button>}
                {!image && item?.image_url && <button type="button" className="ce-link" onClick={() => clearImage(false)}>Khôi phục</button>}
                <small>PNG, JPG hoặc WebP · Tối đa 3 MB</small>
                <small>Khuyên dùng ảnh vuông 256 × 256 px.</small>
              </div>
            </div>
            {removed && <input type="hidden" name="remove_image" value="on" />}
            {error && <small role="alert">{error}</small>}
          </div>
        </section>
        <section>
          <h3>Giao diện hiển thị</h3>
          <label>Biểu tượng khi không có ảnh<select name="icon" value={icon} onChange={e => setIcon(e.target.value)}>
            {Object.entries(categoryIcons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className="ce-pair ce-colors">
            <ColorField name="tint" label="Màu biểu tượng" value={tint} change={setTint} fallback="#2563EB" />
            <ColorField name="soft" label="Màu nền" value={soft} change={setSoft} fallback="#F1F5F9" />
          </div>
          <small>{image ? "Gỡ ảnh để dùng biểu tượng và màu đã chọn." : "Để trống mã màu để dùng màu mặc định."}</small>
        </section>
      </div>
      <div className="ce-preview">
        <div><strong>Xem trước trên app</strong><small>{image ? "Ảnh hiển thị không có nền." : "Đang dùng biểu tượng."}</small></div>
        <div className="ce-tile">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {image ? <img src={image} alt="" /> : <span style={{ backgroundColor: /^#[a-f0-9]{6}$/i.test(soft) ? soft : "#F1F5F9", color: /^#[a-f0-9]{6}$/i.test(tint) ? tint : "#2563EB" }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{categoryGlyphs[icon as keyof typeof categoryGlyphs] ?? categoryGlyphs.all}</svg>
          </span>}
          <b title={title}>{title.trim() || "Danh mục"}</b>
        </div>
      </div>
      <section>
        <h3>Hành động điều hướng</h3>
        <Navigation item={item} categories={categories} />
      </section>
      <section>
        <h3>Thời gian hiển thị</h3>
        <div className="ce-pair">
          <label>Bắt đầu<input type="datetime-local" ref={start} onChange={checkSchedule} name="start_at" defaultValue={inputTime(item?.start_at ?? null)} /></label>
          <label>Kết thúc<input type="datetime-local" ref={end} onChange={checkSchedule} name="end_at" defaultValue={inputTime(item?.end_at ?? null)} /></label>
        </div>
        <small>Giờ Việt Nam (UTC+7). Để trống cả hai mốc để hiển thị không giới hạn sau khi xuất bản.</small>
      </section>
    </fieldset>
    </div>
    <div className="ce-footer">
      <button type="button" disabled={pending} className="content-secondary" onClick={close}>Hủy</button>
      <button className="content-primary" type="submit" disabled={pending || (!!fileUrl && !!error)} aria-live="polite">{pending ? "Đang lưu…" : item ? "Lưu thay đổi" : "Thêm danh mục"}</button>
    </div>
  </>;
}

export default function CategoryEditor({ sectionId, item, categories, saveAction }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const heading = useId();
  const close = () => dialog.current?.close();
  return <>
    <button type="button" aria-haspopup="dialog" className={item ? "ce-edit" : "ce-add"}
      onClick={() => { setOpened(true); dialog.current?.showModal(); }}>
      <SidebarIcon name={item ? "pencil" : "plus"} />{item ? "Sửa" : "Thêm danh mục"}
    </button>
    <dialog ref={dialog} className="ce-dialog" aria-labelledby={heading} onClose={() => setOpened(false)}>
      {opened && <form action={saveAction} onReset={close} className="content-form">
        <div className="ce-head">
          <h2 id={heading}>{item ? "Chỉnh sửa danh mục" : "Thêm danh mục"}</h2>
          <button type="button" aria-label="Đóng" onClick={close}><SidebarIcon name="close" /></button>
        </div>
        <input type="hidden" name="section_id" value={sectionId} />
        {item && <><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} /></>}
        <Fields item={item} categories={categories} close={close} />
      </form>}
    </dialog>
  </>;
}
