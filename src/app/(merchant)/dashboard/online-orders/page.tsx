import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { mustOpenCashShift, ShiftRequiredModal } from "../cash-shift/shift-gate";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import { toastVariantForMessage } from "@/lib/toast";
import { canConfirmOrderBankTransfer } from "@/lib/order-processing";
import { splitItemOptions } from "@/lib/kitchen-ticket";
import { canMoveOrder, canOpenDashboardPath, deliveryHeldByOther, deliversOnly, isStaffRole, managesDeliveries, staffRoleLabels, type OrderActor } from "@/lib/store-permissions";
import { confirmBankTransfer, decideOrderCancellation, updateOrderStatus } from "../actions";
import { dashboardMessages, formatPrice, getStoreMode, requireDashboardPage } from "../data";
import OrderDetailActions, { UnfulfilledCancelForm } from "../orders/order-actions-menu";
import OrderDetailBody from "../orders/order-detail-body";
import { loadOrderDetails, orderColumns, orderStatusLabel, paymentMethodLabels, type OrderRow } from "../orders/order-details-data";
import TableOrdersLive, { ConfirmSubmit, PendingSubmit } from "../table-orders/table-orders-live";
import { accountAvatarUrl } from "@/lib/avatar/url";
import AccountAvatar from "@/components/ui/account-avatar";
import DeliveryAssignDialog, { type DeliveryMember } from "./delivery-assign-dialog";
import DeliveryOfferDialog, { type DeliveryOffer } from "./delivery-offer-dialog";
import RefundCallDialog, { type RefundCall } from "./refund-call-dialog";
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
function nextStep(order: OrderRow, food: boolean, mine: boolean) {
  switch (order.status) {
    case "pending": return { status: "confirmed", label: "Xác nhận" };
    case "confirmed": return { status: "preparing", label: food ? "Bắt đầu làm" : "Chuẩn bị hàng" };
    case "preparing": return { status: "ready", label: food ? "Món đã xong" : "Đóng gói xong" };
    case "ready": return order.fulfillment === "delivery"
      // The chosen carrier leaves with it; counter staff hand an order nobody was chosen for to an outside driver.
      ? { status: "out_for_delivery", label: mine ? "Bắt đầu giao" : food ? "Đã giao cho tài xế" : "Bàn giao vận chuyển" }
      : { status: "completed", label: food ? "Khách đã nhận món" : "Hoàn tất đơn" };
    case "out_for_delivery": return { status: "completed", label: "Giao thành công" };
    default: return null;
  }
}

const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });

/*
 * Online orders still to process (delivery and pickup; dine-in rounds live on /dashboard/table-orders),
 * in three columns by stage, plus finished orders whose transfer is still to confirm. Refunds of
 * cancelled transfers are handled on /dashboard/refunds only (decided 2026-12-27). Every action goes through the same server actions and database checks as before.
 */
export default async function OnlineOrdersPage({ searchParams }: { searchParams: Promise<{ message?: string; detail?: string; refund_call?: string }> }) {
  const [{ supabase, userId, store, membership, permissions }, query] = await Promise.all([requireDashboardPage("/dashboard/online-orders"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const owner = membership.role === "owner";
  // Delivery staff see only delivery orders ready to leave or on the way, and no money tasks.
  const delivery = deliversOnly(permissions);
  const boardColumns = delivery ? columns.filter((column) => column.key === "handover") : columns;
  // Who took a delivery decides who finishes it (migration 202612260002); owners and managers can reassign.
  const actor: OrderActor = { userId, managesDeliveries: managesDeliveries(permissions) };

  // The cash-shift check runs with the board queries; the board is shown only if it passes.
  // Just cancelled or rejected by the store (cancelledOrderRedirect): only an order of this store that the
  // customer paid by transfer and that is not refunded yet opens the call reminder. The id in the URL is
  // only a hint; the query decides.
  const refundCallId = typeof query.refund_call === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query.refund_call) ? query.refund_call : null;
  const [mustOpenShift, modeResult, activeResult, moneyResult, staffResult, refundCallResult] = await Promise.all([
    // Staff who take money see the board only during their own open cash shift.
    mustOpenCashShift({ supabase, storeId: store.id, userId, owner, permissions }),
    getStoreMode(store.id),
    supabase.from("orders").select(orderColumns).eq("store_id", store.id)
      .in("fulfillment", delivery ? ["delivery"] : onlineFulfillments).in("status", delivery ? ["ready", "out_for_delivery"] : activeStatuses)
      .order("created_at").limit(300),
    // Finished orders whose transfer is still unconfirmed.
    supabase.from("orders").select(orderColumns).eq("store_id", store.id)
      .in("fulfillment", onlineFulfillments).eq("payment_method", "bank_transfer")
      .eq("status", "completed").eq("payment_status", "awaiting_payment")
      .order("created_at").limit(100),
    // Names of the members who deliver: shown on orders on their way and in the reassign menu.
    supabase.rpc("store_delivery_staff", { p_store_id: store.id }),
    refundCallId
      ? supabase.from("orders").select("public_code, customer_name, customer_phone, total_vnd").eq("store_id", store.id).eq("id", refundCallId)
        .in("status", ["cancelled", "rejected"]).eq("payment_method", "bank_transfer").eq("payment_status", "paid")
        .is("refunded_at", null).gt("total_vnd", 0).maybeSingle()
      : null,
  ]);
  if (mustOpenShift) return <ShiftRequiredModal page="/dashboard/online-orders" />;
  const food = modeResult === "food";
  // A shipper sees only the deliveries chosen for them; an order left without a carrier goes back to the
  // owner or a manager to choose one.
  const active = ((activeResult.data ?? []) as OrderRow[]).filter((order) => !delivery || order.delivery_assignee_id === userId);
  const deliveryStaff = (staffResult.data ?? []) as { user_id: string; display_name: string; staff_role: string; avatar_path?: string | null; social_picture?: string | null }[];
  // Who still delivers (202612260007): an order is locked to its carrier only while they do. Unknown
  // (the list failed to load) leaves the flag out, so the board offers nothing the database would refuse.
  const deliverers = staffResult.error ? null : new Set(deliveryStaff.map((member) => member.user_id));
  const staffName = (id: string) => deliveryStaff.find((member) => member.user_id === id)?.display_name ?? "Nhân viên";
  // For the carrier dialog: each member who delivers and the deliveries they hold on this board.
  const deliveryMembers: DeliveryMember[] = deliveryStaff.map((member) => ({
    id: member.user_id, name: member.display_name, me: member.user_id === userId,
    avatarUrl: accountAvatarUrl(member.avatar_path, { picture: member.social_picture }),
    role: member.staff_role === "owner" ? "Chủ cửa hàng" : isStaffRole(member.staff_role) ? staffRoleLabels[member.staff_role] : "Nhân viên",
    load: active.filter((order) => order.fulfillment === "delivery" && order.delivery_assignee_id === member.user_id).length,
  }));
  const money = delivery ? [] : (moneyResult.data ?? []) as OrderRow[];
  const details = await loadOrderDetails(supabase, store.id, [...active, ...money]);

  // Deliveries chosen for this member and not answered yet: the oldest opens as a dialog (Hủy / Nhận đơn).
  const offers = active.filter((order) => order.fulfillment === "delivery" && order.delivery_assignee_id === userId && !order.delivery_accepted_at);
  const offer: DeliveryOffer | null = offers[0] ? {
    id: offers[0].id, code: offers[0].public_code, customer: offers[0].customer_name, phone: offers[0].customer_phone,
    address: offers[0].delivery_address, note: offers[0].customer_note, total: formatPrice(Number(offers[0].total_vnd)), waiting: offers.length,
    payment: `${paymentMethodLabels[offers[0].payment_method] ?? offers[0].payment_method}${offers[0].payment_status === "paid" ? " · đã trả" : ""}`,
    items: (details.itemsByOrder.get(offers[0].id) ?? []).map((item) => {
      const { name, options } = splitItemOptions(item.product_name_snapshot);
      return { id: item.id, name, options, quantity: item.quantity };
    }),
  } : null;

  const refundOrder = refundCallResult?.data as { public_code: string; customer_name: string; customer_phone: string | null; total_vnd: number } | null | undefined;
  const refundCall: RefundCall | null = refundOrder ? {
    code: refundOrder.public_code, customer: refundOrder.customer_name, phone: refundOrder.customer_phone,
    total: formatPrice(Number(refundOrder.total_vnd)), canOpenRefunds: canOpenDashboardPath(permissions, "/dashboard/refunds"),
  } : null;

  const loadError = activeResult.error ?? (delivery ? null : moneyResult.error);
  // Phone tabs open on the first group that has orders.
  const firstTab = boardColumns.find((column) => active.some((order) => (column.statuses as readonly string[]).includes(order.status)))?.key ?? boardColumns[0].key;
  const cancellationRequests = active.filter((order) => order.cancellation_request_status === "pending").length;
  const now = new Date().getTime();
  const message = query.message ? dashboardMessages[query.message] : undefined;

  function card(order: OrderRow) {
    const items = details.itemsByOrder.get(order.id) ?? [];
    const cancellationPending = order.cancellation_request_status === "pending";
    const canConfirmTransfer = canConfirmOrderBankTransfer(order);
    // A delivery waiting or on its way has a carrier, chosen by the owner or a manager (202612260003).
    const forDelivery = order.fulfillment === "delivery" && ["ready", "out_for_delivery"].includes(order.status);
    const assignee = forDelivery ? order.delivery_assignee_id : null;
    const held = { ...order, delivery_assignee_delivers: deliverers && order.delivery_assignee_id ? deliverers.has(order.delivery_assignee_id) : undefined };
    // On its way with its carrier: nobody else changes the carrier, finishes or cancels it (202612260007).
    const onWayWithOther = order.status === "out_for_delivery" && deliveryHeldByOther(held, actor);
    const canAssign = forDelivery && actor.managesDeliveries && !onWayWithOther;
    const next = cancellationPending ? null : nextStep(order, food, Boolean(assignee) && assignee === userId);
    // The owner or a manager chooses who leaves with a waiting delivery instead of sending it themselves.
    const choosing = canAssign && order.status === "ready" && assignee !== userId;
    const step = next && !choosing && canMoveOrder(permissions, next.status, held, actor) ? next : null;
    // The carrier who took the delivery calls the customer and opens directions from the card (on the phone: one tap).
    const carrierHere = Boolean(assignee && assignee === userId && order.delivery_accepted_at);
    const callCustomer = carrierHere && Boolean(order.customer_phone);
    // A carrier works from the card (call, directions, next step, failed delivery); the details only show the order.
    const carrierView = delivery || carrierHere;
    const destination = order.delivery_latitude != null && order.delivery_longitude != null
      ? `${order.delivery_latitude},${order.delivery_longitude}` : order.delivery_address;
    const directions = carrierHere && destination
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving` : null;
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
        <span className="oo-tag is-payment" data-method={order.payment_method === "bank_transfer" ? "qr" : order.payment_method.startsWith("cash_") ? "cash" : undefined}>
          {paymentMethodLabels[order.payment_method] ?? order.payment_method}
        </span>
      </div>
      <p className="to-round-guest"><Icon name="user" /> <span><b>{order.customer_name}</b>{order.customer_phone && <> · <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a></>}</span></p>
      {order.fulfillment === "delivery" && order.delivery_address && <p className="to-round-guest"><Icon name="pin" /> <span>{order.delivery_address}</span></p>}
      {/* A carrier sees the dishes in Chi tiết; the card keeps the address, total and actions. */}
      {!carrierView && <ul className="to-items">{items.map((item) => {
        const { name, options } = splitItemOptions(item.product_name_snapshot);
        // "Bún bò Huế × 1": the quantity follows the dish name on the online board.
        return <li key={item.id}><span>{name} <b className="to-item-qty">{item.quantity}</b>{options.length > 0 && <small className="oo-options">{options.join(" · ")}</small>}</span></li>;
      })}</ul>}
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
      {/* The total on its own row (label left, amount right), then every action on one row below. */}
      <p className="oo-total"><span>Tổng</span>
        <span className="oo-paid" data-state={order.payment_status === "paid" ? "paid" : order.payment_status === "awaiting_payment" ? "awaiting" : "unpaid"}>{order.payment_status === "paid" ? "Đã thanh toán" : order.payment_status === "awaiting_payment" ? "Chờ xác nhận" : "Chưa thanh toán"}</span>
        <b>{formatPrice(Number(order.total_vnd))}</b></p>
      <div className="to-round-foot oo-actions">
        {kitchen && <a className="to-icon-button" href={`/dashboard/orders/${order.id}/document?type=kitchen&autoprint=1`} target="_blank" rel="noopener" title="In phiếu bếp" aria-label={`In phiếu bếp ${order.public_code}`}><Icon name="print" /></a>}
        <OrderDetailsModal orderCode={order.public_code} subtitle={`${order.customer_name} · ${createdAt}`} variant="admin" triggerLabel={<><Icon name="list" /><span className="oo-details-text">Chi tiết</span></>} openOnLoad={query.detail === order.id}>
          <OrderDetailBody order={order} details={details} food={food} history={!carrierView} actions={!carrierView && <OrderDetailActions food={food} orderId={order.id} orderCode={order.public_code} status={order.status} fulfillment={order.fulfillment} paymentMethod={order.payment_method} paymentStatus={order.payment_status}
            cancellationPending={cancellationPending} canConfirmTransfer={canConfirmTransfer} canRefund={false} owner={owner} permissions={permissions}
            deliveryAssigneeId={order.delivery_assignee_id} deliveryAssigneeDelivers={held.delivery_assignee_delivers} deliveryAcceptedAt={order.delivery_accepted_at} actor={actor} />} />
        </OrderDetailsModal>
        {canProcess && order.status === "pending" && !cancellationPending && <form action={updateOrderStatus}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value="rejected" />
          <ConfirmSubmit className="to-button is-quiet" message={`Từ chối đơn ${order.public_code}?`}>Từ chối</ConfirmSubmit></form>}
        {canCollect && canConfirmTransfer && <form action={confirmBankTransfer}><input type="hidden" name="order_id" value={order.id} />
          <ConfirmSubmit className="to-button" message={`Đã nhận ${formatPrice(Number(order.total_vnd))} chuyển khoản cho đơn ${order.public_code}?`}>Đã nhận tiền</ConfirmSubmit></form>}
        {step && !carrierHere && <form action={updateOrderStatus}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value={step.status} />
          <PendingSubmit className="to-button is-primary">{step.label}</PendingSubmit></form>}
        {cashForCashier && <small className="oo-hint">Thu ngân thu tiền rồi hoàn tất đơn.</small>}
      </div>
      {/* Last row, who delivers it: the owner or a manager chooses or changes the carrier in a dialog. */}
      {canAssign && !assignee && <DeliveryAssignDialog orderId={order.id} orderCode={order.public_code} assigneeId={null} members={deliveryMembers}
        triggerLabel={<><Icon name="bike" /> Chọn người giao</>} triggerClassName="oo-carrier-pick" />}
      {assignee && <div className="oo-carrier" data-mine={assignee === userId || undefined}>
        <AccountAvatar className="oo-carrier-avatar" initial={staffName(assignee).trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}
          url={deliveryMembers.find((member) => member.id === assignee)?.avatarUrl ?? null} />
        <span className="oo-carrier-field">
          <small>Người giao · <span className="oo-carrier-state" data-state={!order.delivery_accepted_at ? "offered" : order.status === "ready" ? "accepted" : "on-the-way"}>{!order.delivery_accepted_at ? "Chờ nhận đơn" : order.status === "ready" ? "Đã nhận, chưa đi" : "Đang giao"}</span></small>
          <b>{assignee === userId ? "Bạn" : staffName(assignee)}</b>
        </span>
        {canAssign && <DeliveryAssignDialog orderId={order.id} orderCode={order.public_code} assigneeId={assignee} members={deliveryMembers}
          triggerLabel="Đổi" triggerClassName="to-button" />}
      </div>}
      {/* The carrier's own order: calling the customer, directions and the next step, easy to tap. */}
      {carrierHere && (callCustomer || directions || step) && <div className="oo-carrier-actions">
        {callCustomer && <a className="to-button oo-call" href={`tel:${order.customer_phone}`} aria-label={`Gọi khách ${order.customer_name} ${order.customer_phone}`}><Icon name="phone" /> Gọi khách</a>}
        {directions && <a className="to-button oo-map" href={directions} target="_blank" rel="noreferrer" aria-label={`Chỉ đường tới ${order.delivery_address || "vị trí giao"} (mở Google Maps)`}><Icon name="map" /> Chỉ đường</a>}
        {step && <form action={updateOrderStatus}><input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value={step.status} />
          <PendingSubmit className="to-button is-primary">{step.label}</PendingSubmit></form>}
      </div>}
      {/* On the way, only the carrier can report that the delivery failed (202612260007). */}
      {carrierHere && order.status === "out_for_delivery" && <UnfulfilledCancelForm orderCode={order.public_code} delivery carrier
        hidden={<input type="hidden" name="order_id" value={order.id} />} />}
    </li>;
  }

  return (
    <main className="admin-content table-orders-page online-orders-page">
      <TableOrdersLive storeId={store.id} />
      {offer && <DeliveryOfferDialog key={offer.id} offer={offer} />}
      {!offer && refundCall && <RefundCallDialog key={refundCallId} call={refundCall} />}
      <header className="to-header">
        <div>
          <span className="to-kicker">Đặt qua website</span>
          <h1>{delivery ? "Đơn cần giao" : "Đơn hàng Online"}</h1>
        </div>
        {!delivery && <Link className="to-ghost" href="/dashboard/orders"><Icon name="history" /> Lịch sử đơn hàng</Link>}
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {loadError ? <p className="to-alert" role="alert">Chưa tải được đơn hàng online. Hãy tải lại trang.</p> : <>
        {!delivery && <dl className="to-stats oo-stats">
          <div className="to-stat" data-tone={columnCount("new") > 0 ? "warn" : undefined}><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="bell" /></span>Đơn mới</dt><dd>{columnCount("new")}</dd></div>
          <div className="to-stat"><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="flame" /></span>Đang làm</dt><dd>{columnCount("working")}</dd></div>
          <div className="to-stat"><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="bag" /></span>Chờ giao / chờ lấy</dt><dd>{columnCount("handover")}</dd></div>
          <div className="to-stat" data-tone={money.length + cancellationRequests > 0 ? "warn" : undefined}><dt><span className="to-stat-icon" aria-hidden="true"><Icon name="alert" /></span>Yêu cầu hủy · việc về tiền</dt><dd>{cancellationRequests} · {money.length}</dd></div>
        </dl>}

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
                {boardColumns.map((column) => <input key={column.key} className="oo-tab-input sr-only" type="radio" name="oo-tab" id={`oo-tab-${column.key}`} aria-label={column.title} defaultChecked={column.key === firstTab} />)}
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
              <header className="oo-column-head"><h2>Cần xử lý tiền</h2><span className="oo-count">{money.length}</span><small>Đơn đã xong nhưng chưa xác nhận nhận tiền chuyển khoản</small></header>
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
function Icon({ name }: { name: "history" | "bell" | "flame" | "bag" | "alert" | "user" | "pin" | "note" | "print" | "cash" | "bike" | "phone" | "list" | "map" }) {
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
    list: "M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01",
    phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",
    map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z M9 4v14 M15 6v14",
    bike: "M5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M5 15l4-7h5l5 7 M9 8l3 7h2 M14 5h3",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
