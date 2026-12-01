import type { LegalAcceptanceFilters } from "./documents";

/*
 * Filters of the acceptance log, shared by the admin page and the CSV export so both read the same
 * rows. Dates are whole days in Vietnam time: "to" includes the whole day.
 */

export type AcceptanceSearchParams = { document?: string; decision?: string; email?: string; from?: string; to?: string; page?: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validDay(value: unknown) {
  return typeof value === "string" && datePattern.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00+07:00`)) ? value : "";
}

export function readAcceptanceFilters(query: AcceptanceSearchParams) {
  const form = {
    document: typeof query.document === "string" && uuidPattern.test(query.document) ? query.document : "",
    decision: query.decision === "accepted" || query.decision === "declined" ? query.decision : "",
    email: typeof query.email === "string" ? query.email.trim().slice(0, 120) : "",
    from: validDay(query.from),
    to: validDay(query.to),
  };
  const nextDay = form.to ? new Date(Date.parse(`${form.to}T00:00:00+07:00`) + 86_400_000).toISOString() : null;
  const rpc: LegalAcceptanceFilters = {
    documentId: form.document || null,
    decision: (form.decision || null) as LegalAcceptanceFilters["decision"],
    email: form.email || null,
    from: form.from ? new Date(`${form.from}T00:00:00+07:00`).toISOString() : null,
    to: nextDay,
  };
  return { form, rpc };
}

export function acceptanceQuery(form: ReturnType<typeof readAcceptanceFilters>["form"], page: number) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) if (value) params.set(key, value);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `?${text}` : "";
}
