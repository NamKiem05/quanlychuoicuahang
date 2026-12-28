"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import CategoryForm, { type Category } from "./category-form";

/** Button that opens the category form in a dialog: a new category, or the given one to edit or delete. */
export default function CategoryDialog({ storeId, imagesAvailable, category, className, label, children }: {
  storeId: string; imagesAvailable: boolean; category?: Category; className: string; label?: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = `category-dialog-${category?.id ?? "new"}`;
  const close = () => dialog.current?.close();

  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  return <>
    <button type="button" className={className} aria-haspopup="dialog" aria-label={label} onClick={() => setOpen(true)}>{children}</button>
    {open && <dialog ref={dialog} className="ui-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
      <DialogHead id={titleId} title={category ? "Sửa danh mục" : "Thêm danh mục"} note="Khách dùng danh mục để tìm nhanh trên thực đơn." onClose={close} />
      <CategoryForm storeId={storeId} imagesAvailable={imagesAvailable} category={category} />
    </dialog>}
  </>;
}
