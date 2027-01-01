import Link from "next/link";
import type { ReactNode } from "react";
import { periodQuery, type Period } from "@/lib/finance";
import TabsNav from "@/components/ui/tabs-nav";
export { default as Pager } from "@/components/ui/pager";
export { default as PeriodFilter } from "@/components/finance/period-filter";
export { default as Money } from "@/components/finance/money";
import PageGuideButton from "../page-guide";
import "@/components/finance/finance.css";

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
      <header className="ui-page-head">
        <div>
          <h1>{title}</h1>
          <p className="ui-page-meta">{description}</p>
        </div>
        <div className="ui-page-actions"><PageGuideButton page={active} />{actions}</div>
      </header>
      <TabsNav label="Quản lý tài chính" active={`${active}${tabs.find((tab) => tab.href === active)?.keepPeriod ? query : ""}`}
        tabs={tabs.map((tab) => ({ href: `${tab.href}${tab.keepPeriod ? query : ""}`, label: tab.label }))} />
    </>
  );
}

/** Staff, or a database problem: the page has nothing else to show. */
export function FinanceNotice({ title, text }: { title: string; text: string }) {
  return (
    <main className="admin-content ui-page fi-page">
      <section className="ui-card"><div className="ui-empty"><b>{title}</b><p>{text}</p><Link className="ui-btn" href="/dashboard">Về tổng quan</Link></div></section>
    </main>
  );
}

export const ownerOnlyNotice = {
  title: "Chỉ chủ quán xem được số liệu tài chính",
  text: "Doanh thu, giá vốn, chi phí và lợi nhuận là thông tin riêng của chủ quán. Hãy liên hệ chủ quán nếu bạn cần số liệu.",
};
