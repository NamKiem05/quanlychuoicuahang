/** Whether customers find a store in the app's lists, and who decided it (migration 202612290002). */
export const appVisibilities = ["shown", "owner", "admin", "inactive"] as const;
export type AppVisibility = (typeof appVisibilities)[number];

export const appVisibilityLabels: Record<AppVisibility, string> = {
  shown: "Đang hiện",
  owner: "Chủ quán tắt",
  admin: "GrowDesk ẩn",
  inactive: "Không hiện",
};

/** A block by GrowDesk comes first: it stays in force whatever the store's status or the owner's choice. */
export function appVisibility({ status, showInApp, blocked }: { status: string; showInApp: boolean; blocked: boolean }): AppVisibility {
  if (blocked) return "admin";
  if (status !== "active") return "inactive";
  return showInApp ? "shown" : "owner";
}

export const appHideReasonLength = { min: 5, max: 300 } as const;

/** The reason shown to the owner, or null when it is too short or too long. */
export function cleanAppHideReason(value: unknown) {
  const reason = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return reason.length >= appHideReasonLength.min && reason.length <= appHideReasonLength.max ? reason : null;
}
