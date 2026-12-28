"use client";

import { useId, useRef, type ReactNode, type SyntheticEvent } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";

type SaveAction = (formData: FormData) => Promise<void>;
/** Closes the dialog the event happened in (Hủy, or a form as it is sent). */
const closeDialog = (event: SyntheticEvent<HTMLElement>) => event.currentTarget.closest("dialog")?.close();

type StoreTableFields = { id: string; name: string; area: string; sort_order: number; is_active: boolean };

/**
 * Dialogs of the table page: "Thêm bàn" and "Sửa" on each table. Both forms post to the same server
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
    <dialog ref={dialog} className="ui-dialog" aria-labelledby={titleId} onMouseDown={closeOnBackdrop}>
      <DialogHead id={titleId} title={title} note={note} onClose={close} />
      {children}
    </dialog>
  </>;
}

/** Fields of both forms; "Trạng thái" only on a table that exists. */
function TableFields({ table, sortOrder, submitLabel }: { table?: StoreTableFields; sortOrder: number; submitLabel: string }) {
  return <>
    <div className="ui-dialog-body tables-fields">
      <label className="ui-field tables-wide"><span className="ui-required">Tên bàn</span>
        <input className="ui-input" name="name" required maxLength={40} defaultValue={table?.name} placeholder="Ví dụ: Bàn 1, A3, Phòng VIP" autoFocus={!table} /></label>
      <label className="ui-field">Khu vực (không bắt buộc)
        <input className="ui-input" name="area" maxLength={40} defaultValue={table?.area} placeholder="Ví dụ: Tầng 1" /></label>
      <label className="ui-field">Thứ tự
        <input className="ui-input" name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={sortOrder} required /></label>
      {table && <label className="ui-field tables-wide">Trạng thái
        <select className="ui-select" name="is_active" defaultValue={table.is_active ? "true" : "false"}>
          <option value="true">Đang mở</option><option value="false">Tắt (không nhận gọi món)</option>
        </select></label>}
    </div>
    <div className="ui-dialog-actions">
      <button type="button" className="ui-btn" onClick={closeDialog}>Hủy</button>
      <button type="submit" className="ui-btn ui-btn-primary">{submitLabel}</button>
    </div>
  </>;
}

/** The form is keyed on the next sort order so it comes back empty, with the next number, after each table added. */
export default function AddTableDialog({ action, nextSortOrder }: { action: SaveAction; nextSortOrder: number }) {
  return <TableDialog trigger={<><SidebarIcon name="plus" />Thêm bàn</>} triggerClassName="ui-btn ui-btn-primary" title="Thêm bàn" note="Mỗi bàn có một mã QR riêng để khách quét và gọi món.">
    <form key={nextSortOrder} action={action} onSubmit={closeDialog}><TableFields sortOrder={nextSortOrder} submitLabel="Thêm bàn" /></form>
  </TableDialog>;
}

/**
 * "Sửa" on a table: its fields and status, then the disruptive actions (new QR code, delete), which
 * come from the page as server forms. The form is keyed on the saved values so a reopened dialog shows them.
 */
export function EditTableDialog({ action, table, dangerActions }: { action: SaveAction; table: StoreTableFields; dangerActions: ReactNode }) {
  const savedKey = [table.name, table.area, table.sort_order, table.is_active].join("|");
  return <TableDialog trigger="Sửa" triggerClassName="ui-btn ui-btn-sm" title={`Sửa ${table.name}`}>
    <form key={savedKey} action={action} onSubmit={closeDialog}>
      <input type="hidden" name="table_id" value={table.id} />
      <TableFields table={table} sortOrder={table.sort_order} submitLabel="Lưu" />
    </form>
    <div className="tables-danger" onSubmit={closeDialog}>{dangerActions}</div>
  </TableDialog>;
}
