import { redirect } from "next/navigation";
import { getMerchantContext, getPlanFeatures } from "../data";
import { parseDishes, parseSummary, type DishSort, type Period } from "@/lib/finance";

/*
 * Profit management (/dashboard/finance/*, migration 202612230001): the owner of the active store,
 * on a plan with the "finance" feature. The store is the one of the session, never an id from the URL;
 * every finance_* function checks the owner and the plan again in the database.
 */

export type FinanceAccess =
  | { status: "ok"; context: Awaited<ReturnType<typeof getMerchantContext>>; store: NonNullable<Awaited<ReturnType<typeof getMerchantContext>>["store"]> }
  | { status: "forbidden" | "plan" };

export async function getFinanceAccess(): Promise<FinanceAccess> {
  const context = await getMerchantContext();
  const { store, membership } = context;
  if (!store) redirect("/dashboard");
  if (membership?.role !== "owner") return { status: "forbidden" };
  if (!(await getPlanFeatures(store.id)).includes("finance")) return { status: "plan" };
  return { status: "ok", context, store };
}

/** For pages: an owner without the plan goes to the plan page; staff see a notice (status "forbidden"). */
export async function requireFinancePage() {
  const access = await getFinanceAccess();
  if (access.status === "plan") redirect("/merchant-plan?message=feature-required&feature=finance");
  return access;
}

/** Database errors as a status the pages understand. */
export function financeFailure(error: { code?: string } | null) {
  if (!error) return "error" as const;
  if (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01") return "migration" as const;
  if (error.code === "42501") return "forbidden" as const;
  return "error" as const;
}

type Supabase = Awaited<ReturnType<typeof getMerchantContext>>["supabase"];

export async function loadSummary(supabase: Supabase, storeId: string, period: Pick<Period, "from" | "to">) {
  const { data, error } = await supabase.rpc("finance_summary", { p_store: storeId, p_from: period.from, p_to: period.to });
  if (error) return { status: financeFailure(error) } as const;
  return { status: "ok", summary: parseSummary(data) } as const;
}

export async function loadDishes(supabase: Supabase, storeId: string, period: Pick<Period, "from" | "to">, sort: DishSort, limit: number, offset: number) {
  const { data, error } = await supabase.rpc("finance_dishes", {
    p_store: storeId, p_from: period.from, p_to: period.to, p_sort: sort, p_limit: limit, p_offset: offset,
  });
  if (error) return { status: financeFailure(error) } as const;
  return { status: "ok", dishes: parseDishes(data) } as const;
}

export const financeErrorText: Record<"migration" | "forbidden" | "error", string> = {
  migration: "Cần chạy migration 202612230001_finance_ledger.sql trước khi dùng Quản lý lợi nhuận.",
  forbidden: "Chỉ chủ quán xem được số liệu tài chính.",
  error: "Chưa tải được số liệu. Vui lòng tải lại trang.",
};
