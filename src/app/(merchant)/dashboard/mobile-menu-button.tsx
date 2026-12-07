"use client";

import { useEffect, useRef, useState } from "react";
import { dashboardMenuOpenEvent, dashboardMenuStateEvent } from "./dashboard-menu-events";

/**
 * Phone header: opens the dashboard's vertical menu, which lives in DashboardSidebar (a sibling in
 * the layout), through a window event. The sidebar answers with its open state for aria-expanded
 * and so focus can come back here when the menu closes.
 */
export default function MobileMenuButton() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const onState = (event: Event) => {
      const next = (event as CustomEvent<boolean>).detail === true;
      if (wasOpen.current && !next) button.current?.focus();
      wasOpen.current = next;
      setOpen(next);
    };
    window.addEventListener(dashboardMenuStateEvent, onState);
    return () => window.removeEventListener(dashboardMenuStateEvent, onState);
  }, []);

  return (
    <button ref={button} className="merchant-topbar-menu" type="button" aria-label="Mở menu" aria-expanded={open} aria-controls="dashboard-mobile-menu"
      onClick={() => window.dispatchEvent(new Event(dashboardMenuOpenEvent))}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
  );
}
