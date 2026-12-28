import type { sectionState } from "@/lib/mobile-home";

const tones: Record<ReturnType<typeof sectionState>["state"], string> = { on: " ui-badge-success", wait: " ui-badge-info", draft: " ui-badge-warning", off: "" };

/** State of a homepage section (sectionState), the same colours on the list and the edit page. */
export default function StateBadge({ state, text }: ReturnType<typeof sectionState>) {
  return <span className={`ui-badge${tones[state]}`}>{text}</span>;
}
