"use client";

import { useActionState, useRef, useState } from "react";
import { ThemeBlockContent } from "@/components/storefront/theme-sections";
import BlockAppearanceFields from "@/components/ui/block-appearance-fields";
import BuilderPropertyFields from "@/components/ui/builder-property-fields";
import { themeComponentPreviewData } from "@/components/ui/theme-component-preview-data";
import { blockAppearanceStyle, createBuilderBlock, type BlockAppearance, type BuilderTemplate } from "@/lib/theme-pages";
import { createComponentTemplate, deleteComponentTemplate, updateComponentTemplate } from "./component-library-actions";

/** Create a component template, or edit one when `template` is given. */
export default function CreateComponentTemplate({ template }: { template?: BuilderTemplate }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editing = Boolean(template);
  const [draft, setDraft] = useState(() => {
    const block = createBuilderBlock("custom", "component-preview");
    return template ? { ...block, builder: template.builder } : block;
  });
  const [appearance, setAppearance] = useState<BlockAppearance | undefined>(template?.appearance);
  const [view, setView] = useState<"content" | "design">("content");
  const [error, action, pending] = useActionState(editing ? updateComponentTemplate : createComponentTemplate, "");
  const style = blockAppearanceStyle(appearance);
  return <>
    <button type="button" className={editing ? "theme-secondary" : "theme-primary"} onClick={() => dialog.current?.showModal()}>
      {editing ? "Sửa" : "Tạo component"}
    </button>
    <dialog ref={dialog} className="component-status-dialog component-template-dialog" aria-label={editing ? `Sửa ${template?.name}` : "Tạo component"}>
      <h3>{editing ? `Sửa component · ${template?.name}` : "Tạo component"}</h3>
      <form action={action} className="theme-form">
        {template && <><input type="hidden" name="template" value={template.id} />
          <input type="hidden" name="updatedAt" value={template.updatedAt ?? ""} /></>}
        <label>Tên trong thư viện<input name="name" required minLength={2} maxLength={100} defaultValue={template?.name} /></label>
        <input type="hidden" name="builder" value={JSON.stringify(draft.builder)} />
        <input type="hidden" name="appearance" value={appearance ? JSON.stringify(appearance) : ""} />
        <div className="theme-editor-tabs" role="group" aria-label="Nhóm thuộc tính">
          <button type="button" aria-pressed={view === "content"} onClick={() => setView("content")}>Nội dung</button>
          <button type="button" aria-pressed={view === "design"} onClick={() => setView("design")}>Thiết kế</button>
        </div>
        <div hidden={view !== "content"}>
          {draft.builder && <BuilderPropertyFields builder={draft.builder} onChange={builder => setDraft(current => ({ ...current, builder }))} />}
        </div>
        <div hidden={view !== "design"}>
          <BlockAppearanceFields value={appearance} onChange={setAppearance} extended backgroundImage={false} />
        </div>
        <section className="published-theme-block" aria-label="Xem trước component" style={style}
          data-block-appearance={Boolean(appearance) || undefined} data-block-text={Boolean(appearance?.text) || undefined}>
          <ThemeBlockContent block={{ ...draft, appearance }} data={themeComponentPreviewData} />
        </section>
        {editing && <p className="theme-editor-hint">Các trang đã chèn component này không thay đổi theo. Chỉ lần chèn sau mới dùng bản đã sửa.</p>}
        {error && <p role="alert" className="theme-feedback is-error">{error}</p>}
        <div className="theme-studio-tools">
          <button type="button" className="theme-secondary" onClick={() => dialog.current?.close()}>Đóng</button>
          <button type="submit" className="theme-primary" disabled={pending}>{pending ? "Đang lưu…" : editing ? "Lưu thay đổi" : "Lưu component"}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function DeleteComponentTemplate({ template }: { template: Pick<BuilderTemplate, "id" | "name"> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, action, pending] = useActionState(deleteComponentTemplate, "");
  return <>
    <button type="button" className="theme-secondary" onClick={() => dialog.current?.showModal()}>Xóa</button>
    <dialog ref={dialog} className="component-status-dialog" aria-label={`Xóa ${template.name}`}>
      <h3>Xóa component “{template.name}”?</h3>
      <p>Component sẽ biến mất khỏi mục “Khối có sẵn” trong Theme Studio. Các trang đã chèn component này vẫn giữ nguyên nội dung.</p>
      <form action={action} className="theme-form">
        <input type="hidden" name="template" value={template.id} />
        <label><input type="checkbox" name="confirm" value="yes" required /> Tôi hiểu và muốn xóa</label>
        {error && <p role="alert" className="theme-feedback is-error">{error}</p>}
        <div className="theme-studio-tools">
          <button type="button" className="theme-secondary" onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className="theme-primary" disabled={pending}>{pending ? "Đang xóa…" : "Xóa component"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
