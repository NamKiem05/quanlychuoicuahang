"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OrderMenuCategory, OrderMenuDish } from "@/lib/order-menu";
import { CartLines, MAX_LINE_QUANTITY, MenuBrowser, OptionSheet, Sheet, money, useOrderCart } from "@/components/order-menu/order-menu";

type Round = {
  public_code: string; status: string; payment_status: string; total_vnd: number; created_at: string;
  items: { name: string; quantity: number; unit_price_vnd: number }[];
};

const statusLabels: Record<string, string> = {
  pending: "Chờ quán xác nhận", confirmed: "Quán đã nhận", preparing: "Đang làm món", ready: "Sắp mang ra",
  completed: "Đã phục vụ", cancelled: "Quán đã hủy", rejected: "Quán đã từ chối",
};

/** Customer page behind a table QR code: menu, cart, "send to the kitchen" and this device's rounds. */
export default function DineInClient({ token, storeName, logoUrl, bannerUrl, address, tableName, tableArea, acceptsOrders, categories, dishes }: {
  token: string; storeName: string; logoUrl: string | null; bannerUrl: string | null; address: string | null; tableName: string; tableArea: string;
  acceptsOrders: boolean; categories: OrderMenuCategory[]; dishes: OrderMenuDish[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const cartKey = `growdesk-dine-in-cart:${token}`;
  const roundsKey = `growdesk-dine-in-orders:${token}`;
  const { cart, setCart, dishById, inCart, roomFor, count: cartCount, total: cartTotal, add, change, items } = useOrderCart(dishes);
  const [picking, setPicking] = useState<OrderMenuDish | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [rounds, setRounds] = useState<Round[]>([]);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const sendingRef = useRef(false);

  // The cart survives a reload on this device (sessionStorage), dropping dishes that left the menu.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(cartKey) ?? "[]") as typeof cart;
      if (Array.isArray(saved)) setCart(saved.filter((line) => dishById.has(line.dishId) && line.quantity >= 1 && line.quantity <= MAX_LINE_QUANTITY));
    } catch { /* A broken saved cart is ignored. */ }
  }, [cartKey, dishById, setCart]);
  useEffect(() => { try { sessionStorage.setItem(cartKey, JSON.stringify(cart)); } catch { /* Private mode. */ } }, [cart, cartKey]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3500); return () => window.clearTimeout(timer); }, [toast]);

  /** Codes of rounds sent from this device in the last 24 hours (the server keeps the same window). */
  const savedCodes = useCallback(() => {
    try {
      const list = JSON.parse(localStorage.getItem(roundsKey) ?? "[]") as { code: string; at: number }[];
      return Array.isArray(list) ? list.filter((entry) => Date.now() - entry.at < 24 * 3600 * 1000).slice(-30) : [];
    } catch { return []; }
  }, [roundsKey]);

  const refreshRounds = useCallback(async () => {
    const codes = savedCodes().map((entry) => entry.code);
    if (!codes.length) { setRounds([]); return; }
    const { data } = await supabase.rpc("track_dine_in_orders", { p_token: token, p_codes: codes });
    if (Array.isArray(data)) setRounds(data as Round[]);
  }, [savedCodes, supabase, token]);

  // Rounds refresh every 15 seconds while the page is visible.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of this device's rounds
    void refreshRounds();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refreshRounds(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshRounds]);

  function addToCart(dish: OrderMenuDish, optionIds: string[], quantity: number) {
    add(dish, optionIds, quantity);
    setToast(`Đã thêm ${quantity} × ${dish.name}`);
  }

  async function send() {
    if (sendingRef.current || cart.length === 0) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("create_dine_in_order", {
        p_token: token, p_customer_name: name.trim(), p_customer_note: note.trim(), p_items: items(),
      });
      if (rpcError || !data?.public_code) {
        const detail = rpcError?.message.toLowerCase() ?? "";
        setError(detail.includes("outside order hours") ? "Quán đang ngoài giờ nhận món. Bạn vui lòng gọi nhân viên."
          : detail.includes("too many pending") ? "Bàn đang có nhiều lần gọi chờ quán xác nhận. Bạn đợi quán xác nhận rồi gọi thêm nhé."
          : detail.includes("out of stock") ? "Một món vừa hết. Hãy bớt hoặc xóa món đó khỏi giỏ rồi gửi lại."
          : detail.includes("product option") || detail.includes("product is unavailable") ? "Thực đơn vừa thay đổi. Hãy xóa món bị đổi khỏi giỏ, chọn lại rồi gửi."
          : detail.includes("table is unavailable") || detail.includes("store is unavailable") || detail.includes("store_plan_expired") || detail.includes("store_monthly_order_limit")
            ? "Quán đang tạm dừng nhận gọi món tại bàn. Bạn vui lòng gọi nhân viên."
            : "Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.");
        return;
      }
      try { localStorage.setItem(roundsKey, JSON.stringify([...savedCodes(), { code: String(data.public_code), at: Date.now() }])); } catch { /* Private mode. */ }
      setCart([]);
      setNote("");
      setCartOpen(false);
      setToast("Đã gửi món. Quán sẽ xác nhận ngay.");
      await refreshRounds();
      setRoundsOpen(true);
    } catch {
      setError("Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const liveRounds = rounds.filter((round) => !["cancelled", "rejected"].includes(round.status));
  const orderedTotal = liveRounds.reduce((sum, round) => sum + Number(round.total_vnd), 0);

  return (
    <main className="dine-in-page">
      <header className="dine-in-topbar">
        <div className="dine-in-brand">
          {logoUrl ? <Image src={logoUrl} alt="" width={36} height={36} unoptimized /> : <span aria-hidden="true">🍽</span>}
          <strong>{storeName}</strong>
        </div>
        <div className="dine-in-table" aria-label={`Bạn đang ngồi ${tableName}`}><span aria-hidden="true">🪑</span><b>{tableName}</b></div>
      </header>

      <section className="dine-in-hero" style={bannerUrl ? { backgroundImage: `linear-gradient(180deg, #1f1a1499, #1f1a14e6), url("${bannerUrl.replace(/"/g, "%22")}")` } : undefined}>
        <span className="dine-in-hero-kicker">Gọi món tại bàn</span>
        <h1>Chào bạn, {tableName}{tableArea ? ` · ${tableArea}` : ""}!</h1>
        <p>{address ? `${storeName} · ${address}` : `Thực đơn của ${storeName}`}</p>
        <ol className="dine-in-steps" aria-label="Cách gọi món">
          <li><b>1</b>Chọn món</li>
          <li><b>2</b>Gửi cho bếp</li>
          <li><b>3</b>Trả tiền tại quầy</li>
        </ol>
      </section>

      {!acceptsOrders && <p className="dine-in-notice" role="status">Quán đang tạm dừng nhận món qua mã QR. Bạn vẫn xem được thực đơn, vui lòng gọi nhân viên để gọi món.</p>}

      <MenuBrowser dishes={dishes} categories={categories} disabled={!acceptsOrders} inCart={inCart} roomFor={roomFor}
        onChoose={(dish) => dish.groups.length > 0 ? setPicking(dish) : addToCart(dish, [], 1)} />

      <div className="dine-in-dock">
        {rounds.length > 0 && <button type="button" className="dine-in-rounds-button" onClick={() => { void refreshRounds(); setRoundsOpen(true); }}>
          <span aria-hidden="true">🧾</span> Món đã gọi <b>{liveRounds.length}</b>
        </button>}
        {cartCount > 0 && <button type="button" className="dine-in-cart-button" onClick={() => setCartOpen(true)}>
          <span className="dine-in-cart-count">{cartCount}</span><span>Xem giỏ món</span><b>{money(cartTotal)}</b>
        </button>}
      </div>

      {toast && <p className="dine-in-toast" role="status">{toast}</p>}

      {picking && <OptionSheet dish={picking} room={roomFor(picking)} onClose={() => setPicking(null)}
        onAdd={(optionIds, quantity) => { addToCart(picking, optionIds, quantity); setPicking(null); }} />}

      {cartOpen && <Sheet title={`Giỏ món · ${tableName}`} onClose={() => !sending && setCartOpen(false)}>
        {cart.length === 0 ? <p className="dine-in-empty">Giỏ đang trống.</p> : <>
          <CartLines cart={cart} dishById={dishById} roomFor={roomFor} change={change} />
          <label className="dine-in-field">Tên của bạn <small>(không bắt buộc)</small><input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Để quán gọi khi mang món" autoComplete="given-name" /></label>
          <label className="dine-in-field">Ghi chú cho bếp<textarea value={note} maxLength={300} rows={2} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: ít cay, không hành" /></label>
          {error && <p className="dine-in-error" role="alert">{error}</p>}
          <div className="dine-in-sheet-total"><span>Tạm tính</span><b>{money(cartTotal)}</b></div>
          <button type="button" className="dine-in-primary" disabled={sending || !acceptsOrders} onClick={() => void send()}>{sending ? "Đang gửi…" : "Gửi món cho bếp"}</button>
          <p className="dine-in-hint">Thanh toán tại quầy khi bạn ra về. Bạn có thể gọi thêm món bất cứ lúc nào.</p>
        </>}
      </Sheet>}

      {roundsOpen && <Sheet title="Món đã gọi" onClose={() => setRoundsOpen(false)}>
        {rounds.length === 0 ? <p className="dine-in-empty">Chưa có lần gọi nào từ điện thoại này.</p> : <>
          <ol className="dine-in-rounds">
            {[...rounds].reverse().map((round, index) => <li key={round.public_code} data-status={round.status}>
              <div className="dine-in-round-head"><b>Lần gọi {rounds.length - index}</b><span className="dine-in-round-status">{statusLabels[round.status] ?? round.status}</span></div>
              <ul>{round.items.map((item, itemIndex) => <li key={itemIndex}><span>{item.quantity} × {item.name}</span><span>{money(item.unit_price_vnd * item.quantity)}</span></li>)}</ul>
              <small>{new Date(round.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · Mã {round.public_code}</small>
            </li>)}
          </ol>
          <div className="dine-in-sheet-total"><span>Tổng đã gọi</span><b>{money(orderedTotal)}</b></div>
          <p className="dine-in-hint">{liveRounds.every((round) => round.payment_status === "paid") && liveRounds.length > 0 ? "Bàn đã thanh toán. Cảm ơn bạn!" : "Thanh toán tại quầy khi bạn ra về."}</p>
        </>}
      </Sheet>}
    </main>
  );
}
