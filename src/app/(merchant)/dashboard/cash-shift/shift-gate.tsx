import Link from "next/link";
import { redirect } from "next/navigation";
import type { createClient } from "@/lib/supabase/server";
import type { StorePermission } from "@/lib/store-permissions";
import { shiftGatedPages, type ShiftGatedPage } from "@/lib/cash-shift";
import { getPlanFeatures } from "../data";
import { Icon } from "./icons";
import "./shift-gate.css";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * True when the member must open a cash shift before using an order board: a staff member who takes
 * money (payments.collect or orders.deliver) with no open shift in the store. The owner, the kitchen
 * and waiters are never stopped. When the shifts cannot be read (migration not run), nobody is stopped.
 * The database refuses their payments anyway (202612060008); this keeps the board out of reach.
 */
export async function mustOpenCashShift({ supabase, storeId, userId, owner, permissions }: {
  supabase: Supabase; storeId: string; userId: string; owner: boolean; permissions: readonly StorePermission[];
}) {
  if (owner || !(permissions.includes("payments.collect") || permissions.includes("orders.deliver"))) return false;
  // Only plans with cash shifts ask for one (202612130003).
  if (!(await getPlanFeatures(storeId)).includes("cash_shifts")) return false;
  const { data, error } = await supabase.from("store_cash_shifts").select("id")
    .eq("store_id", storeId).eq("user_id", userId).is("closed_at", null).limit(1);
  return !error && (data?.length ?? 0) === 0;
}

/**
 * The shift pages on a plan without cash shifts (202612130003): sent to the plan page, unless a shift is
 * still open or closed in the last 30 days without the owner receiving its cash, so it can be finished.
 */
export async function requireCashShiftsPlan(supabase: Supabase, storeId: string) {
  if ((await getPlanFeatures(storeId)).includes("cash_shifts")) return;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const unfinished = await supabase.from("store_cash_shifts").select("id").eq("store_id", storeId)
    .or(`closed_at.is.null,and(received_at.is.null,closed_at.gte.${since})`).limit(1);
  if (!unfinished.data?.length) redirect("/merchant-plan?message=feature-required&feature=cash_shifts");
}

/** Shown instead of an order board: no order is loaded, only the way to open a shift. */
export function ShiftRequiredModal({ page }: { page: ShiftGatedPage }) {
  return (
    <main className="admin-content shift-gate-page">
      <div className="shift-gate-backdrop" aria-hidden="true"><i /><i /><i /></div>
      <div className="shift-gate">
        <section className="shift-gate-card" role="dialog" aria-modal="true" aria-labelledby="shift-gate-title" aria-describedby="shift-gate-text">
          <span className="shift-gate-icon" aria-hidden="true"><Icon name="clock" /></span>
          <h1 id="shift-gate-title">Bạn cần mở ca trước</h1>
          <p id="shift-gate-text">Trang <b>{shiftGatedPages[page]}</b> chỉ mở khi bạn đang trong ca, vì tiền bạn thu được tính vào ca của bạn. Hãy bắt đầu ca, sau đó bạn sẽ quay lại trang này.</p>
          <ol>
            <li>Bấm <b>Mở ca ngay</b>, nhập tiền đầu ca (thường là 0₫) và bấm <b>Bắt đầu ca</b>.</li>
            <li>Xử lý đơn và thu tiền như bình thường.</li>
            <li>Cuối ca đếm tiền, chốt ca và nộp toàn bộ cho chủ quán.</li>
          </ol>
          <Link className="shift-gate-button" href={`/dashboard/cash-shift?next=${encodeURIComponent(page)}`}>Mở ca ngay</Link>
        </section>
      </div>
    </main>
  );
}
