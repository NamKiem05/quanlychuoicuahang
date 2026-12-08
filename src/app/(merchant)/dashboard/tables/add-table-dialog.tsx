"use client";

import { useRef } from "react";

/**
 * "+ Thêm bàn" button of the table list: opens a dialog with the new-table form. The form posts to the
 * same server action as before (owner check and validation stay on the server). The dialog closes as the
 * form is sent; the page then reloads with the new table and a toast. The form is keyed on the next sort
 * order so it comes back empty, with the next number, after each table added.
 */
export default function AddTableDialog({ action, nextSortOrder }: { action: (formData: FormData) => Promise<void>; nextSortOrder: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className="tables-button tables-button-primary" onClick={() => dialog.current?.showModal()}>+ Thêm bàn</button>
    <dialog ref={dialog} className="tables-dialog" aria-labelledby="tables-add-title"
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <button type="button" className="tables-dialog-close" aria-label="Đóng" onClick={close}>×</button>
      <h2 id="tables-add-title">Thêm bàn</h2>
      <p>Mỗi bàn có một mã QR riêng để khách quét và gọi món.</p>
      <form key={nextSortOrder} action={action} className="tables-form tables-form-dialog" onSubmit={close}>
        <label className="is-wide">Tên bàn<input name="name" required maxLength={40} placeholder="Ví dụ: Bàn 1, A3, Phòng VIP" autoFocus /></label>
        <label><span>Khu vực <small>(không bắt buộc)</small></span><input name="area" maxLength={40} placeholder="Ví dụ: Tầng 1" /></label>
        <label>Thứ tự<input name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={nextSortOrder} required /></label>
        <div className="tables-dialog-actions">
          <button type="button" className="tables-button" onClick={close}>Hủy</button>
          <button type="submit" className="tables-button tables-button-primary">Thêm bàn</button>
        </div>
      </form>
    </dialog>
  </>;
}
