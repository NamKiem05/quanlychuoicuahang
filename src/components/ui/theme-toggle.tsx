"use client";

import { useSyncExternalStore } from "react";
import { themeStorageKey } from "@/lib/dashboard-theme";

/*
 * Light/dark switch for the admin and merchant dashboards. The theme is the data-theme attribute of
 * <html>, set before the first paint by the inline script of the root layout (app/layout.tsx) from
 * the value saved here; the dark styles are in app/dashboard-theme.css, scoped to the dashboards.
 */
type Theme = "light" | "dark";

function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  // Another tab changed the theme.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeStorageKey) return;
    document.documentElement.setAttribute("data-theme", event.newValue === "dark" ? "dark" : "light");
  };
  window.addEventListener("storage", onStorage);
  return () => { observer.disconnect(); window.removeEventListener("storage", onStorage); };
}

export default function ThemeToggle({ className }: { className?: string }) {
  // The server renders the light state; the real theme is read after hydration.
  const theme = useSyncExternalStore(subscribe, currentTheme, (): Theme => "light");
  const next: Theme = theme === "dark" ? "light" : "dark";

  function toggle() {
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem(themeStorageKey, next); } catch { /* Private mode: the choice lasts this page only. */ }
  }

  return <button type="button" className={`theme-toggle${className ? ` ${className}` : ""}`} onClick={toggle}
    aria-label={next === "dark" ? "Chuyển sang giao diện tối" : "Chuyển sang giao diện sáng"} title={next === "dark" ? "Giao diện tối" : "Giao diện sáng"}>
    {theme === "dark"
      ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5z" /></svg>}
  </button>;
}
