import Link from "next/link";
import type { ReactNode } from "react";
import Refresh from "./refresh";
import type { Granularity } from "./chart-format";
import "../admin-list.css";
import "./monitoring.css";

/* Pieces shared by the monitoring pages: frame (title, filters, status), cards, badges, paging. */

export const ranges = [
  { hours: 1, label: "1 giờ" }, { hours: 6, label: "6 giờ" }, { hours: 24, label: "24 giờ" },
  { hours: 168, label: "7 ngày" }, { hours: 720, label: "30 ngày" },
];
export const rangeLabel = (hours: number) => ranges.find((r) => r.hours === hours)?.label ?? `${hours} giờ`;
export const monitorClock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export type Tone = "good" | "warning" | "serious" | "critical" | "neutral";
export type Banner = { tone: Tone; title: string; detail: ReactNode };
const badge: Record<Tone, string> = { good: " ui-badge-success", warning: " ui-badge-warning", serious: " ui-badge-warning", critical: " ui-badge-danger", neutral: "" };
const alert: Record<Tone, string> = { good: "success", warning: "warning", serious: "warning", critical: "danger", neutral: "info" };

/** Bucket starts covering the period, aligned like monitor_series (date_bin from 2000-01-01 UTC). */
export function timeAxis(hours: number, now: number) {
  const step = hours <= 6 ? 5 * 60_000 : hours <= 24 ? 3_600_000 : 86_400_000;
  const granularity: Granularity = hours <= 6 ? "minute" : hours <= 24 ? "hour" : "day";
  const origin = Date.UTC(2000, 0, 1);
  const first = origin + Math.floor((now - hours * 3_600_000 - origin) / step) * step;
  const buckets: number[] = [];
  for (let t = first; t <= now; t += step) buckets.push(t);
  return { buckets, step, granularity };
}

/** "5 phút trước", for lists where the exact time is in the title. */
export function ago(value: string, now: number) {
  const minutes = Math.floor((now - Date.parse(value)) / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  return `${Math.floor(minutes / 1440)} ngày trước`;
}

/** State label. The words say the state, the colour only supports them. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`ui-badge${badge[tone]}`}>{children}</span>;
}

export function StatusBanner({ tone, title, children, action }: { tone: Tone; title: string; children: ReactNode; action?: ReactNode }) {
  return <section className={`ui-alert ui-alert-${alert[tone]} mon-status`} role="status">
    <div><strong>{title}</strong><p>{children}</p></div>
    {action}
  </section>;
}

/**
 * Frame of a monitoring page: title, then the filters that scope everything below (period, optional
 * source search, live refresh), then the answer to "is it fine?".
 */
export function MonitorFrame({ title, description, path, hours, q, search = false, banner, action, children }: {
  title: string; description: string; path: string; hours: number; q?: string; search?: boolean; banner: Banner; action?: ReactNode; children: ReactNode;
}) {
  const href = (h: number) => `${path}?${new URLSearchParams({ hours: String(h), ...(q ? { q } : {}) })}`;
  return <main className="admin-content ui-page mon">
    <header className="ui-page-head"><div><h1>{title}</h1><p className="ui-page-meta">{description}</p></div><div className="ui-page-actions"><Refresh /></div></header>
    <div className="mon-filters">
      <nav className="ui-segmented" aria-label="Khoảng thời gian">
        {ranges.map((r) => <Link key={r.hours} href={href(r.hours)} aria-current={r.hours === hours ? "true" : undefined}>{r.label}</Link>)}
      </nav>
      {search && <form className="mon-search" action={path} role="search">
        <input type="hidden" name="hours" value={hours} />
        <input className="ui-input" name="q" key={q} defaultValue={q} maxLength={100} aria-label="Lọc theo nguồn" placeholder="Lọc theo nguồn, ví dụ /api/webhooks" />
        <button className="ui-btn" type="submit">Lọc</button>
        {q && <Link className="ui-link" href={`${path}?hours=${hours}`}>Bỏ lọc</Link>}
      </form>}
    </div>
    <StatusBanner tone={banner.tone} title={banner.title} action={action}>{banner.detail}</StatusBanner>
    {children}
  </main>;
}

/** Card with a heading; aside is a short note or a link at the right of the heading. */
export function Panel({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className="ui-card" aria-labelledby={id}>
    <header className="ui-card-head"><h2 id={id}>{title}</h2>{aside}</header>
    {children}
  </section>;
}

/** Newer / older links: the lists do not count their rows. */
export function MonitorPager({ label, page, more, href }: { label: string; page: number; more: boolean; href: (page: number) => string }) {
  if (page <= 1 && !more) return null;
  return <nav className="ui-pager" aria-label={label}>
    {page > 1 ? <Link className="ui-btn ui-btn-sm" href={href(page - 1)}>Mới hơn</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Mới hơn</span>}
    <span>Trang {page}</span>
    {more ? <Link className="ui-btn ui-btn-sm" href={href(page + 1)}>Cũ hơn</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Cũ hơn</span>}
  </nav>;
}
