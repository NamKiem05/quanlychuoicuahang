"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import { Icon } from "../landing-icons";
import { useTurns } from "./use-turns";

export type Chapter = { id: string; title: string; text: string; note: string | null; screen: ReactNode };

/**
 * On computers one tablet stands to the right of the words and turns once around to the screen of the next feature, like the
 * phone in solution.tsx. All screens lie on the same spot and turn together with the body of the tablet, so each keeps
 * its state and can be used. Narrow or low pages show every screen under its text.
 */
export default function FeatureChapters({ heading, chapters }: { heading: ReactNode; chapters: Chapter[] }) {
  const root = useRef<HTMLDivElement>(null);
  const { step, shown } = useTurns(root);
  return <div className="ld-chapters" ref={root} data-step={step} style={{ "--turn": step } as CSSProperties}>
    <div className="ld-turn-marks" aria-hidden="true">{chapters.map(({ id }) => <i key={id} />)}</div>
    <div className="ld-chapters-pin">
      {heading}
      <div className="ld-chapter-body" aria-hidden="true"><div className="ld-turner"><i /><i /><i /><i /><div><Icon name="grow" /></div></div></div>
      {chapters.map(({ id, title, text, note, screen }, index) => <article key={id}>
        <div className="ld-chapter-copy" data-at={index === step}>
          <h3>{title}</h3><p>{text}</p>{note && <p className="ld-plan-note">Có trong {note}</p>}
        </div>
        <div className="ld-chapter-screen" data-active={index === shown}><div className="ld-turner">{screen}</div></div>
      </article>)}
      <div className="ld-relay-steps" aria-hidden="true">{chapters.map(({ id }, index) => <i key={id} data-on={index <= step} />)}</div>
    </div>
  </div>;
}
