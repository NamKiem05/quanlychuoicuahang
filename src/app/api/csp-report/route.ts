import { cspReportMaxBytes, parseCspReports } from "@/lib/csp-report";

/**
 * Receives Content-Security-Policy violation reports (lib/security-headers.ts) and writes a reduced
 * line per violation to the server log, to tune the policy before enforcing it. No database writes.
 */
export async function POST(request: Request) {
  const type = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!/^application\/(csp-report|reports\+json|json)/.test(type)) return new Response(null, { status: 415 });
  if (Number(request.headers.get("content-length") ?? 0) > cspReportMaxBytes) return new Response(null, { status: 413 });

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (raw.length > cspReportMaxBytes) return new Response(null, { status: 413 });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  for (const violation of parseCspReports(payload)) console.warn("[csp-violation]", JSON.stringify(violation));
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
