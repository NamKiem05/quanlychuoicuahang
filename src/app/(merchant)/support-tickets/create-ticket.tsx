"use client";

import { useActionState, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { createTicket } from "./actions";

type Props = { admin: boolean; stores: { id: string; name: string }[]; storeId?: string; categories: Record<string, string> };

/** "Tạo yêu cầu" with its form in a dialog; sending opens the new ticket. Shared by stores and platform admins. */
export default function CreateTicketButton(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  function show() {
    setOpen(true);
    // The form mounts with this render; the dialog opens once it is in the page.
    requestAnimationFrame(() => {
      dialog.current?.showModal();
      dialog.current?.querySelector<HTMLElement>("select, input:not([type=hidden])")?.focus();
    });
  }
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className="ui-btn ui-btn-primary" onClick={show}><SidebarIcon name="plus" />Tạo yêu cầu</button>
      {open && createPortal(
        <dialog ref={dialog} className="ui-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
          <DialogHead id={titleId} title="Tạo yêu cầu hỗ trợ" onClose={close}
            note={props.admin ? "Tạo thay cho một cửa hàng, ví dụ khi tiếp nhận qua điện thoại." : "Ghi rõ bạn đang làm gì thì gặp lỗi, kèm mã đơn nếu có."} />
          <CreateTicketForm {...props} onCancel={close} />
        </dialog>, document.body)}
    </>
  );
}

function CreateTicketForm({ admin, stores, storeId, categories, onCancel }: Props & { onCancel: () => void }) {
  const [state, action, pending] = useActionState(createTicket, {});
  return (
    <form onSubmit={submitKeepingValues(action)}>
      <div className="ui-dialog-body tk-create">
        {state.error && <p className="ui-alert ui-alert-danger" role="alert">{state.error}</p>}
        <input type="hidden" name="context" value={admin ? "admin" : "merchant"} />
        {admin
          ? <label className="ui-field">Cửa hàng<select className="ui-select" name="store_id" required defaultValue=""><option value="" disabled>Chọn cửa hàng</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          : <input type="hidden" name="store_id" value={storeId} />}
        <label className="ui-field">Phân loại<select className="ui-select" name="category" defaultValue="other">{Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ui-field">Tiêu đề<input className="ui-input" name="subject" required minLength={3} maxLength={160} placeholder="Ví dụ: Doanh thu hôm nay hiển thị sai" /></label>
        <label className="ui-field">Nội dung<textarea className="ui-textarea" name="body" required maxLength={4000} rows={6} placeholder="Vấn đề là gì, xảy ra lúc nào, bạn đã thử những gì" />
          <span className="ui-hint">Bạn có thể thêm ảnh chụp màn hình sau khi gửi.</span></label>
      </div>
      <div className="ui-dialog-actions">
        <button type="button" className="ui-btn" onClick={onCancel}>Hủy</button>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={pending} aria-busy={pending}>{pending ? "Đang gửi…" : "Gửi yêu cầu"}</button>
      </div>
    </form>
  );
}
