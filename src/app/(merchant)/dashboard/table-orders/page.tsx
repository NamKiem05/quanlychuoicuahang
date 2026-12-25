import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { mustOpenCashShift, ShiftRequiredModal } from "../cash-shift/shift-gate";
import { toastVariantForMessage } from "@/lib/toast";
import { updateTableOrderStatus } from "../actions";
import { dashboardMessages, formatPrice, getPlanFeatures, getStoreMode, redirectToDashboardHome, requireDashboardPage } from "../data";
import type { StorePermission } from "@/lib/store-permissions";
import { tableRoundsOpenFilter } from "@/lib/order-badges";
import TableOrdersLive, { BillSettle, BillVoid, ConfirmSubmit, PendingSubmit } from "./table-orders-live";
import "./table-orders.css";

export const metadata: Metadata = { title: "Đơn tại bàn | Quản lý cửa hàng" };

type Round = {
  id: string; public_code: string; customer_name: string; customer_note: string; status: string;
  total_vnd: number; created_at: string; table_id: string; table_name_snapshot: string; payment_status: string;
};
type Item = { order_id: string; product_name_snapshot: string; quantity: number };

/** Next step a staff member can take on a round, as on the main order page (food stores). */
// Each step needs the permission the database checks for it (store_update_order_status, 202612060001).
const nextSteps: Record<string, { status: string; label: string; primary?: boolean; permission: StorePermission }[]> = {
  pending: [{ status: "confirmed", label: "Xác nhận", primary: true, permission: "orders.process" }, { status: "rejected", label: "Từ chối", permission: "orders.process" }],
  confirmed: [{ status: "preparing", label: "Bắt đầu làm", primary: true, permission: "orders.kitchen" }, { status: "cancelled", label: "Hủy", permission: "orders.process" }],
  preparing: [{ status: "ready", label: "Món đã xong", primary: true, permission: "orders.kitchen" }, { status: "cancelled", label: "Hủy", permission: "orders.process" }],
  ready: [{ status: "completed", label: "Đã mang ra bàn", primary: true, permission: "orders.handover" }],
};
const statusLabels: Record<string, string> = {
  pending: "Chờ xác nhận", confirmed: "Đã xác nhận", preparing: "Đang làm", ready: "Chờ mang ra", completed: "Đã phục vụ",
};
const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });

/*
 * Open table bills: every dine-in round not yet paid (and not cancelled), grouped by table. Staff move
 * each round through the kitchen and settle the whole table at the counter. A paid round leaves the
 * board once served: a table may pay while a round is still in the kitchen, and that round must stay
 * here until it is brought to the table (before 2026-12-06 it vanished from every board).
 */
export default async function TableOrdersPage({ searchParams }: { searchParams: Promise<{ message?: string; total?: string; discount?: string }> }) {
  const [{ supabase, userId, store, membership, permissions }, query] = await Promise.all([requireDashboardPage("/dashboard/table-orders"), searchParams]);
  if (!store) redirect("/dashboard");
  const owner = membership?.role === "owner";
  const canCollect = permissions.includes("payments.collect");
  const canTakeOrder = permissions.includes("orders.process");
  const mode = await getStoreMode(store.id);
  if (mode !== "food") redirectToDashboardHome(permissions, "/dashboard/table-orders");
  // The cash-shift check runs with the board queries; the board is shown only if it passes.
  const [mustOpenShift, roundsResult, tablesResult, planFeatures, bankResult] = await Promise.all([
    // Staff who take money see the board only during their own open cash shift (waiters never need one).
    mustOpenCashShift({ supabase, storeId: store.id, userId, owner, permissions }),
    supabase.from("orders")
      .select("id, public_code, customer_name, customer_note, status, total_vnd, created_at, table_id, table_name_snapshot, payment_status")
      .eq("store_id", store.id).eq("fulfillment", "dine_in").or(tableRoundsOpenFilter)
      .not("status", "in", "(cancelled,rejected)")
      .order("created_at").limit(300),
    supabase.from("store_tables").select("id, name, area, sort_order").eq("store_id", store.id),
    getPlanFeatures(store.id),
    // The owner's receiving account (/dashboard/payment): the QR shown when a table pays by transfer.
    canCollect ? supabase.from("store_payment_methods").select("bank_code, bank_name, account_number, account_name").eq("store_id", store.id).maybeSingle() : null,
  ]);
  const bank = bankResult?.data ?? null;
  if (mustOpenShift) return <ShiftRequiredModal page="/dashboard/table-orders" />;
  const promotions = planFeatures.includes("promotions");
  const rounds = (roundsResult.data ?? []) as Round[];
  const { data: itemRows } = rounds.length
    ? await supabase.from("order_items").select("order_id, product_name_snapshot, quantity").eq("store_id", store.id).in("order_id", rounds.map((round) => round.id)).order("created_at")
    : { data: [] as Item[] };
  const itemsByOrder = new Map<string, Item[]>();
  for (const item of (itemRows ?? []) as Item[]) itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);

  // One bill per table, in the table order of the setup page.
  const tableInfo = new Map((tablesResult.data ?? []).map((table) => [table.id, table]));
  const bills = [...rounds.reduce((map, round) => map.set(round.table_id, [...(map.get(round.table_id) ?? []), round]), new Map<string, Round[]>())]
    .map(([tableId, list]) => {
      // Settling and voiding only ever cover the rounds still to pay.
      const unpaid = list.filter((round) => round.payment_status !== "paid");
      return {
        tableId,
        name: tableInfo.get(tableId)?.name ?? list[0].table_name_snapshot,
        area: tableInfo.get(tableId)?.area ?? "",
        sort: tableInfo.get(tableId)?.sort_order ?? 9999,
        rounds: list,
        unpaidIds: unpaid.map((round) => round.id),
        total: unpaid.reduce((sum, round) => sum + Number(round.total_vnd), 0),
        pending: list.filter((round) => round.status === "pending").length,
        since: list[0].created_at,
      };
    })
    .sort((a, b) => b.pending - a.pending || a.sort - b.sort || a.name.localeCompare(b.name, "vi"));

  const now = new Date().getTime();
  const pendingRounds = rounds.filter((round) => round.status === "pending").length;
  const openTotal = bills.reduce((sum, bill) => sum + bill.total, 0);
  const paidAmount = Number(query.total), discountAmount = Number(query.discount);
  const message = query.message === "table-bill-paid-discount" && Number.isSafeInteger(paidAmount) && Number.isSafeInteger(discountAmount)
    ? `Đã thu ${formatPrice(paidAmount)} (giảm ${formatPrice(discountAmount)}) và đóng hóa đơn bàn.`
    : query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content table-orders-page">
      <TableOrdersLive storeId={store.id} />
      <header className="to-header">
        <div>
          <span className="to-kicker">Gọi món tại bàn</span>
          <h1>Đơn tại bàn</h1>
        </div>
        <div className="to-header-actions">
          <Link className="to-ghost" href="/dashboard/tables"><Icon name="qr" /> Bàn &amp; mã QR</Link>
          {canTakeOrder && <Link className="to-ghost is-primary" href="/dashboard/take-order">+ Gọi món</Link>}
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {roundsResult.error ? <p className="to-alert" role="alert">Chưa tải được đơn tại bàn. Hãy tải lại trang.</p> : <>
        <dl className="to-stats">
          <div className="to-stat"><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="table" /></span>Bàn đang có khách</dt><dd>{bills.length}</dd></div>
          <div className="to-stat" data-tone={pendingRounds > 0 ? "warn" : undefined}><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="bell" /></span>Lần gọi chờ xác nhận</dt><dd>{pendingRounds}</dd></div>
          <div className="to-stat"><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="cash" /></span>Chưa thu tiền</dt><dd>{formatPrice(openTotal)}</dd></div>
        </dl>

        {bills.length === 0
          ? <div className="to-empty">
              <span className="to-empty-icon"><Icon name="table" /></span>
              <h2>Chưa có bàn nào đang gọi món</h2>
              <p>Khi khách quét mã QR trên bàn và gửi món, hóa đơn của bàn sẽ hiện ở đây ngay lập tức.</p>
            </div>
          : <div className="to-board">
            {bills.map((bill) => {
              const minutes = Math.max(0, Math.round((now - new Date(bill.since).getTime()) / 60000));
              const seated = minutes < 1 ? "vừa vào" : minutes < 60 ? `${minutes} phút` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
              return <section key={bill.tableId} className="to-bill" data-pending={bill.pending > 0 || undefined} aria-label={`Hóa đơn ${bill.name}`}>
                <header className="to-bill-head">
                  <span className="to-bill-badge" aria-hidden="true"><Icon name="table" /></span>
                  <div className="to-bill-title">
                    <h2>{bill.name}</h2>
                    <span>{[bill.area, `${bill.rounds.length} lần gọi`].filter(Boolean).join(" · ")}</span>
                  </div>
                  <div className="to-bill-time"><Icon name="clock" /><span>{time(bill.since)}</span><small>{seated}</small></div>
                  {canTakeOrder && <Link className="to-bill-add" href={`/dashboard/take-order?table=${bill.tableId}`} aria-label={`Gọi thêm món cho ${bill.name}`}>+ Gọi thêm</Link>}
                </header>

                <ol className="to-rounds">
                  {bill.rounds.map((round, index) => <li key={round.id} className="to-round" data-status={round.status}>
                    <div className="to-round-head">
                      <span className="to-round-index">Lần {index + 1}</span>
                      <span className="to-pill">{statusLabels[round.status] ?? round.status}</span>
                      {round.payment_status === "paid" && <span className="to-paid-tag"><Icon name="check" /> Đã thanh toán</span>}
                      <small>{time(round.created_at)} · {round.public_code}</small>
                    </div>
                    {round.customer_name !== round.table_name_snapshot && <p className="to-round-guest"><Icon name="user" /> {round.customer_name}</p>}
                    <ul className="to-items">{(itemsByOrder.get(round.id) ?? []).map((item, itemIndex) => <li key={itemIndex}><span>{item.product_name_snapshot} <b className="to-item-qty">{item.quantity}</b></span></li>)}</ul>
                    {round.customer_note && <p className="to-note"><Icon name="note" /> {round.customer_note}</p>}
                    <div className="to-round-foot">
                      <b>{formatPrice(Number(round.total_vnd))}</b>
                      <a className="to-icon-button" href={`/dashboard/orders/${round.id}/document?type=kitchen&autoprint=1`} target="_blank" rel="noopener" title="In phiếu bếp" aria-label={`In phiếu bếp lần ${index + 1}`}><Icon name="print" /></a>
                      {(nextSteps[round.status] ?? []).filter((step) => permissions.includes(step.permission)).map((step) => <form key={step.status} action={updateTableOrderStatus}>
                        <input type="hidden" name="order_id" value={round.id} />
                        <input type="hidden" name="status" value={step.status} />
                        {step.primary
                          ? <PendingSubmit className="to-button is-primary">{step.label}</PendingSubmit>
                          : <ConfirmSubmit className="to-button is-quiet" message={`${step.label} lần gọi ${index + 1} của ${bill.name}?`}>{step.label}</ConfirmSubmit>}
                      </form>)}
                      {round.status === "completed" && <span className="to-served"><Icon name="check" /> Đã phục vụ</span>}
                    </div>
                  </li>)}
                </ol>

                <footer className="to-bill-foot">
                  {bill.unpaidIds.length === 0
                    ? <p className="to-bill-paid"><Icon name="check" /> Bàn đã thanh toán · còn món chưa mang ra. Bàn rời khỏi đây khi mọi món đã phục vụ.</p>
                    : <>
                  {canCollect
                    ? <BillSettle storeId={store.id} storeSlug={store.slug} tableId={bill.tableId} tableName={bill.name} orderIds={bill.unpaidIds}
                        total={bill.total} disabled={bill.pending > 0} promotions={promotions} bank={bank} owner={owner} />
                    : <p className="to-bill-total">Tổng bàn <b>{formatPrice(bill.total)}</b></p>}
                  {canCollect && bill.pending > 0 && <p className="to-bill-hint"><Icon name="bell" /> Xác nhận hoặc từ chối lần gọi đang chờ trước khi thu tiền.</p>}
                  {!canCollect && <p className="to-bill-hint"><Icon name="cash" /> Thu ngân hoặc quản lý thu tiền bàn này.</p>}
                  {owner && <BillVoid tableId={bill.tableId} tableName={bill.name} orderIds={bill.unpaidIds} total={bill.total} />}
                  </>}
                </footer>
              </section>;
            })}
          </div>}
      </>}
    </main>
  );
}

/** Small line icons for this page (stroke follows the text colour). */
function Icon({ name }: { name: "qr" | "table" | "bell" | "cash" | "clock" | "user" | "note" | "print" | "check" }) {
  const paths: Record<typeof name, string> = {
    qr: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h-3z M18 18h3v3h-3z",
    table: "M3 9h18 M5 9v11 M19 9v11 M7 9V5h10v4",
    bell: "M5 16l2-3V9a5 5 0 0 1 10 0v4l2 3v1H5z M10 20a2 2 0 0 0 4 0",
    cash: "M2 6h20v12H2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 9v.01 M18 15v.01",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
    note: "M5 3h10l4 4v14H5z M9 12h6 M9 16h4",
    print: "M6 9V3h12v6 M6 18H4v-7h16v7h-2 M7 14h10v7H7z",
    check: "m5 12 4 4L19 6",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
