"use client";

import { useId, useRef, type ReactNode, type SyntheticEvent } from "react";

type SaveAction = (formData: FormData) => Promise<void>;
/** Closes the dialog the event happened in (Hủy, or a form as it is sent). */
const closeDialog = (event: SyntheticEvent<HTMLElement>) => event.currentTarget.closest("dialog")?.close();

type StoreTableFields = { id: string; name: string; area: string; sort_order: number; is_active: boolean };

/**
 * Dialogs of the table page: "+ Thêm bàn" and "Sửa" on each table. Both forms post to the same server
 * action as before (owner check and validation stay on the server). A dialog closes as its form is
 * sent; the page then reloads with the change and a toast.
 */
function TableDialog({ trigger, triggerClassName, title, note, children }: {
  trigger: ReactNode; triggerClassName: string; title: string; note?: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className={triggerClassName} onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} className="tables-dialog" aria-labelledby={titleId}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <button type="button" className="tables-dialog-close" aria-label="Đóng" onClick={close}>×</button>
      <h2 id={titleId}>{title}</h2>
      {note && <p>{note}</p>}
      {children}
    </dialog>
  </>;
}

function FormButtons({ submitLabel }: { submitLabel: string }) {
  return <div className="tables-dialog-actions">
    <button type="button" className="tables-button" onClick={closeDialog}>Hủy</button>
    <button type="submit" className="tables-button tables-button-primary">{submitLabel}</button>
  </div>;
}

/** The form is keyed on the next sort order so it comes back empty, with the next number, after each table added. */
export default function AddTableDialog({ action, nextSortOrder }: { action: SaveAction; nextSortOrder: number }) {
  return <TableDialog trigger="+ Thêm bàn" triggerClassName="tables-button tables-button-primary" title="Thêm bàn" note="Mỗi bàn có một mã QR riêng để khách quét và gọi món.">
    <form key={nextSortOrder} action={action} className="tables-form tables-form-dialog" onSubmit={closeDialog}>
      <label className="is-wide">Tên bàn<input name="name" required maxLength={40} placeholder="Ví dụ: Bàn 1, A3, Phòng VIP" autoFocus /></label>
      <label><span>Khu vực <small>(không bắt buộc)</small></span><input name="area" maxLength={40} placeholder="Ví dụ: Tầng 1" /></label>
      <label>Thứ tự<input name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={nextSortOrder} required /></label>
      <FormButtons submitLabel="Thêm bàn" />
    </form>
  </TableDialog>;
}

/**
 * "Sửa" on a table: its fields and status, then the disruptive actions (new QR code, delete), which
 * come from the page as server forms. The form is keyed on the saved values so a reopened dialog shows them.
 */
export function EditTableDialog({ action, table, dangerActions }: { action: SaveAction; table: StoreTableFields; dangerActions: ReactNode }) {
  const savedKey = [table.name, table.area, table.sort_order, table.is_active].join("|");
  return <TableDialog trigger="Sửa" triggerClassName="tables-link" title={`Sửa ${table.name}`}>
    <form key={savedKey} action={action} className="tables-form tables-form-dialog" onSubmit={closeDialog}>
        <input type="hidden" name="table_id" value={table.id} />
        <label className="is-wide">Tên bàn<input name="name" required maxLength={40} defaultValue={table.name} /></label>
        <label><span>Khu vực <small>(không bắt buộc)</small></span><input name="area" maxLength={40} defaultValue={table.area} placeholder="Ví dụ: Tầng 1" /></label>
        <label>Thứ tự<input name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={table.sort_order} required /></label>
        <label className="is-wide">Trạng thái<select name="is_active" defaultValue={table.is_active ? "true" : "false"}>
          <option value="true">Đang mở</option><option value="false">Tắt (không nhận gọi món)</option>
        </select></label>
        <FormButtons submitLabel="Lưu" />
    </form>
    <div className="tables-dialog-danger" onSubmit={closeDialog}>{dangerActions}</div>
  </TableDialog>;
}
