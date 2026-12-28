"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { sidebarCollapsedValue, sidebarStorageKey } from "@/lib/dashboard-sidebar-state";
import { dashboardMenuOpenEvent, dashboardMenuStateEvent } from "./dashboard-menu-events";

/*
 * Header menu button.
 * - Computers: hides or shows the sidebar. The state is <html data-sidebar="collapsed">, saved in
 *   localStorage and applied before the first paint by the root layout's inline script
 *   (lib/dashboard-sidebar-state.ts), so a hidden sidebar does not flash open on load.
 * - Phones (the sidebar is a bottom dock there): opens the vertical menu, which lives in
 *   DashboardSidebar (a sibling in the layout), through a window event. The sidebar answers with its
 *   open state for aria-expanded and so focus can come back here when the menu closes.
 */
const phoneQuery = "(max-width: 760px)";

function sidebarCollapsed() {
  return document.documentElement.getAttribute("data-sidebar") === sidebarCollapsedValue;
}
function subscribeLayout(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sidebar"] });
  const phone = window.matchMedia(phoneQuery);
  phone.addEventListener("change", onChange);
  return () => { observer.disconnect(); phone.removeEventListener("change", onChange); };
}
const isPhone = () => window.matchMedia(phoneQuery).matches;

export default function MenuToggleButton() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Server render: a computer with the sidebar shown; the real values are read after hydration.
  const collapsed = useSyncExternalStore(subscribeLayout, sidebarCollapsed, () => false);
  const phone = useSyncExternalStore(subscribeLayout, isPhone, () => false);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const onState = (event: Event) => {
      const next = (event as CustomEvent<boolean>).detail === true;
      if (wasOpen.current && !next) button.current?.focus();
      wasOpen.current = next;
      setDrawerOpen(next);
    };
    window.addEventListener(dashboardMenuStateEvent, onState);
    return () => window.removeEventListener(dashboardMenuStateEvent, onState);
  }, []);

  function toggle() {
    if (isPhone()) {
      window.dispatchEvent(new Event(dashboardMenuOpenEvent));
      return;
    }
    const root = document.documentElement;
    const next = !sidebarCollapsed();
    if (next) root.setAttribute("data-sidebar", sidebarCollapsedValue);
    else root.removeAttribute("data-sidebar");
    try {
      if (next) localStorage.setItem(sidebarStorageKey, sidebarCollapsedValue);
      else localStorage.removeItem(sidebarStorageKey);
    } catch { /* Private mode: the choice lasts this page only. */ }
  }

  const label = phone ? "Mở menu" : collapsed ? "Hiện menu" : "Ẩn menu";
  return (
    <button ref={button} className="merchant-topbar-menu" type="button" aria-label={label} title={label}
      aria-expanded={phone ? drawerOpen : !collapsed} aria-controls={phone ? "dashboard-mobile-menu" : "dashboard-sidebar"}
      onClick={toggle}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
  );
}
