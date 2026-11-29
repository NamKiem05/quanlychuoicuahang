"use client";

import { useActionState, useRef, useState } from "react";
import { ThemeBlockContent } from "@/components/storefront/theme-sections";
import BuilderPropertyFields from "@/components/ui/builder-property-fields";
import { themeComponentPreviewData } from "@/components/ui/theme-component-preview-data";
import { createBuilderBlock } from "@/lib/theme-pages";
import { createComponentTemplate } from "./component-library-actions";

export default function CreateComponentTemplate() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(() => createBuilderBlock("custom", "component-preview"));
  const [error, action, pending] = useActionState(createComponentTemplate, "");
  return <>
    <button type="button" className="theme-primary" onClick={() => dialog.current?.showModal()}>Tạo component</button>
    <dialog ref={dialog} className="component-status-dialog" aria-label="Tạo component">
      <h3>Tạo component</h3>
      <form action={action} className="theme-form">
        <label>Tên trong thư viện<input name="name" required minLength={2} maxLength={100} /></label>
        <input type="hidden" name="builder" value={JSON.stringify(draft.builder)} />
        {draft.builder && <BuilderPropertyFields builder={draft.builder} onChange={builder => setDraft(current => ({ ...current, builder }))} />}
        <section className="published-theme-block" aria-label="Xem trước component">
          <ThemeBlockContent block={draft} data={themeComponentPreviewData} />
        </section>
        {error && <p role="alert" className="theme-feedback is-error">{error}</p>}
        <div className="theme-studio-tools">
          <button type="button" className="theme-secondary" onClick={() => dialog.current?.close()}>Đóng</button>
          <button type="submit" className="theme-primary" disabled={pending}>{pending ? "Đang lưu…" : "Lưu component"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
