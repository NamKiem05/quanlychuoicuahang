"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { pageGuides } from "@/lib/page-guides";
import "./page-guide.css";

/**
 * "Hướng dẫn" next to the page heading of the stock and finance pages: a native <dialog> with what
 * the page is for, who can use it, the steps and what to keep in mind. Nothing renders without a guide.
 */
export default function PageGuideButton({ page }: { page: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const guide = pageGuides[page];
  if (!guide) return null;
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className="ui-btn ui-btn-ghost" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
      <SidebarIcon name="info" />Hướng dẫn
    </button>
    <dialog ref={dialog} className="ui-dialog guide-dialog" aria-labelledby={titleId} onMouseDown={closeOnBackdrop}>
      <DialogHead id={titleId} title={guide.title} onClose={close} />
      <div className="guide-body">
        <p>{guide.intro}</p>
        <p className="guide-who"><b>Ai dùng được:</b> {guide.who}</p>
        <section aria-labelledby={`${titleId}-steps`}>
          <h3 id={`${titleId}-steps`}>Cách dùng</h3>
          <ol className="guide-steps">
            {guide.steps.map((step) => <li key={step.title}><b>{step.title}</b><span>{step.text}</span></li>)}
          </ol>
        </section>
        {guide.notes.length > 0 && <section aria-labelledby={`${titleId}-notes`}>
          <h3 id={`${titleId}-notes`}>Lưu ý</h3>
          <ul className="guide-notes">{guide.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </section>}
      </div>
      <div className="guide-foot">
        {guide.related?.length ? <span>Xem thêm: {guide.related.map((link, index) =>
          <span key={link.href}>{index > 0 && " · "}<Link className="ui-link" href={link.href} onClick={close}>{link.label}</Link></span>)}</span> : null}
        <button type="button" className="ui-btn ui-btn-primary" onClick={close}>Đã hiểu</button>
      </div>
    </dialog>
  </>;
}
