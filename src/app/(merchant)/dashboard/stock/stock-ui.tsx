import Link from "next/link";
import type { ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { documentStatuses, formatQuantity, isDocumentStatus, stockLevel, stockLevelLabels } from "@/lib/inventory";
import TabsNav from "@/components/ui/tabs-nav";
import PageGuideButton from "../page-guide";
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
      <header className="ui-page-head">
        <div>
          {back && <Link className="sk-back" href={back.href}><SidebarIcon name="arrowLeft" />{back.label}</Link>}
          <h1>{title}</h1>
          {description && <p className="ui-page-meta">{description}</p>}
        </div>
        <div className="ui-page-actions"><PageGuideButton page={active} />{actions}</div>
      </header>
      <TabsNav label="Kho nguyên liệu" tabs={tabs} active={active} />
    </>
  );
}

/** A page that has nothing else to show (no permission, retail store, database problem). */
export function StockNotice({ title, text }: { title: string; text: string }) {
  return (
    <main className="admin-content sk-page">
      <section className="ui-card"><div className="ui-empty"><b>{title}</b><p>{text}</p><Link className="ui-btn" href="/dashboard">Về tổng quan</Link></div></section>
    </main>
  );
}

/** The page shell with an error under the heading. */
export function StockError({ header, text }: { header: ReactNode; text: string }) {
  return <main className="admin-content sk-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{text}</p></main>;
}

/** "1.250,5 g" */
export function Qty({ value, unit, signed }: { value: number; unit: string; signed?: boolean }) {
  const text = `${signed && value > 0 ? "+" : ""}${formatQuantity(value)} ${unit}`;
  return <span className={signed && value < 0 ? "sk-qty is-out" : "sk-qty"}>{text}</span>;
}

const levelTones = { ok: "success", low: "warning", out: "danger", negative: "danger" } as const;

/** Stock level as a word on its status colour. */
export function LevelBadge({ qty, minStock }: { qty: number; minStock: number }) {
  const level = stockLevel(qty, minStock);
  return <span className={`ui-badge ui-badge-${levelTones[level]}`}>{stockLevelLabels[level]}</span>;
}

const statusTones: Record<string, string> = { draft: " ui-badge-warning", confirmed: " ui-badge-success" };

/** Status of a receipt or a stock-take: draft, confirmed, cancelled. */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`ui-badge${statusTones[status] ?? ""}`}>{isDocumentStatus(status) ? documentStatuses[status] : status}</span>;
}

/** A thumbnail of the ingredient picture, or its first letter. */
export function Thumb({ url, name }: { url: string | null | undefined; name: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- signed private-bucket links, not optimisable by next/image
  return url ? <img className="sk-thumb" src={url} alt="" loading="lazy" /> : <span className="sk-thumb" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>;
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
