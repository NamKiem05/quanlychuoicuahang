import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { mustOpenCashShift, ShiftRequiredModal } from "../cash-shift/shift-gate";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import { toastVariantForMessage } from "@/lib/toast";
import { canConfirmOrderBankTransfer } from "@/lib/order-processing";
import { splitItemOptions } from "@/lib/kitchen-ticket";
import { canMoveOrder, deliversOnly } from "@/lib/store-permissions";
import { confirmBankTransfer, decideOrderCancellation, recordOrderRefund, updateOrderStatus } from "../actions";
import { dashboardMessages, formatPrice, requireDashboardPage } from "../data";
import OrderDetailActions from "../orders/order-actions-menu";
import OrderDetailBody from "../orders/order-detail-body";
import { loadOrderDetails, orderColumns, orderStatusLabel, paymentMethodLabels, type OrderRow } from "../orders/order-details-data";
import TableOrdersLive, { ConfirmSubmit } from "../table-orders/table-orders-live";
import "@/components/retail/order-list-status.css";
import "../orders/order-list.css";
import "../table-orders/table-orders.css";
import "./online-orders.css";

export const metadata: Metadata = { title: "Đơn hàng Online | Quản lý cửa hàng" };

const onlineFulfillments = ["pickup", "delivery"];
const activeStatuses = ["pending", "confirmed", "preparing", "ready", "out_for_delivery"];
const columns = [
  { key: "new", title: "Đơn mới", tab: "Đơn mới", hint: "Xác nhận hoặc từ chối", statuses: ["pending"] },
  { key: "working", title: "Đang làm", tab: "Đang làm", hint: "Đã nhận, đang chuẩn bị", statuses: ["confirmed", "preparing"] },
  { key: "handover", title: "Chờ giao / chờ lấy", tab: "Chờ lấy", hint: "Xong, chờ trao cho khách", statuses: ["ready", "out_for_delivery"] },
] as const;

/** The step after the current status, with the wording of the store type (as in the order dialog). */
function nextStep(order: OrderRow, food: boolean) {
  switch (order.status) {
    case "pending": return { status: "confirmed", label: "Xác nhận" };
    case "confirmed": return { status: "preparing", label: food ? "Bắt đầu làm" : "Chuẩn bị hàng" };
    case "preparing": return { status: "ready", label: food ? "Món đã xong" : "Đóng gói xong" };
    case "ready": return order.fulfillment === "delivery"
      ? { status: "out_for_delivery", label: food ? "Đã giao cho tài xế" : "Bàn giao vận chuyển" }
      : { status: "completed", label: food ? "Khách đã nhận món" : "Hoàn tất đơn" };
    case "out_for_delivery": return { status: "completed", label: "Giao thành công" };
    default: return null;
  }
}

const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });

/*
 * Online orders still to process (delivery and pickup; dine-in rounds live on /dashboard/table-orders),
 * in three columns by stage, plus orders whose money still needs a step (a transfer to confirm, a
 * refund to record). Every action goes through the same server actions and database checks as before.
 */
export default async function OnlineOrdersPage({ searchParams }: { searchParams: Promise<{ message?: string; detail?: string }> }) {
  const [{ supabase, userId, store, membership, permissions }, query] = await Promise.all([requireDashboardPage("/dashboard/online-orders"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const owner = membership.role === "owner";
  // Staff who take money see the board only during their own open cash shift.
  if (await mustOpenCashShift({ supabase, storeId: store.id, userId, owner, permissions })) return <ShiftRequiredModal page="/dashboard/online-orders" />;
  // Delivery staff see only delivery orders ready to leave or on the way, and no money tasks.
  const delivery = deliversOnly(permissions);
  const boardColumns = delivery ? columns.filter((column) => column.key === "handover") : columns;

  const [modeResult, activeResult, moneyResult] = await Promise.all([
    supabase.rpc("get_store_merchandise_mode", { target_store: store.id }),
    supabase.from("orders").select(orderColumns).eq("store_id", store.id)
      .in("fulfillment", delivery ? ["delivery"] : onlineFulfillments).in("status", delivery ? ["ready", "out_for_delivery"] : activeStatuses)
      .order("created_at").limit(300),
    // Finished orders whose transfer is still unconfirmed, or cancelled after a paid transfer (refund).
    supabase.from("orders").select(orderColumns).eq("store_id", store.id)
      .in("fulfillment", onlineFulfillments).eq("payment_method", "bank_transfer")
      .or("and(status.eq.completed,payment_status.eq.awaiting_payment),and(status.in.(cancelled,rejected),payment_status.eq.paid)")
      .order("created_at").limit(100),
  ]);
  const food = modeResult.data === "food";
  const active = (activeResult.data ?? []) as OrderRow[];
  const moneyCandidates = delivery ? [] : (moneyResult.data ?? []) as OrderRow[];
  const details = await loadOrderDetails(supabase, store.id, [...active, ...moneyCandidates]);
  // A refund already recorded leaves the board; if refunds cannot be read, the order stays visible.
  const money = moneyCandidates.filter((order) => !details.refundsByOrder.get(order.id)?.refunded_at);

  const loadError = activeResult.error ?? (delivery ? null : moneyResult.error);
  // Phone tabs open on the first group that has orders.
  const firstTab = boardColumns.find((column) => active.some((order) => (column.statuses as readonly string[]).includes(order.status)))?.key ?? boardColumns[0].key;
  const cancellationRequests = active.filter((order) => order.cancellation_request_status === "pending").length;
  const now = new Date().getTime();
  const message = query.message ? dashboardMessages[query.message] : undefined;

  function card(order: OrderRow) {
    const items = details.itemsByOrder.get(order.id) ?? [];
    const cancellationPending = order.cancellation_request_status === "pending";
    const refund = details.refundsByOrder.get(order.id);
    const canConfirmTransfer = canConfirmOrderBankTransfer(order);
    const next = cancellationPending ? null : nextStep(order, food);
    const step = next && canMoveOrder(permissions, next.status, order) ? next : null;
    // Cash still to collect at the counter: the button is left to the cashier.
    const cashForCashier = next?.status === "completed" && order.fulfillment !== "delivery" && !step && permissions.includes("orders.handover");
    const canProcess = permissions.includes("orders.process");
    const canCollect = permissions.includes("payments.collect");
    const minutes = Math.max(0, Math.round((now - new Date(order.created_at).getTime()) / 60000));
    const waited = minutes < 1 ? "vừa đặt" : minutes < 60 ? `${minutes} phút trước` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút trước`;
    const createdAt = new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const kitchen = food && ["pending", "confirmed", "preparing", "ready"].includes(order.status);

    return <li key={order.id} className="to-round oo-card" data-status={order.status} data-attention={cancellationPending || undefined}>
      <div className="to-round-head">
        <span className="to-round-index">{order.public_code}</span>
        <span className="to-pill">{orderStatusLabel(order, food)}</span>
        <small title={createdAt}>{time(order.created_at)} · {waited}</small>
      </div>
      <div className="oo-meta">
        <span className={`oo-tag is-${order.fulfillment}`}>{order.fulfillment === "delivery" ? "Giao tận nơi" : food ? "Khách tự đến lấy" : "Nhận tại cửa hàng"}</span>
        <span className="oo-tag is-payment" data-paid={order.payment_status === "paid" || undefined}>
          {paymentMethodLabels[order.payment_method] ?? order.payment_method}{order.payment_status === "paid" ? " · đã trả" : order.payment_status === "awaiting_payment" ? " · chờ xác nhận" : ""}
        </span>
      </div>
      <p className="to-round-guest"><Icon name="user" /> <span><b>{order.customer_name}</b>{order.customer_phone && <> · <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a></>}</span></p>
      {order.fulfillment === "delivery" && order.delivery_address && <p className="to-round-guest"><Icon name="pin" /> <span>{order.delivery_address}</span></p>}
      <ul className="to-items">{items.map((item) => {
        const { name, options } = splitItemOptions(item.product_name_snapshot);
        return <li key={item.id}><span className="to-qty">{item.quantity}</span><span>{name}{options.length > 0 && <small className="oo-options">{options.join(" · ")}</small>}</span></li>;
      })}</ul>
      {details.itemsError && <p className="to-note">Chưa tải được danh sách món.</p>}
      {order.customer_note && <p className="to-note"><Icon name="note" /> {order.customer_note}</p>}
      {cancellationPending && <div className="oo-request" role="status">
        <p><Icon name="alert" /> <span><b>Khách yêu cầu hủy:</b> {order.cancellation_request_reason || "không ghi lý do"}</span></p>
        {canProcess && <div>
          <form action={decideOrderCancellation}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="decision" value="accept" />
            <ConfirmSubmit className="to-button is-quiet" message={`Chấp nhận hủy đơn ${order.public_code}?`}>Chấp nhận hủy</ConfirmSubmit></form>
          <form action={decideOrderCancellation}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="decision" value="decline" />
            <button type="submit" className="to-button">Từ chối yêu cầu</button></form>
        </div>}
      </div>}
      {refund && !refund.refunded_at && <p className="oo-money-note"><Icon name="cash" /> Khách đã chuyển {formatPrice(Number(order.total_vnd))}, cần hoàn tiền{owner ? "." : " (chủ cửa hàng ghi nhận)."}</p>}
      <div className="to-round-foot">
        <b>{formatPrice(Number(order.total_vnd))}</b>
        {kitchen && <a className="to-icon-button" href={`/dashboard/orders/${order.id}/document?type=kitchen&autoprint=1`} target="_blank" rel="noopener" title="In phiếu bếp" aria-label={`In phiếu bếp ${order.public_code}`}><Icon name="print" /></a>}
        <OrderDetailsModal orderCode={order.public_code} subtitle={`${order.customer_name} · ${createdAt}`} variant="admin" triggerLabel="Chi tiết" openOnLoad={query.detail === order.id}>
          <OrderDetailBody order={order} details={details} food={food} actions={<OrderDetailActions food={food} orderId={order.id} orderCode={order.public_code} status={order.status} fulfillment={order.fulfillment} paymentMethod={order.payment_method} paymentStatus={order.payment_status}
            cancellationPending={cancellationPending} canConfirmTransfer={canConfirmTransfer} canRefund={Boolean(refund && !refund.refunded_at && !details.refundsError)} owner={owner} permissions={permissions} />} />
        </OrderDetailsModal>
        {canProcess && order.status === "pending" && !cancellationPending && <form action={updateOrderStatus}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value="rejected" />
          <ConfirmSubmit className="to-button is-quiet" message={`Từ chối đơn ${order.public_code}?`}>Từ chối</ConfirmSubmit></form>}
        {canCollect && canConfirmTransfer && <form action={confirmBankTransfer}><input type="hidden" name="order_id" value={order.id} />
          <ConfirmSubmit className="to-button" message={`Đã nhận ${formatPrice(Number(order.total_vnd))} chuyển khoản cho đơn ${order.public_code}?`}>Đã nhận tiền</ConfirmSubmit></form>}
        {refund && !refund.refunded_at && owner && !details.refundsError && <form action={recordOrderRefund}><input type="hidden" name="order_id" value={order.id} />
          <ConfirmSubmit className="to-button is-primary" message="Chỉ ghi nhận sau khi đã hoàn tiền cho khách. Xác nhận đã hoàn tiền?">Đã hoàn tiền</ConfirmSubmit></form>}
        {step && <form action={updateOrderStatus}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value={step.status} />
          <button type="submit" className="to-button is-primary">{step.label}</button></form>}
        {cashForCashier && <small className="oo-hint">Thu ngân thu tiền rồi hoàn tất đơn.</small>}
      </div>
    </li>;
  }

  return (
    <main className="admin-content table-orders-page online-orders-page">
      <TableOrdersLive storeId={store.id} />
      <header className="to-header">
        <div>
          <span className="to-kicker">Đặt qua website</span>
          <h1>{delivery ? "Đơn cần giao" : "Đơn hàng Online"}</h1>
          <p>{delivery
            ? "Đơn giao tận nơi đã làm xong. Bấm “Đã giao cho tài xế” khi mang đơn đi và “Giao thành công” khi khách đã nhận (đơn trả tiền mặt được ghi nhận đã thu). Trang tự cập nhật."
            : "Đơn khách đặt trên website (giao tận nơi hoặc tự đến lấy) cần xử lý. Trang tự cập nhật khi có đơn mới; đơn đã xong chuyển sang lịch sử."}</p>
        </div>
        {!delivery && <Link className="to-ghost" href="/dashboard/orders"><Icon name="history" /> Lịch sử đơn hàng</Link>}
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {loadError ? <p className="to-alert" role="alert">Chưa tải được đơn hàng online. Hãy tải lại trang.</p> : <>
        {!delivery && <dl className="to-stats oo-stats">
          <div className="to-stat" data-tone={columnCount("new") > 0 ? "warn" : undefined}><span className="to-stat-icon"><Icon name="bell" /></span><dt>Đơn mới</dt><dd>{columnCount("new")}</dd></div>
          <div className="to-stat"><span className="to-stat-icon"><Icon name="flame" /></span><dt>Đang làm</dt><dd>{columnCount("working")}</dd></div>
          <div className="to-stat"><span className="to-stat-icon"><Icon name="bag" /></span><dt>Chờ giao / chờ lấy</dt><dd>{columnCount("handover")}</dd></div>
          <div className="to-stat" data-tone={money.length + cancellationRequests > 0 ? "warn" : undefined}><span className="to-stat-icon"><Icon name="alert" /></span><dt>Yêu cầu hủy · việc về tiền</dt><dd>{cancellationRequests} · {money.length}</dd></div>
        </dl>}
        {details.refundsError && <p className="to-alert" role="alert">Chưa tải được thông tin hoàn tiền; đơn chờ hoàn tiền có thể hiện chưa đúng. Hãy tải lại trang.</p>}

        {active.length === 0 && money.length === 0
          ? <div className="to-empty">
              <span className="to-empty-icon"><Icon name="bag" /></span>
              <h2>{delivery ? "Chưa có đơn cần giao" : "Chưa có đơn online cần xử lý"}</h2>
              <p>Khi khách đặt món trên website, đơn sẽ hiện ở đây ngay lập tức. Đơn đã hoàn tất hoặc đã hủy nằm trong Lịch sử đơn hàng.</p>
            </div>
          : <>
            {/* On a phone the columns become tabs (CSS only: radio buttons, so the choice survives live refreshes). */}
            <div className="oo-board" data-tabs={boardColumns.length > 1 || undefined}>
              {boardColumns.length > 1 && <>
                {boardColumns.map((column) => <input key={column.key} className="oo-tab-input sr-only" type="radio" name="oo-tab" id={`oo-tab-${column.key}`} defaultChecked={column.key === firstTab} />)}
                <div className="oo-tabs" aria-label="Chọn nhóm đơn">
                  {boardColumns.map((column) => <label key={column.key} htmlFor={`oo-tab-${column.key}`} data-tab={column.key}>
                    {column.tab}<span className="oo-tab-count" data-has={columnCount(column.key) > 0 || undefined}>{columnCount(column.key)}</span>
                  </label>)}
                </div>
              </>}
              <div className="oo-columns" data-single={delivery || undefined}>
                {boardColumns.map((column) => {
                  const list = active.filter((order) => (column.statuses as readonly string[]).includes(order.status));
                  return <section key={column.key} className="oo-column" data-column={column.key} aria-label={column.title}>
                    <header className="oo-column-head"><h2>{column.title}</h2><span className="oo-count">{list.length}</span><small>{column.hint}</small></header>
                    {list.length ? <ol className="oo-list">{list.map(card)}</ol> : <p className="oo-column-empty">Không có đơn.</p>}
                  </section>;
                })}
              </div>
            </div>
            {money.length > 0 && <section className="oo-column oo-money" aria-label="Cần xử lý tiền">
              <header className="oo-column-head"><h2>Cần xử lý tiền</h2><span className="oo-count">{money.length}</span><small>Xác nhận chuyển khoản hoặc ghi nhận đã hoàn tiền</small></header>
              <ol className="oo-list oo-money-list">{money.map(card)}</ol>
            </section>}
          </>}
      </>}
    </main>
  );

  function columnCount(key: (typeof columns)[number]["key"]) {
    const statuses: readonly string[] = columns.find((column) => column.key === key)!.statuses;
    return active.filter((order) => statuses.includes(order.status)).length;
  }
}

/** Small line icons for this page (stroke follows the text colour). */
function Icon({ name }: { name: "history" | "bell" | "flame" | "bag" | "alert" | "user" | "pin" | "note" | "print" | "cash" }) {
  const paths: Record<typeof name, string> = {
    history: "M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v5l4 2",
    bell: "M5 16l2-3V9a5 5 0 0 1 10 0v4l2 3v1H5z M10 20a2 2 0 0 0 4 0",
    flame: "M12 21c-4 0-7-3-7-7 0-3 2-5 3-7 1 2 2 3 3 3 0-3 1-5 3-7 1 3 5 6 5 11 0 4-3 7-7 7z",
    bag: "M5 8h14l-1 13H6z M9 8V6a3 3 0 0 1 6 0v2",
    alert: "M12 3 2 20h20z M12 10v4 M12 17v.01",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
    pin: "M12 21s-7-6-7-12a7 7 0 0 1 14 0c0 6-7 12-7 12z M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
    note: "M5 3h10l4 4v14H5z M9 12h6 M9 16h4",
    print: "M6 9V3h12v6 M6 18H4v-7h16v7h-2 M7 14h10v7H7z",
    cash: "M2 6h20v12H2z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 9v.01 M18 15v.01",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
