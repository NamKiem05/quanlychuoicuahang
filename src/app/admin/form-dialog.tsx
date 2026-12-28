"use client";

import { useId, useRef, type ReactNode } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";

/**
 * A button that opens a form (rendered on the server, posting to a server action) in a dialog.
 * It closes as the form is sent; the page then reloads with the result message. The form stays in
 * the page while closed, so what was typed is still there after closing by mistake.
 */
export default function FormDialog({ trigger, triggerClassName, label, title, note, wide = false, children }: {
  trigger: ReactNode; triggerClassName: string; label?: string; title: string; note?: ReactNode; wide?: boolean; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className={triggerClassName} aria-label={label} onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} className={`ui-dialog${wide ? " al-dialog-wide" : ""}`} aria-labelledby={id} onMouseDown={closeOnBackdrop}
      onSubmit={(event) => { if (event.target instanceof HTMLFormElement && event.target.closest("dialog") === dialog.current) close(); }}>
      <DialogHead id={id} title={title} note={note} onClose={close} />
      {children}
    </dialog>
  </>;
}
