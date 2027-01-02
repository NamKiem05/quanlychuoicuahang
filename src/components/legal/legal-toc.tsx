"use client";

import { useEffect, useState, type MouseEvent } from "react";

type TocItem = { id: string; title: string };

/**
 * Table of contents. Desktop: a sticky list that highlights the section being read. Mobile: a
 * collapsed "Mục lục" block that closes again after a section is chosen.
 */
export default function LegalToc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState(items[0]?.id);

  useEffect(() => {
    const sections = items
      .map((item) => document.getElementById(item.id))
      .filter((section): section is HTMLElement => section !== null);
    // A section counts as "being read" while its top sits in the upper part of the screen.
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActive(visible[0].target.id);
    }, { rootMargin: "-96px 0px -60% 0px" });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [items]);

  const list = (closeOnPick = false) => (
    <ol>
      {items.map((item) => (
        <li key={item.id}>
          <a href={`#${item.id}`} aria-current={active === item.id ? "location" : undefined} onClick={(event: MouseEvent<HTMLAnchorElement>) => {
            setActive(item.id);
            if (closeOnPick) event.currentTarget.closest("details")?.removeAttribute("open");
          }}>
            {item.title}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <details className="legal-toc-mobile">
        <summary>Mục lục <small>{items.length} mục</small><svg className="legal-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
        {list(true)}
      </details>
      <nav className="legal-toc" aria-label="Mục lục">
        <b>Mục lục</b>
        {list()}
      </nav>
    </>
  );
}
