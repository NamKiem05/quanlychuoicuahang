/**
 * Emailed Supabase Auth codes (sign-up confirmation and password recovery).
 * These must match the Supabase Auth settings, or every code is rejected or the text is wrong.
 */

/** "Email OTP Length" in Supabase Auth. */
export const CODE_LENGTH = 8;
/** "Email OTP Expiration" in Supabase Auth (300 seconds). */
export const CODE_VALID_MINUTES = 5;

export function isEmailCode(value: unknown): value is string {
  return typeof value === "string" && value.length === CODE_LENGTH && /^\d+$/.test(value);
}
