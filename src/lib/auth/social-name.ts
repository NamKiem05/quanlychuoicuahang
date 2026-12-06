export function socialProfileName(
  metadata: { full_name?: unknown; name?: unknown } | null | undefined,
  providers: unknown,
) {
  if (!Array.isArray(providers) || !providers.some((provider) => provider === "google" || provider === "facebook")) {
    return null;
  }
  for (const value of [metadata?.full_name, metadata?.name]) {
    if (typeof value !== "string") continue;
    const name = value.trim();
    if (name && name.length <= 120) return name;
  }
  return null;
}

export function accountDisplayName(
  savedName: string | null | undefined,
  email: string | null | undefined,
  socialName: string | null,
) {
  const name = savedName?.trim();
  // Auth user creation uses the email prefix as the default profile name.
  if (socialName && (!name || name === email?.split("@", 1)[0])) return socialName;
  return name || null;
}
