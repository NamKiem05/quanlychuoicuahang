"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import DialogHead from "@/components/ui/dialog-head";

/**
 * Modal confirmation built on <dialog>: focus stays inside, Esc and the backdrop cancel (unless busy),
 * and the confirm button can be disabled while extra fields are invalid. With children it is a form
 * dialog (title bar, fields, buttons in view); without, a short question.
 */
export default function ConfirmDialog({ open, title, description, confirmLabel, tone = "primary", busy = false, confirmDisabled = false, onConfirm, onCancel, children }: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={`ui-dialog ${children ? "la-form-dialog" : "is-confirm"}`}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      // Selecting text in a field and letting go outside the box does not close it.
      onMouseDown={(event) => { pressedOutside.current = event.target === dialog.current; }}
      onClick={(event) => { if (event.target === dialog.current && pressedOutside.current && !busy) onCancel(); }}
    >
      {children && <DialogHead id={titleId} title={title} note={description} onClose={busy ? undefined : onCancel} />}
      <div className="ui-dialog-body">
        {children ?? <><h2 id={titleId}>{title}</h2>{description && <p>{description}</p>}</>}
      </div>
      <div className="ui-dialog-actions">
        <button type="button" className="ui-btn" onClick={onCancel} disabled={busy}>Quay lại</button>
        <button type="button" className={`ui-btn ${tone === "danger" ? "ui-btn-danger" : "ui-btn-primary"}`} onClick={onConfirm} disabled={busy || confirmDisabled} aria-busy={busy}>
          {busy ? "Đang xử lý…" : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
