"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/** Tabs that link to sub-pages (.ui-tabs). Where they do not fit, the current one is scrolled into view. */
export default function TabsNav({ label, tabs, active }: { label: string; tabs: readonly { href: string; label: string }[]; active: string }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav.current || !current) return;
    // Only the strip moves, not the page.
    const strip = nav.current.getBoundingClientRect(), tab = current.getBoundingClientRect();
    nav.current.scrollLeft += tab.left + tab.width / 2 - (strip.left + strip.width / 2);
  }, [active]);
  return (
    <nav ref={nav} className="ui-tabs" aria-label={label}>
      {tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab.href === active ? "page" : undefined}>{tab.label}</Link>)}
    </nav>
  );
}
