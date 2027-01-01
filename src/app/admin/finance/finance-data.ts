import { requirePlatformPermission, myPlatformPermissions } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { parsePlatformMonths, parsePlatformSummary } from "@/lib/platform-finance";
import type { Period } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Range = Pick<Period, "from" | "to">;

/** Guard of the finance pages (finance.view); the functions check it again in the database. */
export async function requireFinance() {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "finance.view");
  return { supabase, canManage: hasPermission(await myPlatformPermissions(supabase), "finance.manage") };
}

export const financeErrorText = (error: { code?: string } | null) => error?.code === "PGRST202"
  ? "Cần chạy migration 202701010004_platform_finance.sql trước khi dùng phần Tài chính."
  : "Chưa tải được số liệu. Vui lòng tải lại trang.";

export async function loadPlatformSummary(supabase: Supabase, range: Range) {
  const { data, error } = await supabase.rpc("platform_finance_summary", { p_from: range.from, p_to: range.to });
  return { summary: error ? null : parsePlatformSummary(data), error };
}

export async function loadPlatformMonths(supabase: Supabase, range: Range) {
  const { data, error } = await supabase.rpc("platform_finance_months", { p_from: range.from, p_to: range.to });
  return { months: error ? [] : parsePlatformMonths(data), error };
}

export type FinanceEntry = { day: string; kind: "income" | "expense"; title: string; detail: string; amount: number; ref: string; total: number };
export async function loadPlatformEntries(supabase: Supabase, range: Range, limit: number, offset = 0) {
  const { data, error } = await supabase.rpc("platform_finance_entries", { p_from: range.from, p_to: range.to, p_limit: limit, p_offset: offset });
  return { entries: ((data ?? []) as FinanceEntry[]).map((row) => ({ ...row, amount: Number(row.amount), total: Number(row.total) })), error };
}
