import { getMerchantContext } from "../data";
import { buildDayReport, parseShifts, reportDay, type PlacedOrder, type ReportItem, type ReportOrder } from "@/lib/day-report";

const paidFields = "id, public_code, customer_name, status, fulfillment, payment_method, subtotal_vnd, discount_vnd, delivery_fee_vnd, total_vnd, created_at, payment_confirmed_at, table_name_snapshot";
const maxOrders = 5000;

function currentTime() { return new Date(); }

/**
 * The end-of-day report of the active store, for its owner only (page and Excel export). Orders are
 * read with the owner's session, so RLS keeps them to the store. Without migration 202612040005 the
 * report still works: no shifts, dine-in bills counted as "not recorded".
 */
export async function loadDayReport(requestedDay: unknown) {
  const context = await getMerchantContext();
  const { supabase, store, membership } = context;
  if (!store) return { status: "no-store" } as const;
  if (membership?.role !== "owner") return { status: "forbidden", store } as const;
  const day = reportDay(requestedDay, currentTime());

  const shiftsResult = await supabase.from("stores").select("report_shifts").eq("id", store.id).maybeSingle();
  const migrationReady = !shiftsResult.error;
  const shifts = parseShifts(shiftsResult.data?.report_shifts);

  async function readAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>) {
    const rows: T[] = [];
    for (let from = 0; from < maxOrders; from += 1000) {
      const page = await build(from, from + 999);
      if (page.error || !page.data) return null;
      rows.push(...page.data);
      if (page.data.length < 1000) return rows;
    }
    return "too-many" as const;
  }
  const fields = migrationReady ? `${paidFields}, counter_payment_method` : paidFields;
  const [paid, placed] = await Promise.all([
    readAll<ReportOrder>((from, to) => supabase.from("orders").select(fields).eq("store_id", store.id).eq("payment_status", "paid")
      .gte("payment_confirmed_at", day.start).lt("payment_confirmed_at", day.end).order("payment_confirmed_at").order("id").range(from, to) as unknown as PromiseLike<{ data: ReportOrder[] | null; error: unknown }>),
    readAll<PlacedOrder>((from, to) => supabase.from("orders").select("status, payment_status, total_vnd").eq("store_id", store.id)
      .gte("created_at", day.start).lt("created_at", day.end).order("id").range(from, to)),
  ]);
  if (paid === "too-many" || placed === "too-many") return { status: "too-many", store, day } as const;
  if (!paid || !placed) return { status: "error", store, day } as const;

  const items: ReportItem[] = [];
  const ids = paid.map((order) => order.id);
  for (let offset = 0; offset < ids.length; offset += 200) {
    const chunk = await supabase.from("order_items").select("order_id, product_name_snapshot, quantity, unit_price_snapshot_vnd")
      .eq("store_id", store.id).in("order_id", ids.slice(offset, offset + 200));
    if (chunk.error) return { status: "error", store, day } as const;
    items.push(...(chunk.data ?? []));
  }

  return { status: "ok", store, day, shifts, migrationReady, report: buildDayReport({ paid, placed, items, shifts }) } as const;
}
