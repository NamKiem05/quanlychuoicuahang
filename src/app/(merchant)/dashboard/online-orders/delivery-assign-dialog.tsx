"use client";

import AccountAvatar from "@/components/ui/account-avatar";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { reassignDelivery } from "../actions";
import { PendingSubmit } from "../table-orders/table-orders-live";

/** A member who delivers, with how many deliveries they hold now (waiting for them or on their way). */
export type DeliveryMember = { id: string; name: string; role: string; load: number; me: boolean; avatarUrl: string | null };

/**
 * "Chọn người giao" of a delivery waiting or on its way (owner or manager, migration 202612260003): a
 * dialog listing the members who deliver. The choice is sent to reassignDelivery; the database checks
 * the role, the order and the member again. The dialog closes once the board shows the new carrier.
 */
export default function DeliveryAssignDialog({ orderId, orderCode, assigneeId, members, triggerLabel, triggerClassName }: {
  orderId: string; orderCode: string; assigneeId: string | null; members: DeliveryMember[];
  triggerLabel: ReactNode; triggerClassName: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [choice, setChoice] = useState<string | null>(assigneeId);

  // The refreshed board brings the new carrier: the choice is saved, so the dialog closes.
  useEffect(() => {
    dialog.current?.close();
  }, [assigneeId]);

  function open() {
    setChoice(assigneeId);
    dialog.current?.showModal();
  }

  return <>
    <button type="button" className={triggerClassName} onClick={open}>{triggerLabel}</button>
    <dialog ref={dialog} className="oo-assign-dialog" aria-labelledby={titleId} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <form action={reassignDelivery}>
        <input type="hidden" name="order_id" value={orderId} />
        <header>
          <div>
            <h2 id={titleId}>Chọn người giao</h2>
            <p>Đơn {orderCode}. Người được chọn nhận thông báo và bấm “Bắt đầu giao” khi lấy món.</p>
          </div>
          <button type="button" className="oo-assign-close" onClick={() => dialog.current?.close()} aria-label="Đóng">×</button>
        </header>
        {members.length
          ? <fieldset className="oo-assign-list">
              <legend className="sr-only">Người giao hàng</legend>
              {members.map((member) => <label key={member.id} className="oo-assign-option" data-current={member.id === assigneeId || undefined}>
                <input type="radio" name="assignee_id" value={member.id} checked={choice === member.id} onChange={() => setChoice(member.id)} />
                <AccountAvatar className="oo-assign-avatar" initial={member.name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"} url={member.avatarUrl} />
                <span className="oo-assign-who">
                  <b>{member.name}{member.me && " (bạn)"}</b>
                  <small>{member.role} · {member.load ? `đang giữ ${member.load} đơn` : "chưa giữ đơn nào"}</small>
                </span>
                {member.id === assigneeId && <span className="oo-assign-tag">Đang được giao</span>}
              </label>)}
            </fieldset>
          : <p className="oo-assign-empty">Cửa hàng chưa có ai nhận giao hàng. Thêm nhân viên vai trò Giao hàng ở trang Nhân viên.</p>}
        <footer>
          <button type="button" className="to-button" onClick={() => dialog.current?.close()}>Hủy</button>
          <PendingSubmit className="to-button is-primary" pendingLabel="Đang lưu…" disabled={!choice || choice === assigneeId}>
            {assigneeId ? "Đổi người giao" : "Giao cho người này"}
          </PendingSubmit>
        </footer>
      </form>
    </dialog>
  </>;
}
