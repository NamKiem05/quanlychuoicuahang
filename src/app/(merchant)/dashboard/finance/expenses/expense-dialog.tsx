"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Toast from "@/components/ui/toast";
import ExpenseForm, { type ExpenseInitial } from "./expense-form";

const addTriggerId = "fi-add-expense";

/**
 * An expense form in a dialog, on the expense list. Saving keeps the owner on the list (the action
 * refreshes it) and shows a toast. The dialog exists only while open, so twenty rows do not hold twenty
 * forms and each opening starts from the row's current values. It is placed on the page itself (not in
 * the table cell of its "Sửa" button), so the table's cell styles do not reach the form.
 */
function ExpenseDialog({ triggerId, trigger, triggerClassName, title, description, done, storeId, initial, openAtStart = false }: {
  triggerId?: string; trigger: string; triggerClassName: string; title: string; description: string; done: string;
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
    requestAnimationFrame(() => dialog.current?.showModal());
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
      {open && createPortal(<dialog ref={dialog} className="fi-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <header>
          <div>
            <h2 id={titleId}>{title}</h2>
            <p>{description}</p>
          </div>
          <button type="button" className="fi-dialog-close" onClick={close} aria-label="Đóng">×</button>
        </header>
        <ExpenseForm storeId={storeId} initial={initial} onCancel={close}
          onDone={() => { close(); setSaved((value) => value + 1); }} />
      </dialog>, document.querySelector("main.fi-page") ?? document.body)}
      {saved > 0 && <Toast key={saved} message={done} variant="success" />}
    </>
  );
}

/** "+ Thêm khoản chi". `openAtStart` opens it when the page is reached with ?add=1 (Tổng quan, the old /expenses/new). */
export default function AddExpenseButton({ storeId, today, openAtStart }: { storeId: string; today: string; openAtStart?: boolean }) {
  return <ExpenseDialog triggerId={addTriggerId} trigger="+ Thêm khoản chi" triggerClassName="fi-button" title="Thêm khoản chi"
    description="Khoản chi được trừ vào lợi nhuận ròng của ngày phát sinh." done="Đã thêm khoản chi." storeId={storeId} openAtStart={openAtStart}
    initial={{ id: null, title: "", amount: null, category: "ingredients", spentOn: today, note: "", receiptPath: null, receiptUrl: null }} />;
}

/** "Sửa" on a row of the list. */
export function EditExpenseButton({ storeId, initial }: { storeId: string; initial: ExpenseInitial }) {
  return <ExpenseDialog trigger="Sửa" triggerClassName="fi-text-button" title="Sửa khoản chi"
    description="Mọi thay đổi được ghi vào Lịch sử thay đổi của quán." done="Đã lưu thay đổi." storeId={storeId} initial={initial} />;
}

/** A second way into the add dialog (the empty list). */
export function OpenExpenseDialog() {
  return (
    <button type="button" className="fi-button"
      onClick={() => document.getElementById(addTriggerId)?.click()}>+ Thêm khoản chi</button>
  );
}
