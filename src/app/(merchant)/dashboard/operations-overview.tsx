import { cache } from "react";
import { daysBetween, previousPeriod, profitFigures, type Period, type SummaryPoint } from "@/lib/finance";
import { getFinanceAccess, loadSummary } from "./finance/finance-data";

/*
 * Profit on the dashboard home, from the same database function as the finance pages (finance_summary):
 * shown only to the owner on a plan with "finance". The function checks the member and the plan again.
 */

type ProfitSnapshot =
  | { status: "ok"; figures: ReturnType<typeof profitFigures>; previous: ReturnType<typeof profitFigures> | null; uncosted: number }
  | { status: "error" };

/** Profit over the dashboard's period; null when the viewer cannot see money. */
export async function loadPeriodProfit(period: Period): Promise<ProfitSnapshot | null> {
  const access = await getFinanceAccess();
  return access.status === "ok" ? loadProfit(access.context.supabase, access.store.id, period) : null;
}

type Supabase = Extract<Awaited<ReturnType<typeof getFinanceAccess>>, { status: "ok" }>["context"]["supabase"];

/** One finance_summary per range and request: the cards and the chart usually ask for the same one. */
const summaryBetween = cache((supabase: Supabase, storeId: string, from: string, to: string) => loadSummary(supabase, storeId, { from, to }));

/** finance_summary gives one row per day up to this many days, and one per month beyond. */
const dailySummaryDays = 63;

/**
 * Cost of goods and expenses over time for the revenue chart: null when the viewer cannot see money,
 * "error" when they could not be loaded. Rows are daily, or monthly when byMonth allows it.
 */
export async function loadCostSeries(from: string, to: string, byMonth: boolean): Promise<SummaryPoint[] | "error" | null> {
  const access = await getFinanceAccess();
  if (access.status !== "ok") return null;
  const windows: [string, string][] = [];
  if (byMonth || daysBetween(from, to) <= dailySummaryDays) windows.push([from, to]);
  else {
    const day = (time: number) => new Date(time).toISOString().slice(0, 10);
    for (let time = Date.parse(from); time <= Date.parse(to); time += dailySummaryDays * 86_400_000) {
      windows.push([day(time), day(Math.min(time + (dailySummaryDays - 1) * 86_400_000, Date.parse(to)))]);
    }
  }
  const results = await Promise.all(windows.map(([first, last]) => summaryBetween(access.context.supabase, access.store.id, first, last)));
  const series: SummaryPoint[] = [];
  for (const result of results) {
    if (result.status !== "ok") return "error";
    series.push(...result.summary.series);
  }
  return series;
}

async function loadProfit(supabase: Supabase, storeId: string, period: Period): Promise<ProfitSnapshot> {
  // The previous period only feeds the change badges: when it fails the figures still show.
  const [result, before] = await Promise.all([
    summaryBetween(supabase, storeId, period.from, period.to),
    loadSummary(supabase, storeId, previousPeriod(period)),
  ]);
  if (result.status !== "ok") return { status: "error" };
  return {
    status: "ok",
    figures: profitFigures(result.summary),
    previous: before.status === "ok" ? profitFigures(before.summary) : null,
    uncosted: result.summary.totals.uncosted,
  };
}
