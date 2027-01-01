"use client";

import { useTransition } from "react";
import "./load-error.css";

export type LoadErrorProps = { error: unknown; retry: () => void };

/** Content of the error.tsx files of the store dashboard: what happened, a retry, and the code support can look up in the log. */
export default function LoadError({ error, retry }: LoadErrorProps) {
  const [retrying, startRetry] = useTransition();
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    <section className="load-error" role="alert">
      <h1>Chưa tải được trang này</h1>
      <p>Hệ thống đang bận hoặc kết nối bị gián đoạn. Bạn chờ vài giây rồi thử lại nhé.</p>
      <p>Nếu vừa lưu thay đổi, bạn hãy kiểm tra lại sau khi trang mở được.</p>
      <button type="button" className="ui-btn ui-btn-primary" disabled={retrying} onClick={() => startRetry(() => retry())}>{retrying ? "Đang thử lại…" : "Thử lại"}</button>
      {typeof digest === "string" && digest ? <p className="load-error-code">Vẫn không được? Gửi mã <b>{digest}</b> cho bộ phận hỗ trợ GrowDesk.</p> : null}
    </section>
  );
}
