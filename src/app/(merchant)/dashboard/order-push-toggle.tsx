"use client";

import { useEffect, useState } from "react";
import { disableOrderPush, enableOrderPush, orderPushState, type PushState } from "@/lib/push/order-push-client";

/**
 * "Thông báo khi khóa màn hình" in the bell (for members who take orders): Web Push for new orders
 * on this device, which also turns on the in-page browser notifications.
 */
export default function OrderPushToggle({ storeId }: { storeId: string }) {
  const [state, setState] = useState<PushState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    orderPushState(storeId).then((next) => { if (active) setState(next); }).catch(() => { if (active) setState("unsupported"); });
    return () => { active = false; };
  }, [storeId]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      setState(state === "on" ? await disableOrderPush(storeId) : await enableOrderPush(storeId));
    } catch {
      setError("Chưa bật được. Hãy thử lại sau ít phút.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return null;
  if (state === "unsupported") return <span>Trình duyệt này không nhận được thông báo đẩy</span>;
  if (state === "ios-install") return <span>Cài GrowDesk ra màn hình chính để nhận thông báo khi khóa máy</span>;
  if (state === "denied") return <span>Thông báo đang bị chặn trong cài đặt trình duyệt</span>;

  return (
    <>
      <button type="button" className={`order-notification-push${state === "on" ? " on" : ""}`} aria-pressed={state === "on"} disabled={busy} onClick={() => void toggle()}>
        <span aria-hidden="true">{state === "on" ? "📲" : "📵"}</span>
        {busy ? "Đang xử lý…" : state === "on" ? "Báo khi khóa máy: bật" : "Bật báo khi khóa máy"}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
