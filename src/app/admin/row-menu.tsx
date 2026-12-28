"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { useMenuPlacement } from "@/components/ui/use-menu-placement";
import "./row-menu.css";

/**
 * Actions of one row behind a "more" button: links, buttons and small forms (row-menu.css styles them).
 * Following a link, pressing a plain button or sending a form closes it. A question asked from the menu
 * (ConfirmSubmit) keeps it: closing would remove the form that is being confirmed.
 */
export default function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useMenuPlacement(open, trigger, menu);

  useEffect(() => {
    if (!open) return;
    const asking = () => Boolean(document.querySelector("dialog[open]"));
    function dismiss(event: PointerEvent) {
      if (!asking() && !container.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !asking()) { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  return (
    <div className="row-menu" ref={container}>
      <button ref={trigger} className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}><SidebarIcon name="more" /></button>
      {/* Once a form was sent the list stays in the page, hidden: removing it would drop the running action. */}
      {(open || sent) && <div ref={menu} className="row-menu-list" hidden={!open}
        onClick={(event) => { if ((event.target as HTMLElement).closest('a, button[type="button"]')) setOpen(false); }}
        onSubmit={() => { setSent(true); setOpen(false); }}>{children}</div>}
    </div>
  );
}
