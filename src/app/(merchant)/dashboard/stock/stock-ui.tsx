import Link from "next/link";
import type { ReactNode } from "react";
import { formatQuantity, stockLevel, stockLevelLabels } from "@/lib/inventory";
import PageGuideButton from "../page-guide";
import "../finance/finance.css";
import "./stock.css";

export { Money, Pager } from "../finance/finance-ui";

const tabs = [
  { href: "/dashboard/stock", label: "Tổng quan" },
  { href: "/dashboard/stock/ingredients", label: "Nguyên liệu" },
  { href: "/dashboard/stock/receipts", label: "Nhập kho" },
  { href: "/dashboard/stock/issues", label: "Xuất kho" },
  { href: "/dashboard/stock/transfers", label: "Điều chuyển" },
  { href: "/dashboard/stock/counts", label: "Kiểm kê" },
  { href: "/dashboard/stock/recipes", label: "Công thức" },
  { href: "/dashboard/stock/sales", label: "Bán hàng" },
  { href: "/dashboard/stock/suppliers", label: "Nhà cung cấp" },
  { href: "/dashboard/stock/history", label: "Lịch sử kho" },
  { href: "/dashboard/stock/warehouses", label: "Các kho" },
] as const;
export type StockTab = (typeof tabs)[number]["href"];

/** Page heading with the stock tabs. */
export function StockHeader({ title, description, active, actions, back }: {
  title: string; description: string; active: StockTab; actions?: ReactNode; back?: { href: string; label: string };
}) {
  return (
    <>
      <header className="fi-head">
        <div>
          <div className="fi-kicker-row">
            {back ? <Link className="st-back" href={back.href}>← {back.label}</Link> : <span className="fi-kicker">Kho nguyên liệu</span>}
            <PageGuideButton page={active} />
          </div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {actions && <div className="fi-head-actions">{actions}</div>}
      </header>
      <nav className="fi-tabs" aria-label="Kho nguyên liệu">
        {tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab.href === active ? "page" : undefined}>{tab.label}</Link>)}
      </nav>
    </>
  );
}

/** A page that has nothing else to show (no permission, retail store, database problem). */
export function StockNotice({ title, text }: { title: string; text: string }) {
  return (
    <main className="admin-content fi-page">
      <div className="fi-blocked" role="alert"><b>{title}</b><p>{text}</p><Link href="/dashboard">← Về tổng quan</Link></div>
    </main>
  );
}

/** The page shell with an error under the heading. */
export function StockError({ header, text }: { header: ReactNode; text: string }) {
  return <main className="admin-content fi-page">{header}<p className="admin-error" role="alert">{text}</p></main>;
}

/** "1.250,5 g" */
export function Qty({ value, unit, signed }: { value: number; unit: string; signed?: boolean }) {
  const text = `${signed && value > 0 ? "+" : ""}${formatQuantity(value)} ${unit}`;
  return <span className={signed && value < 0 ? "st-qty is-out" : "st-qty"}>{text}</span>;
}

/** Stock level as a word with a mark (never colour alone). */
export function LevelBadge({ qty, minStock }: { qty: number; minStock: number }) {
  const level = stockLevel(qty, minStock);
  return <span className={`st-level is-${level}`}><span aria-hidden="true">{level === "ok" ? "●" : level === "low" ? "▲" : level === "negative" ? "▼" : "■"}</span>{stockLevelLabels[level]}</span>;
}

/** A thumbnail of the ingredient picture, or its first letter. */
export function Thumb({ url, name }: { url: string | null | undefined; name: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- signed private-bucket links, not optimisable by next/image
  return url ? <img className="st-thumb" src={url} alt="" loading="lazy" /> : <span className="st-thumb" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>;
}

export const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
export const formatDay = (day: string | null | undefined) => day ? dateFormat.format(new Date(`${day}T00:00:00Z`)) : "—";
export const formatTime = (at: string | null | undefined) => at
  ? new Date(at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }) : "—";

/** Shared toast texts after a redirect (?message=). */
export const stockMessages: Record<string, { text: string; tone: "success" | "error" }> = {
  saved: { text: "Đã lưu.", tone: "success" },
  created: { text: "Đã tạo.", tone: "success" },
  confirmed: { text: "Đã xác nhận. Tồn kho đã được cập nhật.", tone: "success" },
  cancelled: { text: "Đã hủy phiếu nháp.", tone: "success" },
  deactivated: { text: "Đã ngừng dùng. Bạn có thể dùng lại bất cứ lúc nào.", tone: "success" },
  activated: { text: "Đã dùng lại.", tone: "success" },
  failed: { text: "Chưa thực hiện được. Hãy tải lại trang và thử lại.", tone: "error" },
  forbidden: { text: "Bạn không có quyền làm việc này.", tone: "error" },
};
