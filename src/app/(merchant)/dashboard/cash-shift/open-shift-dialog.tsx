"use client";

import { useEffect, useRef } from "react";
import OpenShiftForm from "./open-shift-form";
import { Icon } from "./icons";

/**
 * "Bắt đầu ca" button of the shift page header: opens a dialog with the opening cash (0 by default).
 * Opens by itself when the member arrives from an order board ("Mở ca ngay") or after a failed attempt.
 */
export default function OpenShiftDialog({ next, autoOpen }: { next?: string; autoOpen: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (autoOpen && !dialog.current?.open) dialog.current?.showModal();
  }, [autoOpen]);

  return <>
    <button type="button" className="cs-refresh cs-start" onClick={() => dialog.current?.showModal()}><Icon name="clock" /> Bắt đầu ca</button>
    <dialog ref={dialog} className="cs-dialog" aria-labelledby="cs-open-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <button type="button" className="cs-dialog-close" aria-label="Đóng" onClick={() => dialog.current?.close()}>×</button>
      <OpenShiftForm next={next} />
    </dialog>
  </>;
}
