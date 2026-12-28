"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OrderMenuCategory, OrderMenuDish } from "@/lib/order-menu";
import { CartLines, MenuBrowser, OptionSheet, Sheet, money, useOrderCart } from "@/components/order-menu/order-menu";

export type TakeOrderTable = { id: string; name: string; area: string };
type Sent = { code: string; label: string; count: number; tableId: string | null };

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

/** Staff order screen: pick a table (or takeaway), add dishes, send straight to the kitchen. */
export default function TakeOrderClient({ storeId, acceptsOrders, tables, initialTable, categories, dishes }: {
  storeId: string; acceptsOrders: boolean; tables: TakeOrderTable[]; initialTable: string | null;
  categories: OrderMenuCategory[]; dishes: OrderMenuDish[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const { cart, setCart, dishById, inCart, roomFor, count, total, add, change, items } = useOrderCart(dishes);
  /** Table id, "takeaway", or null while nothing is chosen. */
  const [target, setTarget] = useState<string | null>(initialTable ?? (tables.length ? null : "takeaway"));
  const [picking, setPicking] = useState<OrderMenuDish | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3000); return () => window.clearTimeout(timer); }, [toast]);

  const table = tables.find((entry) => entry.id === target) ?? null;
  const takeaway = target === "takeaway";
  const targetLabel = takeaway ? "Mang về" : table ? table.name : "";

  function addToCart(dish: OrderMenuDish, optionIds: string[], quantity: number) {
    add(dish, optionIds, quantity);
    setToast(`Đã thêm ${quantity} × ${dish.name}`);
  }

  async function send() {
    if (sendingRef.current || cart.length === 0 || !target) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("store_create_staff_order", {
        p_store: storeId, p_table: takeaway ? null : target, p_customer_name: name.trim(),
        p_customer_phone: takeaway ? phone.trim() : null, p_customer_note: note.trim(), p_items: items(),
      });
      if (rpcError || !data?.public_code) { setError(sendError(rpcError?.message ?? "")); return; }
      setSent({ code: String(data.public_code), label: targetLabel, count, tableId: takeaway ? null : target });
      setCart([]);
      setName("");
      setPhone("");
      setNote("");
      setCartOpen(false);
    } catch {
      setError("Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <main className="dine-in-page take-order-page">
      <header className="ui-page-head">
        <div>
          <h1>Gọi món</h1>
          <p className="ui-page-meta">Chọn bàn hoặc Mang về, thêm món rồi gửi. Món vào bếp ngay, không cần xác nhận lại.</p>
        </div>
        <Link className="ui-btn" href="/dashboard/table-orders">Đơn tại bàn</Link>
      </header>

      {!acceptsOrders && <p className="dine-in-notice" role="status">Gói dịch vụ của quán đã hết hạn, nên chưa gọi món được.</p>}

      {sent && <div className="take-order-sent" role="status">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
        <p><b>Đã gửi bếp · {sent.label}</b><small>{sent.count} món · Mã {sent.code}</small></p>
        <div>
          {sent.tableId && <button type="button" className="ui-btn" onClick={() => { setTarget(sent.tableId); setSent(null); }}>Gọi thêm cho {sent.label}</button>}
          <button type="button" className="ui-btn" onClick={() => { setTarget(tables.length ? null : "takeaway"); setSent(null); }}>Đơn khác</button>
        </div>
      </div>}

      <section className="take-order-target" aria-label="Gọi cho">
        <h2>Gọi cho</h2>
        <div className="take-order-targets" role="radiogroup" aria-label="Chọn bàn hoặc mang về">
          <button type="button" role="radio" aria-checked={takeaway} data-kind="takeaway" onClick={() => setTarget("takeaway")}>
            <b>Mang về</b><small>Trả tiền tại quầy</small>
          </button>
          {tables.map((entry) => (
            <button type="button" role="radio" key={entry.id} aria-checked={target === entry.id} onClick={() => setTarget(entry.id)}>
              <b>{entry.name}</b>{entry.area && <small>{entry.area}</small>}
            </button>
          ))}
        </div>
        {tables.length === 0 && <p className="take-order-hint">Quán chưa có bàn. Thêm bàn ở <Link href="/dashboard/tables">Bàn &amp; mã QR</Link> để gọi món tại bàn.</p>}
      </section>

      <MenuBrowser dishes={dishes} categories={categories} disabled={!acceptsOrders} inCart={inCart} roomFor={roomFor}
        anchorId="take-order-menu" onChoose={(dish) => dish.groups.length > 0 ? setPicking(dish) : addToCart(dish, [], 1)} />

      <div className="dine-in-dock take-order-dock">
        {count > 0 && <button type="button" className="dine-in-cart-button" onClick={() => { setError(""); setCartOpen(true); }}>
          <span className="dine-in-cart-count">{count}</span><span>{targetLabel ? `Giỏ · ${targetLabel}` : "Xem giỏ món"}</span><b>{money(total)}</b>
        </button>}
      </div>

      {toast && <p className="dine-in-toast" role="status">{toast}</p>}

      {picking && <OptionSheet dish={picking} room={roomFor(picking)} onClose={() => setPicking(null)}
        onAdd={(optionIds, quantity) => { addToCart(picking, optionIds, quantity); setPicking(null); }} />}

      {cartOpen && <Sheet title={targetLabel ? `Gọi món · ${targetLabel}` : "Giỏ món"} onClose={() => !sending && setCartOpen(false)}>
        {cart.length === 0 ? <p className="dine-in-empty">Giỏ đang trống.</p> : <>
          <CartLines cart={cart} dishById={dishById} roomFor={roomFor} change={change} />
          {!target && <p className="dine-in-error" role="alert">Hãy chọn bàn hoặc Mang về trước khi gửi.</p>}
          <label className="dine-in-field">Tên khách <small>(không bắt buộc)</small>
            <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={takeaway ? "Để gọi khách khi món xong" : "Ví dụ: anh áo xanh"} />
          </label>
          {takeaway && <label className="dine-in-field">Số điện thoại <small>(không bắt buộc)</small>
            <input value={phone} type="tel" inputMode="tel" maxLength={20} onChange={(event) => setPhone(event.target.value)} placeholder="Để gọi khi món xong" autoComplete="off" />
          </label>}
          <label className="dine-in-field">Ghi chú cho bếp<textarea value={note} maxLength={300} rows={2} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: ít cay, không hành" /></label>
          {error && <p className="dine-in-error" role="alert">{error}</p>}
          <div className="dine-in-sheet-total"><span>Tạm tính</span><b>{money(total)}</b></div>
          <button type="button" className="dine-in-primary" disabled={sending || !acceptsOrders || !target} onClick={() => void send()}>
            {sending ? "Đang gửi…" : `Gửi bếp${targetLabel ? ` · ${targetLabel}` : ""}`}
          </button>
          <p className="dine-in-hint">{takeaway ? "Thu tiền tại quầy khi giao món (Đơn hàng Online)." : "Món được thêm vào hóa đơn của bàn, thanh toán ở Đơn tại bàn."}</p>
        </>}
      </Sheet>}
    </main>
  );
}
