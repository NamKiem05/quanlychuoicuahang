/**
 * Contact phone numbers (sign-up, account page, storefront checkout). One rule everywhere, matched by
 * public.normalize_contact_phone in the database (migration 202612100003):
 *   - Vietnamese mobile: 10 digits starting 03, 05, 07, 08 or 09; +84 / 84 forms become 0xxxxxxxxx;
 *   - foreign: "+", a country code other than 84, 8 to 15 digits in all (E.164).
 * Spaces, dots, dashes and brackets are ignored. Anything else (e.g. 23534533544353) is refused.
 * A well-formed number is not proof that it belongs to the person typing it (that needs an SMS code).
 * No imports, so the unit tests load this file directly.
 */

export const phoneFormatHint = "Nhập số di động Việt Nam gồm 10 số (ví dụ 0901234567), hoặc số nước ngoài bắt đầu bằng + và mã nước.";

/** The number in its stored form, or null when it is not a valid contact phone. */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const compact = input.trim().replace(/[\s().-]/g, "");
  const vietnam = /^(?:\+84|84)([35789]\d{8})$/.exec(compact);
  if (vietnam) return `0${vietnam[1]}`;
  if (/^0[35789]\d{8}$/.test(compact)) return compact;
  if (/^\+(?!84)[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

/**
 * For looking up existing orders (code + phone): the stored form when the number is valid, otherwise
 * what was typed, so orders saved before this rule (looser numbers) can still be found.
 */
export function lookupPhone(input: string) {
  return normalizePhone(input) ?? input.trim();
}
