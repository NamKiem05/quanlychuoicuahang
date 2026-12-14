/** Page that asks for the authenticator code after the password (two-step sign-in, 202612140004). */
export const twoFactorPagePath = "/login/xac-minh";

/** A same-site path to continue to after the code, or null for anything else (no open redirects). */
export function safeNextPath(value: string | null | undefined) {
  if (!value || value.length > 500 || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}

export function twoFactorPath(next?: string | null) {
  const safe = safeNextPath(next);
  return safe ? `${twoFactorPagePath}?next=${encodeURIComponent(safe)}` : twoFactorPagePath;
}
