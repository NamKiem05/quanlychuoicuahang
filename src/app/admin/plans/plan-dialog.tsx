"use client";

import { useId, useRef, type ReactNode } from "react";

/**
 * "+ Tạo gói" and "Chỉnh sửa" on the plans page: the plan form (rendered on the server, posting to the
 * same server action) inside a modal. The dialog closes as the form is sent; the page then reloads
 * with the result notice.
 */
export default function PlanDialog({ trigger, triggerClassName, title, note, children }: {
  trigger: ReactNode; triggerClassName: string; title: string; note?: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className={triggerClassName} onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} className="plan-dialog" aria-labelledby={titleId}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      onSubmit={(event) => { if (event.target instanceof HTMLFormElement && event.target.closest("dialog") === dialog.current) close(); }}>
      <button type="button" className="plan-dialog-close" aria-label="Đóng" onClick={close}>×</button>
      <h2 id={titleId}>{title}</h2>
      {note && <p className="plan-dialog-note">{note}</p>}
      {children}
    </dialog>
  </>;
}
