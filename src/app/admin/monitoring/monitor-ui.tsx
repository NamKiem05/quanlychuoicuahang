import Link from "next/link";
import type { ReactNode } from "react";
import Refresh from "./refresh";
import type { Granularity } from "./chart-format";

/* Pieces shared by the monitoring pages built on overview.css (overview, infrastructure). */

export const ranges = [
  { hours: 1, label: "1 giờ" }, { hours: 6, label: "6 giờ" }, { hours: 24, label: "24 giờ" },
  { hours: 168, label: "7 ngày" }, { hours: 720, label: "30 ngày" },
];
export const rangeLabel = (hours: number) => ranges.find((r) => r.hours === hours)?.label ?? `${hours} giờ`;
export const monitorClock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export type Tone = "good" | "warning" | "serious" | "critical" | "neutral";
const toneIcon: Record<Tone, string> = { good: "✓", warning: "!", serious: "!", critical: "✕", neutral: "–" };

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

/** Status label with an icon: a state is never shown by colour alone. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="mon-pill" data-tone={tone}><span aria-hidden="true">{toneIcon[tone]}</span>{children}</span>;
}

export function StatusBanner({ tone, title, children, action }: { tone: Tone; title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="mon-status" data-tone={tone} aria-live="polite">
    <span className="mon-status-icon" aria-hidden="true">{toneIcon[tone]}</span>
    <div><strong>{title}</strong><p>{children}</p></div>
    {action}
  </section>;
}

export function MonitorHeader({ crumb, title, description }: { crumb: string; title: string; description: string }) {
  return <>
    <nav className="mon-crumbs" aria-label="Đường dẫn">
      <Link href="/admin">Quản trị</Link><span aria-hidden="true">/</span>
      {crumb === "Giám sát hệ thống" ? <span>{crumb}</span> : <><Link href="/admin/monitoring">Giám sát hệ thống</Link><span aria-hidden="true">/</span><span>{crumb}</span></>}
    </nav>
    <header className="mon-head"><div><h1>{title}</h1><p>{description}</p></div></header>
  </>;
}

/** Filters in one row above everything they scope: period presets, optional source search, auto refresh. */
export function MonitorFilters({ path, hours, q, search = false }: { path: string; hours: number; q?: string; search?: boolean }) {
  const href = (h: number) => `${path}?${new URLSearchParams({ hours: String(h), ...(q ? { q } : {}) })}`;
  return <form className="mon-filters" action={path}>
    <div className="mon-range" role="group" aria-label="Khoảng thời gian">
      {ranges.map((r) => <Link key={r.hours} href={href(r.hours)} aria-current={r.hours === hours ? "true" : undefined}>{r.label}</Link>)}
    </div>
    {search && <>
      <input type="hidden" name="hours" value={hours} />
      <label className="mon-search"><span className="sr-only">Lọc theo nguồn</span><input name="q" defaultValue={q} maxLength={100} placeholder="Lọc theo nguồn, ví dụ /api/webhooks" /></label>
      <button type="submit">Lọc</button>
      {q && <Link className="mon-clear" href={href(hours)}>Bỏ lọc</Link>}
    </>}
    <span className="mon-refresh"><Refresh /></span>
  </form>;
}
