"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";

/**
 * What a form inside the dialog reports once the server has saved it. A new record, or one saved with a
 * message (e.g. a draft that was confirmed), opens its page with that message; a plain edit stays put.
 */
export type StockSaved = { id: string; created: boolean; message?: string };

type DialogControls = { close: () => void; saved: (result: StockSaved) => void };
const DialogContext = createContext<DialogControls | null>(null);

/** The dialog a form sits in, or null when the form is shown on its own. */
export function useStockDialog() {
  return useContext(DialogContext);
}

/**
 * Add/edit dialog of the stock pages (native <dialog>, like the table page). The form stays open
 * with its error when the server refuses it. Once saved: a new record opens its detail page, an
 * edit closes the dialog on the refreshed page and says "Đã lưu.". Pages key an edit form on its saved
 * values, so it is mounted afresh once the refreshed values arrive (and no longer holds a picture it uploaded).
 */
export default function StockDialog({ trigger, triggerClassName = "fi-button", title, description, detailBase, openOnLoad = false, wide = false, children }: {
  trigger: ReactNode; triggerClassName?: string; title: string; description?: string;
  /** Room for a table of lines (receipts, issues). */
  wide?: boolean;
  /** Detail page of a new record: `${detailBase}/${id}`. */
  detailBase: string;
  /** Opened at once (a link from another page with ?add=1); closing it drops the parameter. */
  openOnLoad?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const [savedNotice, setSavedNotice] = useState(0);
  // Set while a new record opens its page, so closing the dialog does not also go back to the list.
  const leaving = useRef(false);

  // An edit saved but not yet shown: the action's answer arrives before React applies the refreshed
  // page that came with it. Closing only then keeps the dialog (and its "Đang lưu…") up until the page
  // and the re-keyed form show the saved values, so it cannot be reopened on the old ones.
  const savedEdit = useRef(false);
  // Set as that dialog closes, so its close event says "Đã lưu.".
  const announce = useRef(false);

  useEffect(() => { if (openOnLoad) dialog.current?.showModal(); }, [openOnLoad]);

  // Runs after each commit; the refreshed page re-renders this dialog with its new children.
  useEffect(() => {
    if (!savedEdit.current) return;
    savedEdit.current = false;
    announce.current = true;
    dialog.current?.close();
  });

  const controls: DialogControls = {
    close: () => dialog.current?.close(),
    saved: ({ id, created, message }) => {
      if (!created && !message) { savedEdit.current = true; return; }
      leaving.current = true;
      dialog.current?.close();
      router.push(`${detailBase}/${id}?message=${message ?? "created"}`);
    },
  };

  return <>
    <button type="button" className={triggerClassName} onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} className={`st-dialog${wide ? " is-wide" : ""}`} aria-labelledby={titleId} onClose={() => {
      if (announce.current) { announce.current = false; setSavedNotice((current) => current + 1); }
      if (openOnLoad && !leaving.current) router.replace(pathname);
    }}>
      <div className="st-dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <button type="button" className="st-dialog-close" aria-label="Đóng" onClick={controls.close}><SidebarIcon name="close" /></button>
      </div>
      <DialogContext.Provider value={controls}>
        {children}
      </DialogContext.Provider>
    </dialog>
    {savedNotice > 0 && <Toast key={savedNotice} message="Đã lưu." variant="success" />}
  </>;
}
