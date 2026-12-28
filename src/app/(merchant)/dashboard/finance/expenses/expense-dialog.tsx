"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import ExpenseForm, { type ExpenseInitial } from "./expense-form";

const addTriggerId = "fi-add-expense";

/**
 * An expense form in a dialog, on the expense list. Saving keeps the owner on the list (the action
 * refreshes it) and shows a toast. The dialog exists only while open, so twenty rows do not hold twenty
 * forms and each opening starts from the row's current values. It is placed in <body> (not in
 * the table cell of its "Sửa" button), so the table's cell styles do not reach the form.
 */
function ExpenseDialog({ triggerId, trigger, triggerClassName, title, description, done, storeId, initial, openAtStart = false }: {
  triggerId?: string; trigger: ReactNode; triggerClassName: string; title: string; description: string; done: string;
  storeId: string; initial: ExpenseInitial; openAtStart?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(0);

  function show() {
    setOpen(true);
    // The form mounts with this render; the dialog opens once it is in the page.
    requestAnimationFrame(() => {
      dialog.current?.showModal();
      dialog.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus();
    });
  }

  // Reached with ?add=1 (an old address, the sidebar, another page): open, then drop the parameter
  // through the router, so a later link with it opens the dialog again.
  useEffect(() => {
    if (!openAtStart) return;
    const frame = requestAnimationFrame(() => {
      show();
      const url = new URL(window.location.href);
      url.searchParams.delete("add");
      router.replace(url.pathname + url.search, { scroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [openAtStart, router]);

  const close = () => dialog.current?.close();
  return (
    <>
      <button type="button" id={triggerId} className={triggerClassName} onClick={show}>{trigger}</button>
      {open && createPortal(<dialog ref={dialog} className="ui-dialog fi-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
        <DialogHead id={titleId} title={title} note={description} onClose={close} />
        <ExpenseForm storeId={storeId} initial={initial} onCancel={close}
          onDone={() => { close(); setSaved((value) => value + 1); }} />
      </dialog>, document.body)}
      {saved > 0 && <Toast key={saved} message={done} variant="success" />}
    </>
  );
}

const addLabel = <><SidebarIcon name="plus" />Thêm khoản chi</>;

/** "Thêm khoản chi". `openAtStart` opens it when the page is reached with ?add=1 (Tổng quan, the old /expenses/new). */
export default function AddExpenseButton({ storeId, today, openAtStart }: { storeId: string; today: string; openAtStart?: boolean }) {
  return <ExpenseDialog triggerId={addTriggerId} trigger={addLabel} triggerClassName="ui-btn ui-btn-primary" title="Thêm khoản chi"
    description="Khoản chi được trừ vào lợi nhuận ròng của ngày phát sinh." done="Đã thêm khoản chi." storeId={storeId} openAtStart={openAtStart}
    initial={{ id: null, title: "", amount: null, category: "", spentOn: today, note: "", receiptPath: null, receiptUrl: null }} />;
}

/** "Sửa" on a row of the list. */
export function EditExpenseButton({ storeId, initial }: { storeId: string; initial: ExpenseInitial }) {
  return <ExpenseDialog trigger="Sửa" triggerClassName="ui-btn ui-btn-sm" title="Sửa khoản chi"
    description="Mọi thay đổi được ghi vào Lịch sử thay đổi của quán." done="Đã lưu thay đổi." storeId={storeId} initial={initial} />;
}

/** A second way into the add dialog (the empty list). */
export function OpenExpenseDialog() {
  return (
    <button type="button" className="ui-btn ui-btn-primary"
      onClick={() => document.getElementById(addTriggerId)?.click()}>{addLabel}</button>
  );
}
