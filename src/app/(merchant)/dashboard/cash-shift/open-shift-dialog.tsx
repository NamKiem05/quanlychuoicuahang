"use client";

import { useEffect, useRef } from "react";
import OpenShiftForm from "./open-shift-form";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";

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
    <button type="button" className="ui-btn ui-btn-primary" onClick={() => dialog.current?.showModal()}><SidebarIcon name="clock" /> Bắt đầu ca</button>
    <dialog ref={dialog} className="ui-dialog cs-dialog" aria-labelledby="cs-open-title" onMouseDown={closeOnBackdrop}>
      <DialogHead id="cs-open-title" title="Bắt đầu ca" note="Tiền bạn thu từ lúc này được tính vào ca của bạn." onClose={() => dialog.current?.close()} />
      <OpenShiftForm next={next} />
    </dialog>
  </>;
}
