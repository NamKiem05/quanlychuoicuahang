// Sức khỏe cửa hàng (/admin/store-health): names of the signals and outcomes, and checks of a care note.
// The rules of the signals live in the database (platform_store_health, migration 202701010007).

export const careSignals = {
  plan: "Gói sắp hết",
  no_orders: "Ngừng có đơn",
  dropping: "Đơn giảm mạnh",
  setup: "Chưa xong thực đơn",
  never_ordered: "Chưa có đơn đầu tiên",
} as const;
export type CareSignal = keyof typeof careSignals;

export const careOutcomes = {
  reached: "Đã liên hệ được",
  no_answer: "Không nghe máy",
  helping: "Đang hỗ trợ",
  leaving: "Quán muốn ngừng dùng",
  other: "Khác",
} as const;
export type CareOutcome = keyof typeof careOutcomes;

export type CareStore = {
  id: string; name: string; slug: string; phone: string | null; logo_url: string | null; created_at: string;
  last_order_at: string | null; recent: number; before: number; plan_until: string | null;
  signals: CareSignal[]; due: boolean; returns_on: string | null;
  note: { outcome: CareOutcome; note: string; next_contact_on: string | null; created_at: string; author: string | null } | null;
};

const dayMs = 86_400_000;
/** Longest wait for an appointment; the same limit as platform_store_add_care_note. */
export const maxCareDays = 180;
const vietnamDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
export const vietnamToday = (now: Date) => vietnamDay.format(now);
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
/** "2027-01-09" or a timestamp, as 09/01/2027 in Vietnam. */
export function dayLabel(value: string) {
  const [year, month, day] = (value.length === 10 ? value : vietnamToday(new Date(value))).split("-");
  return `${day}/${month}/${year}`;
}
const daysSince = (value: string, now: Date) => Math.max(0, Math.floor((now.getTime() - Date.parse(value)) / dayMs));

/** What the signal means for this store, in one short sentence. */
export function signalDetail(signal: CareSignal, store: Pick<CareStore, "plan_until" | "last_order_at" | "before" | "recent" | "created_at">, now: Date) {
  switch (signal) {
    case "plan": return store.plan_until ? `${Date.parse(store.plan_until) > now.getTime() ? "Hết hạn" : "Đã hết hạn"} ngày ${dayLabel(store.plan_until)}` : "";
    case "no_orders": return store.last_order_at ? `${daysSince(store.last_order_at, now)} ngày không có đơn` : "";
    case "dropping": return `7 ngày qua ${store.recent} đơn, 7 ngày trước đó ${store.before} đơn`;
    case "setup": return `Mở quán ${daysSince(store.created_at, now)} ngày, chưa có món đang bán`;
    case "never_ordered": return `Đã có thực đơn, mở quán ${daysSince(store.created_at, now)} ngày`;
  }
}

export const isCareSignal = (value: unknown): value is CareSignal => typeof value === "string" && Object.hasOwn(careSignals, value);
export const isCareOutcome = (value: unknown): value is CareOutcome => typeof value === "string" && Object.hasOwn(careOutcomes, value);

/** The note as the database accepts it, or null. */
export function readCareNote(input: { outcome: unknown; note: unknown; next: unknown }, now: Date) {
  const note = String(input.note ?? "").trim(), next = String(input.next ?? "").trim();
  if (!isCareOutcome(input.outcome) || note.length < 3 || note.length > 1000) return null;
  if (next) {
    const today = vietnamToday(now);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || Number.isNaN(Date.parse(`${next}T00:00:00Z`)) || addDays(next, 0) !== next || next <= today || next > addDays(today, maxCareDays)) return null;
  }
  return { outcome: input.outcome, note, next: next || null };
}
