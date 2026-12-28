import type { ReactNode } from "react";

export type StatTone = "neutral" | "positive" | "negative";

/** Change from the previous period, at the right of a stat's label. hint is read out and shown on hover. */
export function StatDelta({ tone, hint, children }: { tone: StatTone; hint: string; children: ReactNode }) {
  return <span className="ui-delta" data-tone={tone} title={hint}><span className="sr-only">{hint}. </span>{children}</span>;
}

/**
 * One figure: label, value, one line of context. Every stat of the dashboard uses this layout, so
 * rows line up. isKey marks the one figure of a row that answers the page's question.
 */
export default function StatCard({ label, value, note, delta, tone, isKey }: {
  label: string; value: ReactNode; note?: ReactNode; delta?: ReactNode; tone?: "warning" | "danger"; isKey?: boolean;
}) {
  return (
    <article className="ui-stat" data-key={isKey || undefined}>
      <div className="ui-stat-top"><span className="ui-stat-label">{label}</span>{delta}</div>
      <strong className="ui-stat-value" data-tone={tone}>{value}</strong>
      {note && <small className="ui-stat-note">{note}</small>}
    </article>
  );
}
