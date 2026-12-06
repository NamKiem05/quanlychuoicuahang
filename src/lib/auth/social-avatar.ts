export function socialAvatarUrl(metadata: { picture?: unknown; avatar_url?: unknown } | null | undefined) {
  for (const value of [metadata?.picture, metadata?.avatar_url]) {
    if (typeof value !== "string") continue;
    const url = URL.canParse(value) ? new URL(value) : null;
    if (!url || url.protocol !== "https:" || url.port || url.username || url.password) continue;

    const host = url.hostname;
    if (host.endsWith(".googleusercontent.com") || host.endsWith(".fbcdn.net") || host.endsWith(".fbsbx.com")) {
      return url.href;
    }
  }
  return null;
}
