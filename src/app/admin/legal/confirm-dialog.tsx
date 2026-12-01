"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Modal confirmation built on <dialog>: focus stays inside, Esc and the backdrop cancel (unless busy),
 * and the confirm button can be disabled while extra fields are invalid.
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
      className="la-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      onClick={(event) => { if (event.target === dialog.current && !busy) onCancel(); }}
    >
      <div className="la-dialog-body">
        <h2 id={titleId}>{title}</h2>
        {description && <div className="la-dialog-description">{description}</div>}
        {children}
        <div className="la-dialog-actions">
          <button type="button" className="la-button" onClick={onCancel} disabled={busy}>Hủy</button>
          <button type="button" className={`la-button ${tone === "danger" ? "is-danger" : "is-primary"}`} onClick={onConfirm} disabled={busy || confirmDisabled}>
            {busy ? "Đang xử lý…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
