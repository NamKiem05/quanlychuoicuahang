"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ToastVariant } from "@/lib/toast";

const titles: Record<ToastVariant, string> = { success: "Thành công", error: "Chưa thực hiện được", warning: "Cần lưu ý" };

const icons: Record<ToastVariant, string> = {
  success: "M5 12.5l4.2 4.2L19 7",
  error: "M7 7l10 10M17 7L7 17",
  warning: "M12 7v6m0 4h.01",
};

/** How long the leave animation runs before the toast is removed. */
const LEAVE_MS = 180;

/**
 * Page message toast: closes by itself (5 s, 7 s for errors), pauses while hovered or focused,
 * and shows the time left as a thin bar.
 */
export default function Toast({ message, variant = "success" }: { message?: string; variant?: ToastVariant }) {
  const duration = variant === "error" ? 7000 : 5000;
  const [dismissedMessage, setDismissedMessage] = useState<string | null>(null);
  const [leavingMessage, setLeavingMessage] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(duration);

  // A new message gets the full time again.
  useEffect(() => { remaining.current = duration; }, [message, duration]);

  useEffect(() => {
    if (!message || paused || dismissedMessage === message || leavingMessage === message) return;
    const startedAt = Date.now();
    const timeoutId = window.setTimeout(() => setLeavingMessage(message), remaining.current);
    return () => {
      window.clearTimeout(timeoutId);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [message, paused, dismissedMessage, leavingMessage]);

  // After the leave animation, remove the toast.
  useEffect(() => {
    if (!leavingMessage) return;
    const timeoutId = window.setTimeout(() => setDismissedMessage(leavingMessage), LEAVE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [leavingMessage]);

  if (!message || dismissedMessage === message) return null;

  return (
    <div
      className={`toast-notification toast-${variant}${leavingMessage === message ? " is-leaving" : ""}${paused ? " is-paused" : ""}`}
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      style={{ "--toast-duration": `${duration}ms` } as CSSProperties}
    >
      <span className="toast-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d={icons[variant]} /></svg>
      </span>
      <div className="toast-body">
        <strong>{titles[variant]}</strong>
        <p>{message}</p>
      </div>
      <button type="button" className="toast-close" onClick={() => setLeavingMessage(message)} aria-label="Đóng thông báo">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
      <span className="toast-progress" key={message} aria-hidden="true" />
    </div>
  );
}

/**
 * Toast for a form result (useActionState and the like). `result` is the result object itself:
 * each new object shows the toast again, even when the text is the same as last time.
 */
export function ResultToast({ result, message, error = false }: { result: unknown; message?: string | null; error?: boolean }) {
  const [seen, setSeen] = useState(result);
  const [round, setRound] = useState(0);
  if (result !== seen) {
    setSeen(result);
    setRound(round + 1);
  }
  if (!message) return null;
  return <Toast key={round} message={message} variant={error ? "error" : "success"} />;
}
