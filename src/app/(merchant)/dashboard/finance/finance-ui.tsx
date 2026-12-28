import Link from "next/link";
import LinkPending from "@/components/ui/link-pending";
import type { ReactNode } from "react";
import { formatVnd, periodLabel, periodPresets, periodQuery, type Period, type PeriodPreset } from "@/lib/finance";
import PageGuideButton from "../page-guide";
import "./finance.css";

const tabs = [
  { href: "/dashboard/finance", label: "Tổng quan", keepPeriod: true },
  { href: "/dashboard/finance/expenses", label: "Chi phí", keepPeriod: true },
  { href: "/dashboard/finance/costs", label: "Giá vốn", keepPeriod: false },
  { href: "/dashboard/finance/dishes", label: "Lợi nhuận món", keepPeriod: true },
  { href: "/dashboard/finance/reports", label: "Báo cáo", keepPeriod: true },
] as const;

/** Page heading with the finance tabs; the period travels with the tabs that use one. */
export function FinanceHeader({ title, description, active, period, actions }: {
  title: string; description: string; active: (typeof tabs)[number]["href"]; period?: Period; actions?: ReactNode;
}) {
  const query = period ? `?${periodQuery(period)}` : "";
  return (
    <>
      <header className="fi-head">
        <div>
          <div className="fi-kicker-row">
            <span className="fi-kicker">Tài chính{period ? ` · ${periodLabel(period)}` : ""}</span>
            <PageGuideButton page={active} />
          </div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {actions && <div className="fi-head-actions">{actions}</div>}
      </header>
      <nav className="fi-tabs" aria-label="Quản lý tài chính">
        {tabs.map((tab) => (
          <Link key={tab.href} href={`${tab.href}${tab.keepPeriod ? query : ""}`} aria-current={tab.href === active ? "page" : undefined}>{tab.label}</Link>
        ))}
      </nav>
    </>
  );
}

/** Preset chips and a custom range, as a GET form (the page reads them from the URL). */
export function PeriodFilter({ period, action, presets, hidden }: {
  period: Period; action: string; presets?: readonly PeriodPreset[]; hidden?: Record<string, string>;
}) {
  const shown = (presets ?? (Object.keys(periodPresets) as PeriodPreset[])).filter((preset) => preset !== "custom" && (presets || preset !== "12m")); // 12m: the overview only
  const extra = hidden ? Object.entries(hidden).filter(([, value]) => value) : [];
  const link = (preset: PeriodPreset) => `${action}?${new URLSearchParams([["period", preset], ...extra]).toString()}`;
  return (
    <section className="ui-period" aria-label="Khoảng thời gian">
      <div className="ui-segmented">
        {shown.map((preset) => (
          <Link key={preset} href={link(preset)} aria-current={period.preset === preset ? "true" : undefined}>{periodPresets[preset]}<LinkPending /></Link>
        ))}
      </div>
      {/* key: the date boxes are uncontrolled, so a chip must give them a new form to show its dates. */}
      <form key={`${period.from}_${period.to}`} method="get" action={action} className="ui-period-range">
        <input type="hidden" name="period" value="custom" />
        {extra.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="ui-field"><span>Từ ngày</span><input className="ui-input" type="date" name="from" defaultValue={period.from} max={period.today} required /></label>
        <label className="ui-field"><span>Đến ngày</span><input className="ui-input" type="date" name="to" defaultValue={period.to} max={period.today} required /></label>
        <button type="submit" className="ui-btn">Xem</button>
      </form>
    </section>
  );
}

/** Staff, or a database problem: the page has nothing else to show. */
export function FinanceNotice({ title, text }: { title: string; text: string }) {
  return (
    <main className="admin-content fi-page">
      <div className="fi-blocked" role="alert"><b>{title}</b><p>{text}</p><Link href="/dashboard">← Về tổng quan</Link></div>
    </main>
  );
}

export const ownerOnlyNotice = {
  title: "Chỉ chủ quán xem được số liệu tài chính",
  text: "Doanh thu, giá vốn, chi phí và lợi nhuận là thông tin riêng của chủ quán. Hãy liên hệ chủ quán nếu bạn cần số liệu.",
};

/** Previous / next page links. */
export function Pager({ page, pages, total, unit, href }: { page: number; pages: number; total: number; unit: string; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="ui-pager" aria-label="Phân trang">
      {page > 1 ? <Link className="ui-btn ui-btn-sm" href={href(page - 1)}>Trang trước</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Trang trước</span>}
      <span>Trang {page}/{pages} · {total.toLocaleString("vi-VN")} {unit}</span>
      {page < pages ? <Link className="ui-btn ui-btn-sm" href={href(page + 1)}>Trang sau</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Trang sau</span>}
    </nav>
  );
}

/** Money with a sign colour only for losses (text stays in the text colours otherwise). */
export function Money({ value, signed }: { value: number; signed?: boolean }) {
  const text = `${signed && value > 0 ? "+" : ""}${formatVnd(value)}`;
  return <span className={value < 0 ? "ui-money is-loss" : "ui-money"}>{text}</span>;
}
