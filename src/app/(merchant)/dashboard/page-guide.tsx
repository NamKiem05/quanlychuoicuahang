"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { pageGuides } from "@/lib/page-guides";

/**
 * "Xem hướng dẫn" next to the page heading of the stock and finance pages: a native <dialog> with what
 * the page is for, who can use it, the steps and what to keep in mind. Nothing renders without a guide.
 */
export default function PageGuideButton({ page }: { page: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const guide = pageGuides[page];
  if (!guide) return null;
  const close = () => dialog.current?.close();

  return <>
    <button type="button" className="fi-guide-button" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
      <span className="fi-guide-mark" aria-hidden="true">?</span>Xem hướng dẫn
    </button>
    <dialog ref={dialog} className="fi-guide" aria-labelledby={titleId}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="fi-guide-head">
        <div>
          <span className="fi-kicker">Hướng dẫn</span>
          <h2 id={titleId}>{guide.title}</h2>
        </div>
        <button type="button" className="fi-guide-close" aria-label="Đóng" onClick={close}><SidebarIcon name="close" /></button>
      </div>
      <div className="fi-guide-body">
        <p className="fi-guide-intro">{guide.intro}</p>
        <p className="fi-guide-who"><b>Ai dùng được:</b> {guide.who}</p>
        <section aria-labelledby={`${titleId}-steps`}>
          <h3 id={`${titleId}-steps`}>Cách dùng</h3>
          <ol className="fi-guide-steps">
            {guide.steps.map((step) => <li key={step.title}><b>{step.title}</b><span>{step.text}</span></li>)}
          </ol>
        </section>
        {guide.notes.length > 0 && <section className="fi-guide-notes" aria-labelledby={`${titleId}-notes`}>
          <h3 id={`${titleId}-notes`}>Lưu ý</h3>
          <ul>{guide.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </section>}
      </div>
      <div className="fi-guide-foot">
        {guide.related?.length ? <span className="fi-guide-related">Xem thêm: {guide.related.map((link, index) =>
          <span key={link.href}>{index > 0 && " · "}<Link className="fi-link" href={link.href} onClick={close}>{link.label}</Link></span>)}</span> : <span />}
        <button type="button" className="fi-button" onClick={close}>Đã hiểu</button>
      </div>
    </dialog>
  </>;
}
