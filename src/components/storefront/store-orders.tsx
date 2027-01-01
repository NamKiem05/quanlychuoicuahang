"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { lookupPhone } from "@/lib/phone";
import { isOrderLookupBlocked, orderLookupBlockedMessage } from "@/lib/order-lookup";
import {
  readOrderHistorySession, readRememberedOrders, rememberOrder, rememberedOrdersEvent, saveOrderHistorySession,
  type OrderHistorySession,
} from "@/lib/remembered-orders";
import { formatOrderPrice, isOrderLive, orderChanged, orderStatusLabel, type TrackedOrder } from "@/app/(storefront)/track-order/tracked-order-card";
import "@/app/(storefront)/track-order/track-order.css";
import Image from "next/image";
import StoreOrderDetail from "./store-order-detail";
import "./store-orders.css";

type Entry = { order: TrackedOrder; phone: string };
type Step = { kind: "form" } | { kind: "code"; phone: string; email: string; sentAt: number };

const maskPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 6 ? `${digits.slice(0, 4)}***${digits.slice(-3)}` : digits;
};
const resendAfterMs = 60_000;
/**
 * The open order lives in the URL (?don=MO-…), so Back returns to the list and the link can be reloaded.
 * Read straight from location: pushState below announces changes with an event, Back with popstate.
 */
const orderParam = "don";
const orderUrlEvent = "growdesk:order-url";
const subscribeOrderUrl = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  window.addEventListener(orderUrlEvent, onChange);
  return () => { window.removeEventListener("popstate", onChange); window.removeEventListener(orderUrlEvent, onChange); };
};
const readOrderUrl = () => new URLSearchParams(window.location.search).get(orderParam)?.toUpperCase() ?? null;
function setOrderUrl(code: string | null, push: boolean) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set(orderParam, code); else url.searchParams.delete(orderParam);
  window.history[push ? "pushState" : "replaceState"](null, "", url.pathname + url.search + url.hash);
  window.dispatchEvent(new Event(orderUrlEvent));
}

/** Dish pictures on an order card; the rest show as "+N". */
const maxThumbs = 3;

/** POST /api/store-orders. */
async function historyApi(body: Record<string, string>) {
  const response = await fetch("/api/store-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as { error?: string; token?: string; orders?: unknown };
  return { status: response.status, ...data };
}

function readEntries(value: unknown): Entry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => item && typeof item === "object" && typeof item.phone === "string" && item.order && typeof item.order === "object"
    ? [{ phone: item.phone as string, order: item.order as TrackedOrder }] : []);
}

/**
 * The store's "Đơn hàng" page. Every order of the guest at this store:
 *  - placed on this device (remembered in the browser at checkout), shown straight away;
 *  - or, after an emailed 6-digit code proves phone + email, every order with that phone and email
 *    (a 30-day session kept in this browser).
 * Orders still in progress stand out and refresh every 10 seconds; finished ones fold into a list and
 * open read-only. A single order can still be found by its code and phone.
 */
export default function StoreOrders({ storeId, storeSlug, storeName, storePhone, storeAddress, menuHref, onOpenMenu }: {
  storeId: string;
  storeSlug: string;
  storeName: string;
  /** The store's current phone and address, shown as pickup place or delivery origin on an order. */
  storePhone: string | null;
  storeAddress: string | null;
  menuHref: string;
  onOpenMenu?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [orders, setOrders] = useState<Map<string, Entry>>(new Map());
  const [deviceLoaded, setDeviceLoaded] = useState(false);
  const [session, setSession] = useState<OrderHistorySession | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [verifyMessage, setVerifyMessage] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const openCode = useSyncExternalStore(subscribeOrderUrl, readOrderUrl, () => null);
  // True when this page pushed the ?don= entry, so "back" can pop it instead of adding another.
  const pushedOrderRef = useRef(false);
  // Tab chosen by the guest; until then "Lịch sử" opens by itself when nothing is in progress.
  const [tab, setTab] = useState<"new" | "history" | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [isLookingUp, setIsLookingUp] = useState(false);

  const merge = useCallback((entries: Entry[]) => setOrders((current) => {
    const next = new Map(current);
    for (const entry of entries) {
      const existing = next.get(entry.order.public_code);
      if (!existing || orderChanged(existing.order, entry.order)) next.set(entry.order.public_code, entry);
    }
    return next;
  }), []);

  const fetchOrder = useCallback(async (code: string, phone: string) => {
    const { data, error } = await supabase.rpc("track_guest_order", { requested_public_code: code, requested_customer_phone: phone });
    if (isOrderLookupBlocked(error)) throw new Error(orderLookupBlockedMessage);
    // Only this store's orders belong on its page: matched by slug (unique), never by the store name.
    return error || !data || (data as TrackedOrder).store_slug !== storeSlug ? null : data as TrackedOrder;
  }, [storeSlug, supabase]);

  // Orders placed on this device: read after mount, and again after a checkout or a lookup.
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      const remembered = readRememberedOrders(storeId);
      const results = await Promise.all(remembered.map(async ({ code, phone }) => {
        const order = await fetchOrder(code, phone).catch(() => null);
        return order ? { order, phone } : null;
      }));
      if (disposed) return;
      merge(results.filter((entry): entry is Entry => entry !== null));
      setDeviceLoaded(true);
    };
    void load();
    const reload = () => void load();
    window.addEventListener(rememberedOrdersEvent, reload);
    window.addEventListener("storage", reload);
    return () => {
      disposed = true;
      window.removeEventListener(rememberedOrdersEvent, reload);
      window.removeEventListener("storage", reload);
    };
  }, [fetchOrder, merge, storeId]);

  // Orders from an email-verified session saved in this browser.
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      const saved = readOrderHistorySession(storeId);
      const result = saved ? await historyApi({ action: "list", storeSlug, token: saved.token }).catch(() => null) : null;
      if (disposed) return;
      if (saved && result?.status === 401) saveOrderHistorySession(storeId, null);
      else if (saved) {
        // Offline or a server hiccup keeps the session; the orders come back on the next visit.
        setSession(saved);
        if (result?.orders) merge(readEntries(result.orders));
      }
      setSessionLoaded(true);
    };
    void load();
    return () => { disposed = true; };
  }, [merge, storeId, storeSlug]);

  const entries = [...orders.values()].sort((a, b) => b.order.created_at.localeCompare(a.order.created_at));
  const liveKey = entries.filter((entry) => isOrderLive(entry.order)).map((entry) => `${entry.order.public_code}|${entry.phone}`).join(",");
  useEffect(() => {
    if (!liveKey) return;
    let disposed = false;
    let inFlight = false;
    const refresh = async () => {
      if (disposed || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const fresh = await Promise.all(liveKey.split(",").map(async (pair) => {
          const [code, phone] = pair.split("|");
          const order = await fetchOrder(code, phone).catch(() => null);
          return order ? { order, phone } : null;
        }));
        if (!disposed) merge(fresh.filter((entry): entry is Entry => entry !== null));
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [fetchOrder, liveKey, merge]);

  // "Gửi lại mã" countdown.
  useEffect(() => {
    if (step.kind !== "code") return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  const updateOrder = (code: string) => (update: (current: TrackedOrder) => TrackedOrder) =>
    setOrders((current) => {
      const entry = current.get(code);
      if (!entry) return current;
      return new Map(current).set(code, { ...entry, order: update(entry.order) });
    });
  const openOrder = (code: string) => {
    pushedOrderRef.current = true;
    setOrderUrl(code, true);
    window.scrollTo({ top: 0 });
  };
  const closeOrder = () => {
    if (pushedOrderRef.current) { pushedOrderRef.current = false; window.history.back(); } else setOrderUrl(null, false);
  };

  async function sendCode(phone: string, email: string) {
    setVerifyError("");
    setBusy(true);
    try {
      const result = await historyApi({ action: "request", storeSlug, phone, email });
      if (result.status === 429) { setVerifyError("Bạn đã yêu cầu mã nhiều lần. Hãy thử lại sau 15 phút."); return; }
      if (result.status === 400) { setVerifyError("Kiểm tra lại số điện thoại và email."); return; }
      if (result.status !== 200) { setVerifyError("Chưa gửi được mã. Hãy thử lại sau ít phút."); return; }
      setStep({ kind: "code", phone, email, sentAt: Date.now() });
      setVerifyMessage(`Nếu ${storeName} có đơn với số điện thoại và email này, mã 6 số đã được gửi tới ${email}. Hãy kiểm tra cả mục Thư rác.`);
    } catch {
      setVerifyError("Chưa gửi được mã. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    await sendCode(lookupPhone(String(formData.get("phone") ?? "")), String(formData.get("email") ?? "").trim());
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.kind !== "code") return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    setVerifyError("");
    setBusy(true);
    try {
      const result = await historyApi({ action: "verify", storeSlug, phone: step.phone, email: step.email, code });
      if (result.status !== 200 || !result.token) {
        setVerifyError(result.error === "code_expired" ? "Mã đã hết hạn hoặc đã nhập sai quá nhiều lần. Hãy gửi lại mã." : "Mã không đúng. Hãy kiểm tra email và nhập lại.");
        return;
      }
      const next = { token: result.token, label: maskPhone(step.phone) };
      saveOrderHistorySession(storeId, next);
      setSession(next);
      merge(readEntries(result.orders));
      setStep({ kind: "form" });
      setVerifyMessage("");
    } catch {
      setVerifyError("Chưa xác nhận được. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function endSession() {
    if (session) void historyApi({ action: "end", storeSlug, token: session.token }).catch(() => undefined);
    saveOrderHistorySession(storeId, null);
    setSession(null);
    // Keep only the orders this device placed itself.
    const remembered = new Set(readRememberedOrders(storeId).map((item) => item.code));
    setOrders((current) => new Map([...current].filter(([code]) => remembered.has(code))));
  }

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const code = String(formData.get("publicCode") ?? "").trim().toUpperCase();
    const phone = lookupPhone(String(formData.get("customerPhone") ?? ""));
    setLookupError("");
    setIsLookingUp(true);
    try {
      const order = await fetchOrder(code, phone);
      if (!order) {
        setLookupError(`Không tìm thấy đơn của ${storeName} với mã đơn và số điện thoại này.`);
        return;
      }
      rememberOrder(storeId, order.public_code, phone);
      merge([{ order, phone }]);
      openOrder(order.public_code);
      form.reset();
    } catch (error) {
      setLookupError(error instanceof Error && error.message === orderLookupBlockedMessage ? error.message : "Chưa tra cứu được. Hãy thử lại.");
    } finally {
      setIsLookingUp(false);
    }
  }

  const loading = !deviceLoaded || !sessionLoaded;
  const live = entries.filter((entry) => isOrderLive(entry.order));
  const past = entries.filter((entry) => !isOrderLive(entry.order));
  const resendIn = step.kind === "code" ? Math.max(0, Math.ceil((step.sentAt + resendAfterMs - now) / 1000)) : 0;

  /** One order as a card (type + code + date, store, dish pictures, total); tapping opens the details. */
  const renderOrder = ({ order }: Entry) => {
    const isLive = isOrderLive(order);
    const count = order.items.reduce((sum, item) => sum + item.quantity, 0);
    const hidden = order.items.length - maxThumbs;
    return (
      <li key={order.public_code}>
        <button type="button" className={`sf-order-card${isLive ? " is-live" : ""}`} aria-label={`Xem chi tiết đơn ${order.public_code}`} onClick={() => openOrder(order.public_code)}>
          <span className="sf-order-card-head">
            <span><b>{order.fulfillment === "delivery" ? "Giao hàng" : "Tự đến lấy"}</b> #{order.public_code}</span>
            <time dateTime={order.created_at}>{new Date(order.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" })}</time>
          </span>
          <span className="sf-order-card-store">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5z" fill="currentColor" /><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <b>{order.store_name}</b>
          </span>
          <span className="sf-order-card-status" data-status={order.status}>{isLive && <i aria-hidden="true" />}{orderStatusLabel(order)}</span>
          <span className="sf-order-card-body">
            <span className="sf-order-card-items">
              {order.items.slice(0, maxThumbs).map((item) => (
                <span key={item.order_item_id} className="sf-order-card-item">
                  <span className="sf-order-card-thumb">
                    {item.image_url
                      ? <Image src={item.image_url} alt="" fill sizes="96px" unoptimized />
                      : <span aria-hidden="true">{item.name.trim().charAt(0).toUpperCase()}</span>}
                  </span>
                  <span className="sf-order-card-name">{item.name}</span>
                </span>
              ))}
              {hidden > 0 && <span className="sf-order-card-more">+{hidden}</span>}
            </span>
            <span className="sf-order-card-total">
              <b>{formatOrderPrice(order.total_vnd)}</b>
              <span>{count} món<span aria-hidden="true">›</span></span>
            </span>
          </span>
        </button>
      </li>
    );
  };

  const opened = openCode ? orders.get(openCode) : undefined;
  if (opened) {
    return (
      <section className="sf-orders" aria-label={`Chi tiết đơn ${opened.order.public_code}`}>
        <StoreOrderDetail order={opened.order} phone={opened.phone} store={{ name: storeName, phone: storePhone, address: storeAddress }} onBack={closeOrder} onChange={updateOrder(opened.order.public_code)} />
      </section>
    );
  }
  if (openCode && loading) return <section className="sf-orders"><p className="sf-orders-loading" role="status">Đang tải đơn hàng…</p></section>;

  const hasOrders = entries.length > 0;
  // Verifying by email: first thing on the page with no orders yet, under the list otherwise.
  const verifyBox = !session && sessionLoaded ? (
      <div className="sf-orders-verify">
        <div>
          <b>Xem tất cả đơn đã đặt</b>
          <p>{step.kind === "form" ? "Nhập số điện thoại và email bạn dùng khi đặt món. Chúng tôi sẽ gửi mã xác nhận tới email đó." : verifyMessage}</p>
        </div>
        {step.kind === "form" ? (
          <form key="contact" className="tracking-form sf-verify-form" onSubmit={requestCode}>
            <label>Số điện thoại<input name="phone" type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9+\(\) .\-]{9,16}" placeholder="Số điện thoại đặt hàng" required /></label>
            <label>Email<input name="email" type="email" inputMode="email" autoComplete="email" maxLength={254} placeholder="Email đã dùng khi đặt" required /></label>
            <button className="tracking-submit" type="submit" disabled={busy}>{busy ? "Đang gửi…" : "Gửi mã"}<span aria-hidden="true">→</span></button>
          </form>
        ) : (
          <form key="code" className="tracking-form sf-verify-form is-code" onSubmit={verifyCode}>
            <label>Mã 6 số trong email<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="••••••" required autoFocus /></label>
            <button className="tracking-submit" type="submit" disabled={busy}>{busy ? "Đang kiểm tra…" : "Xác nhận"}<span aria-hidden="true">→</span></button>
            <div className="sf-verify-actions">
              <button type="button" disabled={busy || resendIn > 0} onClick={() => void sendCode(step.phone, step.email)}>{resendIn > 0 ? `Gửi lại mã sau ${resendIn} giây` : "Gửi lại mã"}</button>
              <button type="button" onClick={() => { setStep({ kind: "form" }); setVerifyError(""); setVerifyMessage(""); }}>Đổi số điện thoại hoặc email</button>
            </div>
          </form>
        )}
        {verifyError && <p className="order-error" role="alert">{verifyError}</p>}
      </div>
  ) : null;
  const shownTab = tab ?? (live.length === 0 && past.length > 0 ? "history" : "new");
  const shown = shownTab === "new" ? live : past;

  return (
    <section className="sf-orders" aria-labelledby="sf-orders-title">
      {openCode && <p className="order-error" role="alert">Không tìm thấy đơn {openCode} trên thiết bị này. Hãy xác minh số điện thoại hoặc tra bằng mã đơn bên dưới.</p>}
      <div className="sf-orders-head">
        <h2 id="sf-orders-title">Đơn hàng của bạn</h2>
        <p>{session ? `Tất cả đơn của số ${session.label} tại ${storeName}.` : `Các đơn bạn đã đặt tại ${storeName}.`}</p>
      </div>

      {session ? (
        <p className="sf-orders-session"><span aria-hidden="true">✓</span> Đã xác minh số {session.label}<button type="button" onClick={endSession}>Thoát</button></p>
      ) : null}

      {!hasOrders && verifyBox}

      {loading && <p className="sf-orders-loading" role="status">Đang tải đơn hàng…</p>}

      {hasOrders && <>
        <div className="sf-orders-tabs" role="tablist" aria-label="Đơn hàng">
          {([["new", "Đơn mới", live.length], ["history", "Lịch sử", past.length]] as const).map(([key, label, count]) => (
            <button key={key} type="button" role="tab" id={`sf-orders-tab-${key}`} aria-controls="sf-orders-panel" aria-selected={shownTab === key}
              onClick={() => setTab(key)}>{label}{count > 0 && <span>{count}</span>}</button>
          ))}
        </div>
        <div id="sf-orders-panel" role="tabpanel" aria-labelledby={`sf-orders-tab-${shownTab}`}>
          {shown.length > 0
            ? <ul className="sf-orders-list">{shown.map(renderOrder)}</ul>
            : <div className="sf-orders-empty is-tab">
              <b>{shownTab === "new" ? "Không có đơn nào đang xử lý" : "Chưa có đơn nào trong lịch sử"}</b>
              <p>{shownTab === "new" ? "Đơn bạn vừa đặt sẽ hiện ở đây cho tới khi hoàn tất." : "Đơn đã hoàn tất hoặc đã hủy sẽ nằm ở đây."}</p>
              {shownTab === "new" && <a className="primary-button" href={menuHref} onClick={onOpenMenu}>Đặt món <span aria-hidden="true">→</span></a>}
            </div>}
        </div>
        {verifyBox}
      </>}

      {!loading && entries.length === 0 && <div className="sf-orders-empty">
        <b>{session ? "Chưa có đơn nào" : "Chưa có đơn nào trên thiết bị này"}</b>
        <p>{session ? `Số ${session.label} chưa có đơn nào tại ${storeName}.` : "Xác minh số điện thoại ở trên để xem đơn đã đặt trên máy khác."}</p>
        <a className="primary-button" href={menuHref} onClick={onOpenMenu}>Xem thực đơn <span aria-hidden="true">→</span></a>
      </div>}

      <details className="sf-orders-lookup">
        <summary>Có mã đơn? Tra một đơn bằng mã đơn</summary>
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
