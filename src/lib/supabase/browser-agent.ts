import { headers } from "next/headers";

/**
 * The visitor's own User-Agent, forwarded on server-side Supabase calls. Sign-ins finished on the
 * server (Google/Facebook code exchange, password-reset codes) would otherwise be stored by Supabase
 * Auth with the server's agent ("node"), so session lists could not name the visitor's device.
 */
export async function browserAgentHeaders(): Promise<Record<string, string>> {
  try {
    const agent = (await headers()).get("user-agent")?.trim();
    return agent ? { "User-Agent": agent.slice(0, 512) } : {};
  } catch {
    return {};
  }
}
