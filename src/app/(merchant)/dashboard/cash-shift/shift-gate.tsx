import Link from "next/link";
import type { createClient } from "@/lib/supabase/server";
import type { StorePermission } from "@/lib/store-permissions";
import { shiftGatedPages, type ShiftGatedPage } from "@/lib/cash-shift";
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
  const { data, error } = await supabase.from("store_cash_shifts").select("id")
    .eq("store_id", storeId).eq("user_id", userId).is("closed_at", null).limit(1);
  return !error && (data?.length ?? 0) === 0;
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
