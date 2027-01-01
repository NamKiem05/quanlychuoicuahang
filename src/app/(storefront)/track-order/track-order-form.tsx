"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isOrderLookupBlocked, orderLookupBlockedMessage } from "@/lib/order-lookup";
import { lookupPhone } from "@/lib/phone";
import TrackedOrderCard, { isOrderLive, orderChanged, type TrackedOrder } from "./tracked-order-card";

/** Platform-wide "Tra cứu đơn hàng": one order by its code and the phone used when ordering. */
export default function TrackOrderForm() {
  const supabase = useMemo(() => createClient(), []);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [trackedPhone, setTrackedPhone] = useState("");
  const shouldAutoRefresh = Boolean(order && isOrderLive(order));
  const trackedOrderCode = order?.public_code ?? "";

  useEffect(() => {
    if (!trackedOrderCode || !trackedPhone || !shouldAutoRefresh) return;

    let disposed = false;
    let requestInFlight = false;
    const refreshOrder = async () => {
      if (disposed || requestInFlight || document.visibilityState !== "visible") return;
      requestInFlight = true;
      try {
        const { data, error } = await supabase.rpc("track_guest_order", {
          requested_public_code: trackedOrderCode,
          requested_customer_phone: trackedPhone,
        });
        if (disposed || error || !data) return;

        const refreshedOrder = data as TrackedOrder;
        setOrder((current) => {
          if (!current || current.public_code !== refreshedOrder.public_code) return current;
          return orderChanged(current, refreshedOrder) ? refreshedOrder : current;
        });
      } catch {
        // Keep showing the last successful result and retry on the next interval.
      } finally {
        requestInFlight = false;
      }
    };

    const intervalId = window.setInterval(() => void refreshOrder(), 10_000);
    return () => {
      disposed = true;
      window.clearInterval(intervalId);
    };
  }, [shouldAutoRefresh, supabase, trackedOrderCode, trackedPhone]);

  async function findOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOrder(null);
    setErrorMessage("");
    setTrackedPhone("");
    setIsSearching(true);
    const formData = new FormData(event.currentTarget);
    try {
      const { data, error } = await supabase.rpc("track_guest_order", {
        requested_public_code: String(formData.get("publicCode") ?? "").trim(),
        requested_customer_phone: lookupPhone(String(formData.get("customerPhone") ?? "")),
      });

      if (error || !data) {
        setErrorMessage(isOrderLookupBlocked(error) ? orderLookupBlockedMessage : "Không tìm thấy đơn với mã đơn và số điện thoại này.");
        return;
      }
      setTrackedPhone(lookupPhone(String(formData.get("customerPhone") ?? "")));
      setOrder(data as TrackedOrder);
    } catch {
      setErrorMessage("Không tìm thấy đơn với mã đơn và số điện thoại này.");
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <div className="tracking-content">
      <h1>Tra cứu đơn hàng</h1>
      <p className="tracking-intro">Nhập mã đơn và số điện thoại đã dùng khi đặt món.</p>

      <form className="tracking-form" onSubmit={findOrder}>
        <label>Mã đơn<input name="publicCode" autoComplete="off" autoCapitalize="characters" placeholder="Ví dụ MO-A1B2C3" required /></label>
        <label>Số điện thoại<input name="customerPhone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24} placeholder="Số điện thoại đặt hàng" required /></label>
        <button className="tracking-submit" type="submit" disabled={isSearching}>{isSearching ? "Đang tra cứu…" : "Tra cứu đơn"}<span aria-hidden="true">→</span></button>
        {errorMessage && <p className="order-error" role="alert">{errorMessage}</p>}
      </form>

      {order && (
        <TrackedOrderCard key={order.public_code} order={order} phone={trackedPhone} autoRefresh={shouldAutoRefresh}
          onChange={(update) => setOrder((current) => current ? update(current) : current)} />
      )}
    </div>
  );
}
