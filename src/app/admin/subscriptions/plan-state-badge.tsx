export type PlanState = "failed" | "unlinked" | "none" | "active" | "expired";

const states: Record<PlanState, { label: string; tone: string }> = {
  failed: { label: "Không tải được", tone: " ui-badge-warning" },
  unlinked: { label: "Chưa liên kết", tone: "" },
  none: { label: "Chưa có gói", tone: "" },
  active: { label: "Còn hiệu lực", tone: " ui-badge-success" },
  expired: { label: "Hết hạn", tone: " ui-badge-danger" },
};

/** linked: the store has a billing owner; plan: that owner's latest approved plan. */
export function planState({ failed, linked, plan }: { failed: boolean; linked: boolean; plan: { valid_until: string | null } | null | undefined }): PlanState {
  if (failed) return "failed";
  if (!linked) return "unlinked";
  if (!plan) return "none";
  return plan.valid_until && Date.parse(plan.valid_until) > Date.now() ? "active" : "expired";
}

export default function PlanStateBadge({ state }: { state: PlanState }) {
  return <span className={`ui-badge${states[state].tone}`}>{states[state].label}</span>;
}
