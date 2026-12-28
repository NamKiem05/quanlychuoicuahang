"use client";

import { useTransition } from "react";
import "./store-unavailable.css";

/** Shown in place of a store page when its data could not be read in time (error.tsx of the store routes). */
export default function StoreUnavailable({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [retrying, startRetry] = useTransition();
  return (
    <main className="store-unavailable" role="alert">
      <h1>Trang cửa hàng đang tải chậm</h1>
      <p>Hệ thống đang bận nên chưa mở được thực đơn. Bạn chờ vài giây rồi thử lại nhé. Các món trong giỏ hàng vẫn được giữ.</p>
      <button type="button" disabled={retrying} onClick={() => startRetry(() => retry())}>{retrying ? "Đang thử lại…" : "Thử lại"}</button>
    </main>
  );
}
