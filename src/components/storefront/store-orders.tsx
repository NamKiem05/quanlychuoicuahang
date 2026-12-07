"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { readRememberedOrders, rememberOrder, rememberedOrdersEvent, type RememberedOrder } from "@/lib/remembered-orders";
import TrackedOrderCard, { formatOrderPrice, isOrderLive, orderChanged, orderStatusLabel, type TrackedOrder } from "@/app/(storefront)/track-order/tracked-order-card";
import "@/app/(storefront)/track-order/track-order.css";
import "./store-orders.css";

type Entry = { order: TrackedOrder; phone: string };
type LoadState = "loading" | "ready";

/**
 * The store's "Đơn hàng" page: every order placed at this store from this device (remembered in the
 * browser at checkout), newest first. Orders still in progress stand out and refresh every 10 seconds;
 * finished ones fold into a list and open read-only. Another order is found by its code and phone.
 */
export default function StoreOrders({ storeId, storeName, menuHref, onOpenMenu }: {
  storeId: string;
  storeName: string;
  menuHref: string;
  onOpenMenu?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [remembered, setRemembered] = useState<RememberedOrder[] | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [openCodes, setOpenCodes] = useState<Set<string>>(new Set());
  const [lookupError, setLookupError] = useState("");
  const [isLookingUp, setIsLookingUp] = useState(false);

  // The remembered list lives in this browser only; read it after mount and follow later checkouts.
  useEffect(() => {
    const read = () => setRemembered(readRememberedOrders(storeId));
    read();
    window.addEventListener(rememberedOrdersEvent, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(rememberedOrdersEvent, read);
      window.removeEventListener("storage", read);
    };
  }, [storeId]);

  const fetchOrder = useCallback(async (code: string, phone: string) => {
    const { data, error } = await supabase.rpc("track_guest_order", { requested_public_code: code, requested_customer_phone: phone });
    // Only this store's orders belong on its page.
    return error || !data || (data as TrackedOrder).store_name !== storeName ? null : data as TrackedOrder;
  }, [storeName, supabase]);

  useEffect(() => {
    if (!remembered) return;
    let disposed = false;
    void Promise.all(remembered.map(async ({ code, phone }) => {
      try {
        const order = await fetchOrder(code, phone);
        return order ? { order, phone } : null;
      } catch {
        return null;
      }
    })).then((results) => {
      if (disposed) return;
      setEntries(results.filter((entry): entry is Entry => entry !== null)
        .sort((a, b) => b.order.created_at.localeCompare(a.order.created_at)));
      setLoadState("ready");
    });
    return () => { disposed = true; };
  }, [fetchOrder, remembered]);

  const liveCodes = entries.filter((entry) => isOrderLive(entry.order)).map((entry) => `${entry.order.public_code}|${entry.phone}`).join(",");
  useEffect(() => {
    if (!liveCodes) return;
    let disposed = false;
    let inFlight = false;
    const refresh = async () => {
      if (disposed || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const fresh = await Promise.all(liveCodes.split(",").map(async (pair) => {
          const [code, phone] = pair.split("|");
          return fetchOrder(code, phone).catch(() => null);
        }));
        if (disposed) return;
        setEntries((current) => current.map((entry) => {
          const next = fresh.find((order) => order?.public_code === entry.order.public_code);
          return next && orderChanged(entry.order, next) ? { ...entry, order: next } : entry;
        }));
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [fetchOrder, liveCodes]);

  const updateOrder = (code: string) => (update: (current: TrackedOrder) => TrackedOrder) =>
    setEntries((current) => current.map((entry) => entry.order.public_code === code ? { ...entry, order: update(entry.order) } : entry));
  const toggle = (code: string) => setOpenCodes((current) => {
    const next = new Set(current);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const code = String(formData.get("publicCode") ?? "").trim().toUpperCase();
    const phone = String(formData.get("customerPhone") ?? "").trim();
    setLookupError("");
    setIsLookingUp(true);
    try {
      const order = await fetchOrder(code, phone);
      if (!order) {
        setLookupError(`Không tìm thấy đơn của ${storeName} với mã đơn và số điện thoại này.`);
        return;
      }
      rememberOrder(storeId, order.public_code, phone);
      setOpenCodes((current) => new Set(current).add(order.public_code));
      form.reset();
    } catch {
      setLookupError("Chưa tra cứu được. Hãy thử lại.");
    } finally {
      setIsLookingUp(false);
    }
  }

  const live = entries.filter((entry) => isOrderLive(entry.order));
  const past = entries.filter((entry) => !isOrderLive(entry.order));

  return (
    <section className="sf-orders" aria-labelledby="sf-orders-title">
      <div className="sf-orders-head">
        <h2 id="sf-orders-title">Đơn hàng của bạn</h2>
        <p>Các đơn bạn đã đặt tại {storeName} trên thiết bị này.</p>
      </div>

      {loadState === "loading" && <p className="sf-orders-loading" role="status">Đang tải đơn hàng…</p>}

      {live.length > 0 && <div className="sf-orders-group">
        <h3>Đang xử lý <span>{live.length}</span></h3>
        {live.map(({ order, phone }) => (
          <TrackedOrderCard key={order.public_code} className="sf-order-live" order={order} phone={phone} autoRefresh onChange={updateOrder(order.public_code)}
            heading={<div><h2><i aria-hidden="true" />Mã đơn {order.public_code}</h2><span>{formatOrderPrice(order.total_vnd)} · {order.items.reduce((sum, item) => sum + item.quantity, 0)} món</span></div>} />
        ))}
      </div>}

      {past.length > 0 && <div className="sf-orders-group">
        <h3>Đơn trước đây</h3>
        <ul className="sf-orders-past">
          {past.map(({ order, phone }) => {
            const open = openCodes.has(order.public_code);
            return (
              <li key={order.public_code}>
                <button type="button" className="sf-order-row" aria-expanded={open} aria-controls={`order-${order.public_code}`} onClick={() => toggle(order.public_code)}>
                  <span><b>{order.public_code}</b><small><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}</time> · {formatOrderPrice(order.total_vnd)}</small></span>
                  <span className={`status-badge status-${order.status}`}>{orderStatusLabel(order)}</span>
                  <span className="sf-order-row-toggle">{open ? "Thu gọn" : "Xem chi tiết"}</span>
                </button>
                {open && <div id={`order-${order.public_code}`}>
                  <TrackedOrderCard order={order} phone={phone} onChange={updateOrder(order.public_code)}
                    heading={<div><h2>Chi tiết đơn</h2><span>Mã đơn <b>{order.public_code}</b></span></div>} />
                </div>}
              </li>
            );
          })}
        </ul>
      </div>}

      {loadState === "ready" && entries.length === 0 && <div className="sf-orders-empty">
        <b>Chưa có đơn nào trên thiết bị này</b>
        <p>Đơn bạn đặt tại {storeName} sẽ tự hiện ở đây để bạn theo dõi.</p>
        <a className="primary-button" href={menuHref} onClick={onOpenMenu}>Xem thực đơn <span aria-hidden="true">→</span></a>
      </div>}

      <details className="sf-orders-lookup">
        <summary>Đặt trên máy khác? Tra bằng mã đơn</summary>
        <form className="tracking-form" onSubmit={lookUp}>
          <label>Mã đơn<input name="publicCode" autoComplete="off" autoCapitalize="characters" placeholder="Ví dụ MO-A1B2C3" required /></label>
          <label>Số điện thoại<input name="customerPhone" type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9+\(\) .\-]{9,16}" placeholder="Số điện thoại đặt hàng" required /></label>
          <button className="tracking-submit" type="submit" disabled={isLookingUp}>{isLookingUp ? "Đang tra cứu…" : "Tra cứu đơn"}<span aria-hidden="true">→</span></button>
          {lookupError && <p className="order-error" role="alert">{lookupError}</p>}
        </form>
      </details>
    </section>
  );
}
