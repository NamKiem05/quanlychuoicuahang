import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Không tìm thấy trang" };

export default function NotFound() {
  return (
    <main style={{ display: "grid", placeItems: "center", flex: 1, padding: "64px 20px" }}>
      <div className="ui-empty">
        <h1 style={{ fontSize: "var(--ui-font-xl, 1.375rem)", fontWeight: 700, color: "var(--ui-text)" }}>Không tìm thấy trang này</h1>
        <span>Địa chỉ có thể bị gõ nhầm, hoặc cửa hàng đã ngừng hoạt động.</span>
        <Link className="ui-btn ui-btn-primary" href="/">Về trang chủ</Link>
      </div>
    </main>
  );
}
