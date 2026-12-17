/**
 * Reduces browser CSP violation reports to what is needed to tune the policy, without personal data:
 * the directive, the blocked source's origin (or keyword such as "inline"), and the page path. Query
 * strings and fragments are dropped because they may hold tokens, emails or order codes.
 */

export const cspReportMaxBytes = 16_384;
const maxReports = 20;

export type CspViolation = { directive: string; blocked: string; page: string; source: string; disposition: string };

function text(value: unknown, limit = 200) {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

/** Origin of a URL, or the keyword browsers send instead ("inline", "eval", "data", "blob"…). */
function originOrKeyword(value: unknown) {
  const raw = text(value, 2048).trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" || url.protocol === "ws:" || url.protocol === "wss:" ? url.origin : url.protocol.replace(/:$/, "");
  } catch {
    return /^[a-z-]+$/i.test(raw) ? raw.slice(0, 40) : "other";
  }
}

function pathOf(value: unknown) {
  const raw = text(value, 2048);
  try {
    return new URL(raw).pathname.slice(0, 200);
  } catch {
    return "";
  }
}

function violation(body: Record<string, unknown>): CspViolation | null {
  const directive = text(body["effectiveDirective"] ?? body["effective-directive"] ?? body["violatedDirective"] ?? body["violated-directive"], 60)
    .split(" ")[0];
  if (!/^[a-z-]+$/.test(directive)) return null;
  return {
    directive,
    blocked: originOrKeyword(body["blockedURL"] ?? body["blocked-uri"]),
    page: pathOf(body["documentURL"] ?? body["document-uri"]),
    source: originOrKeyword(body["sourceFile"] ?? body["source-file"]),
    disposition: text(body["disposition"], 20),
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Accepts both formats: report-uri ({"csp-report": {...}}) and the Reporting API ([{type, body}, ...]). */
export function parseCspReports(payload: unknown): CspViolation[] {
  const bodies: Record<string, unknown>[] = [];
  if (Array.isArray(payload)) {
    for (const entry of payload.slice(0, maxReports)) {
      if (record(entry) && entry.type === "csp-violation" && record(entry.body)) bodies.push(entry.body);
    }
  } else if (record(payload) && record(payload["csp-report"])) {
    bodies.push(payload["csp-report"]);
  }
  return bodies.map(violation).filter((item): item is CspViolation => item !== null);
}
