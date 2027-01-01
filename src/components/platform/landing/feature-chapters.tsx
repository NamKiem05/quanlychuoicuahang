"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PhoneSignals } from "./mock-screens";
import { useTurns } from "./use-turns";

export type Chapter = { id: string; title: string; text: string; note: string | null; screen: ReactNode };

/** The layers of metal between the glass and the back, from the back; the middle ones carry the keys. The laptop's base
 * is made of the same layers, lying down. */
const slabs = [-2.5, -1.5, -.5, .5, 1.5, 2.5];

/**
 * One laptop (on narrow pages a tablet) shows every feature. On computers it changes places with the words at each step:
 * right, left, right, left, always leaning towards them. All screens lie on the same spot and move together with the
 * body, so each keeps its state and can be used. Very narrow or low pages show every screen under its text.
 */
export default function FeatureChapters({ heading, chapters }: { heading: ReactNode; chapters: Chapter[] }) {
  const root = useRef<HTMLDivElement>(null);
  const { step, shown } = useTurns(root);
  // The title stands still until the first change of sides.
  const [moved, setMoved] = useState(false);
  if (step > 0 && !moved) setMoved(true);
  return <div className="ld-chapters" ref={root} data-step={step} data-moved={moved || undefined} data-side={step % 2 ? "left" : "right"} style={{ "--side": step % 2 ? -1 : 1 } as CSSProperties}>
    <div className="ld-turn-marks" aria-hidden="true">{chapters.map(({ id }) => <i key={id} />)}</div>
    <div className="ld-chapters-pin">
      {heading}
      <div className="ld-chapter-body" aria-hidden="true"><div className="ld-turner">{slabs.map((z) => <i key={z} data-keys={Math.abs(z) < 1 || undefined} style={{ "--z": z } as CSSProperties} />)}<b /><b /><b /><b />{slabs.map((z) => <span key={z} style={{ "--z": z } as CSSProperties} />)}</div></div>
      {chapters.map(({ id, title, text, note, screen }, index) => <article key={id}>
        <div className="ld-chapter-copy" data-at={index === step}>
          <h3>{title}</h3><p>{text}</p>{note && <p className="ld-plan-note">Có trong {note}</p>}
        </div>
        <div className="ld-chapter-screen" data-active={index === shown}><div className="ld-turner"><div className="ld-pad-status" aria-hidden="true"><b>11:46</b><PhoneSignals /><span><i /><i /><i /><em>growdesk.vn</em></span></div>{screen}</div></div>
      </article>)}
      <div className="ld-relay-steps" aria-hidden="true">{chapters.map(({ id }, index) => <i key={id} data-on={index <= step} />)}</div>
    </div>
  </div>;
}
