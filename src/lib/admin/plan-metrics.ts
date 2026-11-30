import type { createClient } from "@/lib/supabase/server";
import { planByCode, type ServicePlan } from "@/lib/merchant-plans";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type PlanMetric = { code: string; name: string; subscribers: number; trials: number; mrr: number };

/**
 * Accounts on each plan right now and the monthly recurring revenue they represent, for any
 * number of catalog plans. Mirrors merchant_current_plan: per account, the approved period that
 * covers now with the highest monthly price. Trials (0₫) are counted apart and add no revenue.
 * Call only from per-request pages (it reads the current time).
 */
export async function loadCurrentPlanMetrics(supabase: ServerClient, plans: ServicePlan[]) {
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("merchant_plan_payments")
    .select("user_id, plan, amount_vnd, period_months")
    .eq("status", "approved").lte("valid_from", now).gt("valid_until", now);
  const currentByUser = new Map<string, { plan: string; monthly: number }>();
  for (const row of data ?? []) {
    const monthly = Number(row.amount_vnd) / Math.max(1, Number(row.period_months));
    const existing = currentByUser.get(row.user_id);
    if (!existing || monthly > existing.monthly) currentByUser.set(row.user_id, { plan: row.plan, monthly });
  }
  const byPlan = new Map<string, PlanMetric>();
  for (const { plan, monthly } of currentByUser.values()) {
    const metric = byPlan.get(plan) ?? { code: plan, name: planByCode(plans, plan)?.name ?? plan, subscribers: 0, trials: 0, mrr: 0 };
    if (monthly === 0) metric.trials += 1;
    else { metric.subscribers += 1; metric.mrr += monthly; }
    byPlan.set(plan, metric);
  }
  const metrics = [...byPlan.values()].sort((a, b) => b.mrr - a.mrr || b.subscribers - a.subscribers);
  return {
    metrics,
    totalMrr: Math.round(metrics.reduce((sum, metric) => sum + metric.mrr, 0)),
    paidAccounts: metrics.reduce((sum, metric) => sum + metric.subscribers, 0),
    trialAccounts: metrics.reduce((sum, metric) => sum + metric.trials, 0),
    error,
  };
}

/**
 * Revenue per plan for one month (YYYY-MM, Vietnam time): approved payments paid that month,
 * upgrades counted at the amount actually charged; upgrades paid after their quote expired are
 * left out, as in get_admin_business_report.
 */
export async function loadMonthPlanRevenue(supabase: ServerClient, plans: ServicePlan[], month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const start = `${month}-01T00:00:00+07:00`;
  const next = monthNumber === 12 ? `${year + 1}-01-01T00:00:00+07:00` : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01T00:00:00+07:00`;
  const { data, error } = await supabase.from("merchant_plan_payments")
    .select("plan, amount_vnd, upgrade_amount_vnd, upgrade_expires_at, paid_at")
    .eq("status", "approved").gte("paid_at", start).lt("paid_at", next);
  const revenue = new Map<string, number>();
  for (const row of data ?? []) {
    if (row.upgrade_expires_at && row.paid_at && Date.parse(row.paid_at) >= Date.parse(row.upgrade_expires_at)) continue;
    revenue.set(row.plan, (revenue.get(row.plan) ?? 0) + Number(row.upgrade_amount_vnd ?? row.amount_vnd));
  }
  return {
    rows: [...revenue.entries()].map(([code, amount]) => ({ code, name: planByCode(plans, code)?.name ?? code, amount })).sort((a, b) => b.amount - a.amount),
    error,
  };
}
