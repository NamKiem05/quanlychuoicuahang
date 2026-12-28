import { legalVersionStateLabels } from "@/lib/legal/admin";
import type { LegalVersionState } from "@/lib/legal/documents";

const tones: Record<LegalVersionState, string> = { draft: " ui-badge-warning", scheduled: " ui-badge-info", current: " ui-badge-success", superseded: "" };

export default function VersionBadge({ state }: { state: LegalVersionState }) {
  return <span className={`ui-badge${tones[state]}`}>{legalVersionStateLabels[state]}</span>;
}
