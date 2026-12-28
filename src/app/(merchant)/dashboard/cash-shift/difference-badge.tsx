import type { ReactNode } from "react";

const tones = { match: "success", over: "warning", short: "danger" } as const;

/** Counted against expected cash: "Khớp", "Thừa …", "Thiếu …" on its status colour. */
export default function DifferenceBadge({ kind, children }: { kind: keyof typeof tones; children: ReactNode }) {
  return <span className={`ui-badge ui-badge-${tones[kind]}`}>{children}</span>;
}
