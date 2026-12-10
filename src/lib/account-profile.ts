import { normalizePhone, phoneFormatHint } from "./phone.ts";
/**
 * Name and phone a member edits on their account page (dashboard/account). The phone follows the shared
 * contact rule (src/lib/phone.ts), the same as sign-up and the profile trigger (migration 202612100003).
 */
export const maxDisplayNameLength = 80;

export type AccountProfileInput =
  | { ok: true; displayName: string; phone: string | null }
  | { ok: false; error: string };

export function parseAccountProfile(name: unknown, phone: unknown): AccountProfileInput {
  const displayName = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (!displayName) return { ok: false, error: "Nhập họ và tên." };
  if (displayName.length > maxDisplayNameLength) return { ok: false, error: `Họ và tên tối đa ${maxDisplayNameLength} ký tự.` };
  if (typeof phone !== "string" || !phone.trim()) return { ok: true, displayName, phone: null };
  const normalized = normalizePhone(phone);
  if (!normalized) return { ok: false, error: phoneFormatHint };
  return { ok: true, displayName, phone: normalized };
}
