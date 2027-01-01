"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type Chapter = { id: string; title: string; text: string; note: string | null; screen: ReactNode };

/**
 * Text scrolls on the left while the screen beside it changes. The screens all sit in one sticky grid cell
 * (landing.css); this only marks which chapter is being read. Narrow pages show each screen under its text.
 */
export default function FeatureChapters({ chapters }: { chapters: Chapter[] }) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!root.current) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
    }, { rootMargin: "-50% 0px -50% 0px" });
    root.current.querySelectorAll("[data-index]").forEach((copy) => observer.observe(copy));
    return () => observer.disconnect();
  }, []);
  return <div className="ld-chapters" ref={root} data-chapter={active}>
    {chapters.map(({ id, title, text, note, screen }, index) => <article key={id} style={{ "--row": index + 1 } as React.CSSProperties}>
      <div className="ld-chapter-copy" data-index={index}>
        <h3>{title}</h3><p>{text}</p>{note && <p className="ld-plan-note">Có trong {note}</p>}
      </div>
      <div className="ld-chapter-screen" data-active={index === active}>{screen}</div>
    </article>)}
    <div className="ld-thread" aria-hidden="true"><i /><span /></div>
  </div>;
}
