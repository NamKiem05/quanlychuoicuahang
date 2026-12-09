"use client";

import { useEffect, useState } from "react";
import { enableOrderPush, isIos, orderPushOptedOut, resumeOrderPush } from "@/lib/push/order-push-client";
import "./pwa-setup.css";

const snoozeDays = 3;
const snoozeKey = (storeId: string) => `growdesk-order-push-snooze:${storeId}`;

function snoozed(storeId: string) {
  try { return Number(localStorage.getItem(snoozeKey(storeId)) ?? 0) > Date.now(); } catch { return false; }
}

type View = "hidden" | "ask" | "denied" | "done";

/**
 * Opening the store app (members who take orders): turns new-order pushes back on by itself when this
 * device already allows notifications, otherwise invites the member to allow them with one tap.
 * Browsers only show the permission dialog after a tap, so the first time cannot be fully automatic.
 * The bell keeps the on/off switch ("Báo khi khóa máy").
 */
export default function OrderPushPrompt({ storeId }: { storeId: string }) {
  const [view, setView] = useState<View>("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    resumeOrderPush(storeId).then((state) => {
      if (!active || snoozed(storeId)) return;
      if (state === "denied") setView("denied");
      // Not after the member turned pushes off here: the bell switch is their choice.
      else if (state === "off" && Notification.permission === "default" && !orderPushOptedOut(storeId)) setView("ask");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [storeId]);

  useEffect(() => {
    if (view !== "done") return;
    const timer = window.setTimeout(() => setView("hidden"), 4000);
    return () => window.clearTimeout(timer);
  }, [view]);

  if (view === "hidden") return null;

  function later() {
    setView("hidden");
    try { localStorage.setItem(snoozeKey(storeId), String(Date.now() + snoozeDays * 86_400_000)); } catch { /* private mode */ }
  }

  async function enable() {
    setBusy(true);
    setError("");
    try {
      const state = await enableOrderPush(storeId);
      if (state === "on") setView("done");
      else if (state === "denied") setView("denied");
    } catch {
      setError("Chưa bật được. Hãy thử lại sau ít phút.");
    } finally {
      setBusy(false);
    }
  }

  if (view === "done") {
    return <p className="order-push-prompt is-done" role="status">Đã bật thông báo đơn mới trên máy này.</p>;
  }

  return (
    <aside className={`order-push-prompt${view === "denied" ? " is-denied" : ""}`} aria-label="Thông báo đơn mới">
      <span className="order-push-prompt-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      {view === "ask" ? (
        <div>
          <b>Bật thông báo để không lỡ đơn mới</b>
          <p>Máy sẽ báo ngay khi có đơn, kể cả lúc khóa màn hình.</p>
          {error && <p className="order-push-prompt-error" role="alert">{error}</p>}
        </div>
      ) : (
        <div>
          <b>Thông báo đang bị chặn trên máy này</b>
          <p>{isIos()
            ? "Mở Cài đặt › Thông báo › GrowDesk, rồi bật Cho phép thông báo."
            : "Chạm biểu tượng bên trái địa chỉ web (hoặc giữ biểu tượng ứng dụng › Thông tin ứng dụng) › Thông báo › Cho phép, rồi mở lại GrowDesk."}</p>
        </div>
      )}
      <div className="order-push-prompt-actions">
        {view === "ask" && <button type="button" className="is-primary" disabled={busy} onClick={() => void enable()}>{busy ? "Đang bật…" : "Bật ngay"}</button>}
        <button type="button" onClick={later}>Để sau</button>
      </div>
    </aside>
  );
}
