"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { tableTransferNote } from "@/lib/table-transfer";
import type { OrderMenuCategory, OrderMenuDish } from "@/lib/order-menu";
import { CartLines, MenuBrowser, OptionSheet, Sheet, money, useOrderCart } from "@/components/order-menu/order-menu";
import { requestTableTransfer, type TableTransferRequest } from "../actions";
import TransferDialog, { type StoreBank, type TransferProgress } from "../table-orders/transfer-dialog";
import CashDialog from "./cash-dialog";

export type TakeOrderTable = { id: string; name: string; area: string };
/** A round a table ordered earlier and has not paid. `pending` = sent by the guest's phone, not confirmed yet. */
export type TableRound = { id: string; tableId: string; pending: boolean; total: number; items: { name: string; quantity: number }[] };
type Method = "cash" | "bank_transfer";
/** What is being paid: the unpaid rounds of a table, or one takeaway order. */
type Bill = { tableId: string | null; orderIds: string[]; total: number };
type Takeaway = { id: string; code: string; total: number; count: number };
type Notice = { title: string; detail: string; orderId?: string };

/** Error text for store_create_staff_order / create_guest_order failures. */
function sendError(message: string) {
  const detail = message.toLowerCase();
  if (detail.includes("not authorized")) return "Tài khoản của bạn không có quyền gọi món.";
  if (detail.includes("outside order hours")) return "Quán đang ngoài giờ nhận đơn (Cấu hình cửa hàng › Giờ nhận đơn).";
  if (detail.includes("out of stock")) return "Một món vừa hết. Hãy bớt hoặc xóa món đó rồi gửi lại.";
  if (detail.includes("sold out")) return "Một món đang được báo hết món. Hãy xóa món đó rồi gửi lại.";
  if (detail.includes("product option") || detail.includes("product is unavailable")) return "Thực đơn vừa thay đổi. Hãy xóa món bị đổi, chọn lại rồi gửi.";
  if (detail.includes("table is unavailable")) return "Bàn này vừa bị tắt hoặc xóa. Hãy chọn bàn khác.";
  if (detail.includes("invalid customer phone")) return "Số điện thoại chưa đúng. Hãy sửa hoặc để trống.";
  if (detail.includes("store_plan_expired") || detail.includes("store_monthly_order_limit")) return "Gói dịch vụ của quán đã hết hạn hoặc hết lượt đơn trong tháng.";
  if (detail.includes("store is unavailable")) return "Quán đang tắt nhận đơn. Hãy bật lại “Nhận đơn” rồi gửi.";
  return "Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.";
}

/** Error text for the collecting functions; the dishes are already in the kitchen by then. */
function payError(message: string) {
  const detail = message.toLowerCase();
  if (detail.includes("not authorized")) return "Tài khoản của bạn không có quyền thu tiền.";
  if (detail.includes("cash shift required")) return "Bạn cần mở ca trước khi thu tiền.";
  if (detail.includes("unconfirmed")) return "Bàn còn lần gọi món chưa xác nhận. Xử lý ở Đơn tại bàn rồi thu tiền.";
  if (detail.includes("changed") || detail.includes("closed") || detail.includes("not found")) return "Hóa đơn vừa thay đổi nên chưa thu tiền. Kiểm tra lại rồi thu.";
  return "Chưa ghi nhận được tiền. Món đã gửi bếp; hãy thử thu tiền lại.";
}

/** Staff order screen: menu on the left; table or takeaway, dishes and payment on the right. */
export default function TakeOrderClient({ storeId, acceptsOrders, tables, rounds, initialTable, categories, dishes, collect }: {
  storeId: string; acceptsOrders: boolean; tables: TakeOrderTable[];
  /** Null when the open bills could not be read: no money is taken on a bill that may be incomplete. */
  rounds: TableRound[] | null;
  initialTable: string | null; categories: OrderMenuCategory[]; dishes: OrderMenuDish[];
  /** Null for members who do not take money. */
  collect: { needsShift: boolean; bank: StoreBank | null; owner: boolean } | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const { cart, setCart, dishById, inCart, roomFor, count, total, add, change, items } = useOrderCart(dishes);
  /** Table id, "takeaway", or null while nothing is chosen. */
  const [target, setTarget] = useState<string | null>(initialTable ?? (tables.length ? null : "takeaway"));
  const [picking, setPicking] = useState<OrderMenuDish | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The takeaway just sent and not paid yet. */
  const [unpaidTakeaway, setUnpaidTakeaway] = useState<Takeaway | null>(null);
  /** The amount told to the guest, kept while the dialog is open. */
  const [cash, setCash] = useState<{ due: number; sendsFirst: boolean } | null>(null);
  /** Rounds paid here, hidden until the page has the new bills. */
  const [settled, setSettled] = useState<string[]>([]);
  const [transfer, setTransfer] = useState<{ bill: Bill; note: string } | null>(null);
  const busyRef = useRef(false);

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3000); return () => window.clearTimeout(timer); }, [toast]);

  const takeaway = target === "takeaway";
  const table = tables.find((entry) => entry.id === target) ?? null;
  const label = takeaway ? "Mang về" : table?.name ?? "";
  const unpaidRounds = rounds?.filter((round) => !settled.includes(round.id));
  const busyTables = new Set(unpaidRounds?.map((round) => round.tableId));
  const openRounds = table ? unpaidRounds?.filter((round) => round.tableId === table.id) ?? [] : [];
  const waiting = openRounds.some((round) => round.pending);
  const ordered = [...openRounds.flatMap((round) => round.items)
    .reduce((sum, item) => sum.set(item.name, (sum.get(item.name) ?? 0) + item.quantity), new Map<string, number>())];
  const openTotal = openRounds.reduce((sum, round) => sum + round.total, 0);
  const sentTakeaway = takeaway && count === 0 ? unpaidTakeaway : null;
  const due = total + openTotal + (sentTakeaway?.total ?? 0);
  const canCharge = Boolean(collect && !collect.needsShift && target && due > 0 && !waiting && (rounds !== null || takeaway) && (count === 0 || acceptsOrders));

  function choose(next: string | null) {
    setTarget(next);
    setError("");
    setNotice(null);
    setUnpaidTakeaway(null);
  }

  function addToCart(dish: OrderMenuDish, optionIds: string[], quantity: number) {
    add(dish, optionIds, quantity);
    setNotice(null);
    setError("");
    setToast(`Đã thêm ${quantity} × ${dish.name}`);
  }

  /** One action at a time: a second press while the first is on its way does nothing. */
  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try { await action(); } catch { setError("Mất kết nối. Tải lại trang để xem đơn đã được ghi nhận chưa rồi thử lại."); } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** Sends the cart to the kitchen. Returns the new order, or null with the error shown. */
  async function sendCart(): Promise<Takeaway | null> {
    const { data, error: rpcError } = await supabase.rpc("store_create_staff_order", {
      p_store: storeId, p_table: takeaway ? null : target, p_customer_name: name.trim(),
      p_customer_phone: takeaway ? phone.trim() : null, p_customer_note: note.trim(), p_items: items(),
    });
    if (rpcError || !data?.public_code) { setError(sendError(rpcError?.message ?? "")); return null; }
    const code = String(data.public_code), sentCount = count, sentTotal = total;
    setCart([]);
    setName("");
    setPhone("");
    setNote("");
    const { data: saved } = await supabase.from("orders").select("id, total_vnd").eq("store_id", storeId).eq("public_code", code).maybeSingle();
    const order = { id: saved?.id ?? "", code, total: saved ? Number(saved.total_vnd) : sentTotal, count: sentCount };
    if (takeaway && saved && collect) setUnpaidTakeaway(order);
    router.refresh();
    return order;
  }

  /**
   * The bill to pay as the database has it now, after sending the cart. Null (with the reason shown)
   * when it is not the amount the guest was told: prices or rounds changed meanwhile.
   */
  async function prepareBill(): Promise<Bill | null> {
    const expected = due;
    const sent = count > 0 ? await sendCart() : null;
    if (count > 0 && !sent) return null;
    let bill: Bill;
    if (takeaway) {
      const order = sent ?? sentTakeaway;
      if (!order?.id) { setError("Món đã gửi bếp nhưng chưa đọc được đơn. Thu tiền ở Đơn hàng Online."); return null; }
      bill = { tableId: null, orderIds: [order.id], total: order.total };
    } else {
      const { data, error: readError } = await supabase.from("orders").select("id, status, total_vnd").eq("store_id", storeId).eq("table_id", target!)
        .eq("fulfillment", "dine_in").neq("payment_status", "paid").not("status", "in", "(cancelled,rejected)");
      if (readError || !data) { setError("Chưa đọc được hóa đơn bàn nên chưa thu tiền. Hãy thử lại."); return null; }
      if (data.some((round) => round.status === "pending")) { router.refresh(); setError(payError("unconfirmed")); return null; }
      bill = { tableId: target, orderIds: data.map((round) => round.id), total: data.reduce((sum, round) => sum + Number(round.total_vnd), 0) };
    }
    if (bill.total !== expected || bill.orderIds.length === 0) {
      router.refresh();
      setError(`Tổng tiền vừa đổi thành ${money(bill.total)} nên chưa thu tiền. Kiểm tra lại với khách rồi bấm thu.`);
      return null;
    }
    return bill;
  }

  async function settle(bill: Bill, paidWith: Method) {
    const { error: rpcError } = bill.tableId
      ? await supabase.rpc("store_settle_table_bill_paid_with", { p_store_id: storeId, p_table_id: bill.tableId, p_order_ids: bill.orderIds, p_counter_method: paidWith })
      : await supabase.rpc("store_collect_staff_takeaway", { p_store: storeId, p_order: bill.orderIds[0], p_method: paidWith });
    if (rpcError) { setError(payError(rpcError.message)); router.refresh(); return false; }
    return true;
  }

  function finish(bill: Bill, detail: string) {
    setNotice({ title: `Đã thu ${money(bill.total)}, ${label}`, detail, orderId: bill.tableId ? undefined : bill.orderIds[0] });
    setUnpaidTakeaway(null);
    setCash(null);
    setTransfer(null);
    setSettled((current) => [...current, ...bill.orderIds]);
    setPanelOpen(false);
    setError("");
    router.refresh();
  }

  const send = () => run(async () => {
    const order = await sendCart();
    if (order) setNotice({ title: `Đã gửi bếp, ${label}`, detail: `${order.count} món, mã ${order.code}` });
    if (order && !collect) setPanelOpen(false);
  });
  const charge = () => {
    if (method === "cash") { setError(""); setCash({ due, sendsFirst: count > 0 }); return; }
    void run(async () => {
      const bill = await prepareBill();
      if (bill) { setNotice(null); setTransfer({ bill, note: tableTransferNote(takeaway ? "Mang ve" : label, new Date()) }); }
    });
  };
  const payCash = (received: number) => run(async () => {
    const bill = await prepareBill();
    if (!bill) { setCash(null); return; }
    if (await settle(bill, "cash")) finish(bill, received > bill.total ? `Tiền mặt. Thối lại khách ${money(received - bill.total)}.` : "Tiền mặt, khách đưa đủ.");
    else setCash(null);
  });

  async function requestQr(bill: Bill): Promise<TableTransferRequest> {
    if (bill.tableId) {
      const values = new FormData();
      values.set("__active_store_id", storeId);
      values.set("table_id", bill.tableId);
      for (const id of bill.orderIds) values.append("order_ids", id);
      return requestTableTransfer(values);
    }
    const { data, error: rpcError } = await supabase.rpc("store_request_staff_takeaway_transfer", { p_store: storeId, p_order: bill.orderIds[0] });
    if (rpcError) return { ok: false, reason: rpcError.message.includes("sepay not connected") ? "sepay-off" : rpcError.message.includes("cash shift required") ? "cash-shift-required" : rpcError.message.includes("changed") ? "changed" : "failed" };
    return { ok: true, requestId: bill.orderIds[0], reference: String(data.payment_reference), amount: Number(data.amount_vnd) };
  }
  async function qrProgress(bill: Bill, requestId: string): Promise<TransferProgress | null> {
    if (bill.tableId) {
      const { data } = await supabase.rpc("store_table_bill_transfer_status", { p_store_id: storeId, p_request_id: requestId });
      return data as TransferProgress | null;
    }
    const { data } = await supabase.from("orders").select("payment_status").eq("store_id", storeId).eq("id", requestId).maybeSingle();
    return data && { status: data.payment_status === "paid" ? "paid" : "open", received_vnd: null, review_reason: null };
  }

  /** The order and its payment: the right column, or a sheet on a narrow screen. */
  const panel = (place: string) => <>
    <div className="take-panel-target">
      <div className="ui-segmented" role="group" aria-label="Gọi cho">
        <button type="button" aria-pressed={takeaway} disabled={busy} onClick={() => choose("takeaway")}>Mang về</button>
        <button type="button" aria-pressed={!takeaway} disabled={busy || tables.length === 0} onClick={() => { if (takeaway) choose(null); }}>Tại bàn</button>
      </div>
      {!takeaway && <select className="ui-select" value={table?.id ?? ""} disabled={busy} aria-label="Chọn bàn" onChange={(event) => choose(event.target.value || null)}>
        <option value="">Chọn bàn</option>
        {[...new Set(tables.map((entry) => entry.area))].map((area) => {
          const options = tables.filter((entry) => entry.area === area).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{busyTables.has(entry.id) ? " (đang có khách)" : ""}</option>);
          return area ? <optgroup key={area} label={area}>{options}</optgroup> : options;
        })}
      </select>}
      {tables.length === 0 && <p className="take-order-hint">Quán chưa có bàn. Thêm ở <Link href="/dashboard/tables">Bàn &amp; mã QR</Link>.</p>}
    </div>

    <div className="take-panel-lines">
      {notice && <div className="take-panel-notice" role="status">
        <b>{notice.title}</b><span>{notice.detail}</span>
        {notice.orderId && <a className="ui-link" href={`/dashboard/orders/${notice.orderId}/document?type=invoice`} target="_blank" rel="noopener">In hóa đơn</a>}
      </div>}
      {cart.length > 0 && <section aria-label="Món đang chọn">
        <h2>Món đang chọn <small>{count} món</small><button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => setCart([])}>Xóa hết</button></h2>
        <CartLines cart={cart} dishById={dishById} roomFor={roomFor} change={change} />
        <details className="take-panel-more">
          <summary>Tên khách, ghi chú cho bếp</summary>
          <label className="ui-field">Tên khách
            <input className="ui-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={takeaway ? "Để gọi khách khi món xong" : "Ví dụ: anh áo xanh"} />
          </label>
          {takeaway && <label className="ui-field">Số điện thoại
            <input className="ui-input" value={phone} type="tel" inputMode="tel" maxLength={20} onChange={(event) => setPhone(event.target.value)} placeholder="Để gọi khi món xong" autoComplete="off" />
          </label>}
          <label className="ui-field">Ghi chú cho bếp<textarea className="ui-textarea" value={note} maxLength={300} rows={2} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: ít cay, không hành" /></label>
        </details>
      </section>}
      {(ordered.length > 0 || sentTakeaway) && <section aria-label="Đã gửi bếp, chưa thu tiền">
        <h2>Đã gửi bếp <small>{sentTakeaway ? sentTakeaway.code : `${openRounds.length} lần gọi`}</small></h2>
        {sentTakeaway ? <p className="take-panel-sent"><span>{sentTakeaway.count} món</span><b>{money(sentTakeaway.total)}</b></p>
          : <>
            <ul className="take-panel-ordered">{ordered.map(([dish, quantity]) => <li key={dish}><span>{dish}</span><b>{quantity}</b></li>)}</ul>
            <p className="take-panel-sent"><span>Cộng</span><b>{money(openTotal)}</b></p>
          </>}
      </section>}
      {cart.length === 0 && ordered.length === 0 && !sentTakeaway && !notice && <div className="take-panel-empty"><b>Chưa chọn món</b><span>Bấm vào món trong thực đơn để thêm vào đây.</span></div>}
    </div>

    <div className="take-panel-foot">
      {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
      {count > 0 && !target && <p className="take-order-hint">Chọn bàn hoặc Mang về trước khi gửi.</p>}
      {waiting && collect && <p className="take-order-hint">Bàn còn lần gọi món chờ xác nhận. <Link href="/dashboard/table-orders">Xử lý ở Đơn tại bàn</Link> rồi thu tiền.</p>}
      {rounds === null && <p className="take-order-hint">Chưa tải được hóa đơn các bàn. Tải lại trang để thu tiền.</p>}
      {collect && (collect.needsShift
        ? <p className="take-order-hint"><Link href="/dashboard/cash-shift">Mở ca</Link> để thu tiền tại đây. Bạn vẫn gửi bếp được.</p>
        : <fieldset className="to-pay-method" disabled={!canCharge || busy}>
            <legend>Khách trả bằng</legend>
            <label><input type="radio" name={`${place}-method`} checked={method === "cash"} onChange={() => setMethod("cash")} />Tiền mặt</label>
            <label><input type="radio" name={`${place}-method`} checked={method === "bank_transfer"} onChange={() => setMethod("bank_transfer")} />Chuyển khoản</label>
          </fieldset>)}
      <p className="take-panel-total"><span>Tổng cộng</span><b>{money(due)}</b></p>
      <div className="take-panel-actions" data-single={!collect || collect.needsShift || undefined}>
        <button type="button" className={collect && !collect.needsShift ? "ui-btn" : "ui-btn ui-btn-primary"} disabled={busy || count === 0 || !target || !acceptsOrders} onClick={() => void send()}>{busy && !cash ? "Đang xử lý…" : "Gửi bếp"}</button>
        {collect && !collect.needsShift && <button type="button" className="ui-btn ui-btn-primary" disabled={busy || !canCharge} onClick={charge}>{count > 0 ? "Gửi bếp và thu tiền" : "Thu tiền"}</button>}
      </div>
      {!collect && <p className="take-order-hint">Thu ngân hoặc quản lý thu tiền đơn này.</p>}
      {collect && table && openRounds.length > 0 && <p className="take-order-hint">Khách có mã giảm giá? <Link href="/dashboard/table-orders">Thu ở Đơn tại bàn</Link>.</p>}
    </div>
  </>;

  return (
    <main className="dine-in-page take-order-page">
      <div className="take-order-layout">
        <div className="take-order-menu">
          <header className="ui-page-head">
            <div>
              <h1>Gọi món</h1>
              <p className="ui-page-meta">Chọn món bên trái, kiểm tra đơn rồi gửi bếp{collect ? " và thu tiền" : ""}. Món vào bếp ngay, không cần xác nhận lại.</p>
            </div>
            <Link className="ui-btn" href="/dashboard/table-orders">Đơn tại bàn</Link>
          </header>

          {!acceptsOrders && <p className="dine-in-notice" role="status">Gói dịch vụ của quán đã hết hạn, nên chưa gọi món được.</p>}
          <MenuBrowser dishes={dishes} categories={categories} disabled={!acceptsOrders || busy} inCart={inCart} roomFor={roomFor}
            anchorId="take-order-menu" onChoose={(dish) => dish.groups.length > 0 ? setPicking(dish) : addToCart(dish, [], 1)} />
        </div>
        <aside className="take-panel" aria-label="Đơn đang gọi">{panel("side")}</aside>
      </div>

      <div className="dine-in-dock take-order-dock">
        <button type="button" className="dine-in-cart-button" onClick={() => setPanelOpen(true)}>
          <span className="dine-in-cart-count">{count}</span><span>{label ? `Đơn ${label}` : "Chọn bàn, xem đơn"}</span><b>{money(due)}</b>
        </button>
      </div>

      {toast && <p className="dine-in-toast" role="status">{toast}</p>}

      {picking && <OptionSheet dish={picking} room={roomFor(picking)} onClose={() => setPicking(null)}
        onAdd={(optionIds, quantity) => { addToCart(picking, optionIds, quantity); setPicking(null); }} />}

      {panelOpen && <Sheet title="Đơn đang gọi" onClose={() => { if (!busy) setPanelOpen(false); }}><div className="take-panel-sheet">{panel("sheet")}</div></Sheet>}

      {cash && <CashDialog label={label} due={cash.due} busy={busy} sendsFirst={cash.sendsFirst} onConfirm={(received) => void payCash(received)} onClose={() => setCash(null)} />}
      {transfer && <TransferDialog id="take-order-qr" label={label} bank={collect?.bank ?? null} owner={collect?.owner ?? false} amount={transfer.bill.total} note={transfer.note}
        doneText="SePay đã báo tiền vào tài khoản. Đơn được ghi nhận là chuyển khoản."
        request={() => requestQr(transfer.bill)} progress={(id) => qrProgress(transfer.bill, id)}
        confirm={({ label: text, quiet }) => <button type="button" className={quiet ? "ui-btn" : "ui-btn ui-btn-primary"} disabled={busy} aria-busy={busy}
          onClick={() => void run(async () => { if (await settle(transfer.bill, "bank_transfer")) finish(transfer.bill, "Chuyển khoản."); else setTransfer(null); })}>{busy ? "Đang xử lý…" : text}</button>}
        onClose={(paid) => { if (paid) finish(transfer.bill, "Chuyển khoản, SePay đã xác nhận."); else setTransfer(null); }} />}
    </main>
  );
}
