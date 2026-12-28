"use client";

import { useEffect, useState } from "react";
import {
  enableOrderPush, isIos, orderPushEvent, orderPushOptedOut, orderPushPromptSnoozed, resumeOrderPush, snoozeOrderPushPrompt,
  type OrderPushEventDetail,
} from "@/lib/push/order-push-client";
import "./pwa-setup.css";

type View = "hidden" | "ask" | "turned-off" | "denied" | "done";

/**
 * Opening the store app (members who take orders): turns new-order pushes back on by itself when this
 * device already allows notifications, otherwise invites the member to allow them with one tap.
 * Browsers only show the permission dialog after a tap, so the first time cannot be fully automatic.
 * A member who turned pushes off in a switch is reminded once the snooze (3 days) has passed.
 */
export default function OrderPushPrompt({ storeId }: { storeId: string }) {
  const [view, setView] = useState<View>("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    resumeOrderPush(storeId).then((state) => {
      if (!active || orderPushPromptSnoozed(storeId)) return;
      if (state === "denied") setView("denied");
      else if (state === "off") setView(orderPushOptedOut(storeId) ? "turned-off" : "ask");
    }).catch(() => undefined);
    // Turned on or off from a switch (bell, account page) while the invite is open.
    function follow(event: Event) {
      const detail = (event as CustomEvent<OrderPushEventDetail>).detail;
      if (detail.storeId !== storeId) return;
      // Only an open invite changes; closing the permission dialog without a choice ("off") keeps it.
      if (detail.state === "on") setView((current) => current === "hidden" ? current : "done");
      else if (detail.state === "denied") setView((current) => current === "hidden" ? current : "denied");
    }
    window.addEventListener(orderPushEvent, follow);
    return () => { active = false; window.removeEventListener(orderPushEvent, follow); };
  }, [storeId]);

  useEffect(() => {
    if (view !== "done") return;
    const timer = window.setTimeout(() => setView("hidden"), 4000);
    return () => window.clearTimeout(timer);
  }, [view]);

  if (view === "hidden") return null;

  function later() {
    setView("hidden");
    snoozeOrderPushPrompt(storeId);
  }

  async function enable() {
    setBusy(true);
    setError("");
    try {
      // The view follows through orderPushEvent ("done", or "denied" when the member blocks).
      await enableOrderPush(storeId);
    } catch {
      setError("Chưa bật được. Hãy thử lại sau ít phút.");
    } finally {
      setBusy(false);
    }
  }

  if (view === "done") {
    return <p className="order-push-prompt is-done" role="status">Đã bật thông báo đơn mới trên máy này.</p>;
  }

  const asking = view === "ask" || view === "turned-off";
  return (
    <aside className={`order-push-prompt${view === "denied" ? " is-denied" : ""}`} aria-label="Thông báo đơn mới">
      <span className="order-push-prompt-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      {view === "ask" && (
        <div>
          <b>Bật thông báo để không lỡ đơn mới</b>
          <p>Máy sẽ báo ngay khi có đơn, kể cả lúc khóa màn hình.</p>
          {error && <p className="order-push-prompt-error" role="alert">{error}</p>}
        </div>
      )}
      {view === "turned-off" && (
        <div>
          <b>Thông báo đơn mới đang tắt trên máy này</b>
          <p>Bật lại để máy báo ngay khi có đơn, kể cả lúc khóa màn hình.</p>
          {error && <p className="order-push-prompt-error" role="alert">{error}</p>}
        </div>
      )}
      {view === "denied" && (
        <div>
          <b>Thông báo đang bị chặn trên máy này</b>
          <p>{isIos()
            ? "Mở Cài đặt › Thông báo › GrowDesk, rồi bật Cho phép thông báo."
            : "Chạm biểu tượng bên trái địa chỉ web (hoặc giữ biểu tượng ứng dụng › Thông tin ứng dụng) › Thông báo › Cho phép, rồi mở lại GrowDesk."}</p>
        </div>
      )}
      <div className="order-push-prompt-actions">
        {asking && <button type="button" className="ui-btn ui-btn-sm ui-btn-primary" disabled={busy} onClick={() => void enable()}>{busy ? "Đang bật…" : view === "turned-off" ? "Bật lại" : "Bật ngay"}</button>}
        <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={later}>Để sau</button>
      </div>
    </aside>
  );
}
