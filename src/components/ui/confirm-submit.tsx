"use client";

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFormStatus } from "react-dom";

/**
 * Submit button that asks first, in the dashboard's own dialog instead of the browser's.
 * message: "Xóa khoản chi này? Số liệu sẽ tính lại." The question becomes the title, the rest the body.
 * The form is submitted with this button as the submitter, so its name/value (the intent) and the
 * form's own submit listeners work as with a plain button.
 */
export default function ConfirmSubmit({ message, name, value, className, confirmLabel, danger = false, disabled = false, label, pendingLabel = "Đang xử lý…", children }: {
  message: string; name?: string; value?: string; className?: string; confirmLabel?: string; danger?: boolean; disabled?: boolean;
  /** Accessible name when the button holds more than its words (a dish card). */
  label?: string; pendingLabel?: ReactNode; children: ReactNode;
}) {
  const { pending } = useFormStatus();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const split = message.indexOf("?") + 1;
  const title = split ? message.slice(0, split) : message;
  const body = split ? message.slice(split).trim() : "";

  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  function ask(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    // Missing fields are reported before the question, not after it.
    if (event.currentTarget.form?.reportValidity()) setOpen(true);
  }

  function confirm() {
    dialog.current?.close();
    trigger.current?.form?.requestSubmit(trigger.current);
  }

  return (
    <>
      <button ref={trigger} type="submit" name={name} value={value} className={className} disabled={disabled || pending} aria-busy={pending} aria-label={label} onClick={ask}>
        {pending ? pendingLabel : children}
      </button>
      {/* In <body>, so the styles and click handlers around the button do not reach the dialog. React
          passes its events on to the components around the button, so close and click stop here. */}
      {open && createPortal(
        <dialog ref={dialog} className="ui-dialog is-confirm" role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={body ? `${id}-body` : undefined}
          onClose={(event) => { event.stopPropagation(); setOpen(false); }}
          onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) dialog.current?.close(); }}>
          <div className="ui-dialog-body">
            <h2 id={`${id}-title`}>{title}</h2>
            {body && <p id={`${id}-body`}>{body}</p>}
          </div>
          <div className="ui-dialog-actions">
            <button type="button" className="ui-btn" autoFocus onClick={() => dialog.current?.close()}>Quay lại</button>
            <button type="button" className={`ui-btn ${danger ? "ui-btn-danger" : "ui-btn-primary"}`} onClick={confirm}>
              {confirmLabel ?? (typeof children === "string" ? children : "Đồng ý")}
            </button>
          </div>
        </dialog>, document.body)}
    </>
  );
}
