"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { merchandiseModeLabels } from "@/lib/merchandise-mode";
import { saveBusinessCategory } from "./actions";

type Category = { id: string; name: string; description: string; merchandise_mode: string; theme_family: string };

/** "Thêm ngành hàng" or "Sửa" of one row, with the form in a dialog. */
export default function CategoryFormButton({ category, families, className }: { category?: Category; families: Record<string, string>; className: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className={className} aria-label={category ? `Sửa ${category.name}` : undefined} onClick={() => setOpen(true)}>{category ? "Sửa" : <><SidebarIcon name="plus" />Thêm ngành hàng</>}</button>
    {open && createPortal(<dialog ref={dialog} className="ui-dialog" aria-labelledby={id} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
      <DialogHead id={id} title={category ? "Sửa ngành hàng" : "Thêm ngành hàng"} note="Chủ cửa hàng chọn ngành hàng này khi tạo cửa hàng." onClose={close} />
      <form action={saveBusinessCategory}>
        <div className="ui-dialog-body bc-form">
          {category && <input type="hidden" name="id" value={category.id} />}
          <label className="ui-field"><span className="ui-required">Tên ngành hàng</span><input className="ui-input" name="name" required minLength={2} maxLength={100} defaultValue={category?.name} placeholder="Ví dụ: Quán cà phê" autoFocus />
            <span className="ui-hint">Mã ngành hàng được tạo tự động từ tên và thay đổi khi sửa tên.</span></label>
          <label className="ui-field">Loại nghiệp vụ<select className="ui-select" name="merchandise_mode" defaultValue={category?.merchandise_mode ?? "general"}>{Object.entries(merchandiseModeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            <span className="ui-hint">Quyết định cách hiển thị biểu mẫu sản phẩm cho cửa hàng thuộc ngành này.</span></label>
          <label className="ui-field">Nhóm giao diện<select className="ui-select" name="theme_family" defaultValue={category?.theme_family ?? "general"}>{Object.entries(families).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="ui-field">Mô tả<textarea className="ui-textarea" name="description" rows={2} maxLength={500} defaultValue={category?.description ?? ""} placeholder="Mô tả ngắn về ngành hàng" /></label>
        </div>
        <Actions onClose={close} label={category ? "Lưu thay đổi" : "Thêm ngành hàng"} />
      </form>
    </dialog>, document.body)}
  </>;
}

/** The result is a message on the page behind, so the dialog closes once the save has ended. */
function Actions({ label, onClose }: { label: string; onClose: () => void }) {
  const { pending } = useFormStatus();
  const sent = useRef(false);
  useEffect(() => {
    if (pending) sent.current = true;
    else if (sent.current) onClose();
  }, [pending, onClose]);
  return <div className="ui-dialog-actions">
    <button type="button" className="ui-btn" onClick={onClose}>Hủy</button>
    <button type="submit" className="ui-btn ui-btn-primary" disabled={pending} aria-busy={pending}>{pending ? "Đang lưu…" : label}</button>
  </div>;
}
