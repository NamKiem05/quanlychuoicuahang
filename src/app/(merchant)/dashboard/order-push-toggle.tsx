"use client";

import { useEffect, useId, useState } from "react";
import { disableOrderPush, enableOrderPush, orderPushEvent, orderPushState, type OrderPushEventDetail, type PushState } from "@/lib/push/order-push-client";
import "./pwa-setup.css";

const notes: Record<PushState, string> = {
  on: "Đang bật: máy báo đơn mới kể cả lúc khóa màn hình",
  off: "Đang tắt trên máy này",
  denied: "Thông báo đang bị chặn trong cài đặt máy",
  "ios-install": "Cài GrowDesk ra màn hình chính để dùng",
  unsupported: "Trình duyệt này không nhận được thông báo",
};

/**
 * "Thông báo khi khóa máy" switch (members who take orders): Web Push for new orders on this device.
 * Used in the bell and on the account page; every copy follows the others through orderPushEvent.
 */
export default function OrderPushToggle({ storeId, className = "" }: { storeId: string; className?: string }) {
  const [state, setState] = useState<PushState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const labelId = useId();

  useEffect(() => {
    let active = true;
    orderPushState(storeId).then((next) => { if (active) setState(next); }).catch(() => { if (active) setState("unsupported"); });
    function follow(event: Event) {
      const detail = (event as CustomEvent<OrderPushEventDetail>).detail;
      if (detail.storeId === storeId) setState(detail.state);
    }
    window.addEventListener(orderPushEvent, follow);
    return () => { active = false; window.removeEventListener(orderPushEvent, follow); };
  }, [storeId]);

  async function toggle() {
    const previous = state;
    // The switch moves at once; subscribing (push service, database) finishes behind it.
    setState(previous === "on" ? "off" : "on");
    setBusy(true);
    setError("");
    try {
      if (previous === "on") await disableOrderPush(storeId);
      else await enableOrderPush(storeId);
    } catch {
      setState(previous);
      setError("Chưa đổi được. Hãy thử lại sau ít phút.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return null;
  const on = state === "on";
  const usable = state === "on" || state === "off";

  return (
    <div className={`order-push-switch ${className}`.trim()}>
      <span className="order-push-switch-text">
        <b id={labelId}>Thông báo khi khóa máy</b>
        <small>{busy ? (state === "on" ? "Đang bật…" : "Đang tắt…") : notes[state]}</small>
        {error && <small className="order-push-switch-error" role="alert">{error}</small>}
      </span>
      <button type="button" role="switch" className="order-push-switch-track" aria-checked={on} aria-labelledby={labelId}
        aria-busy={busy} disabled={!usable} onClick={() => { if (!busy) void toggle(); }}>
        <span aria-hidden="true" />
      </button>
    </div>
  );
}
