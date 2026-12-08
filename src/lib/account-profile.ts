/**
 * Name and phone a member edits on their account page (dashboard/account). Same phone rule as sign-up
 * (login-form.tsx) and the profile trigger of migration 202611160006: 8 to 15 digits, optional +.
 */
export const maxDisplayNameLength = 80;

export type AccountProfileInput =
  | { ok: true; displayName: string; phone: string | null }
  | { ok: false; error: string };

export function parseAccountProfile(name: unknown, phone: unknown): AccountProfileInput {
  const displayName = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (!displayName) return { ok: false, error: "Nhập họ và tên." };
  if (displayName.length > maxDisplayNameLength) return { ok: false, error: `Họ và tên tối đa ${maxDisplayNameLength} ký tự.` };
  const digits = typeof phone === "string" ? phone.trim().replace(/[\s().-]/g, "") : "";
  if (!digits) return { ok: true, displayName, phone: null };
  if (!/^\+?\d{8,15}$/.test(digits)) return { ok: false, error: "Số điện thoại gồm 8 đến 15 chữ số, ví dụ 090 123 4567." };
  return { ok: true, displayName, phone: digits };
}
