"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatBytes, formatValue, type Granularity, type ValueFormat } from "./chart-format";

/*
 * Time-series charts for the monitoring pages, drawn in SVG (no chart library).
 * Marks follow the dataviz specs: columns ≤ 24px with 4px rounded tops and a square baseline,
 * 2px lines, hairline grid, one y-axis. Every chart has a hover/focus readout (crosshair) and a
 * table view, so no value depends on hovering or on colour alone.
 */

export type ChartSeries = { key: string; label: string; color: string; values: (number | null)[] };

const timeZone = "Asia/Ho_Chi_Minh";
const tickTime = new Intl.DateTimeFormat("vi-VN", { timeZone, hour: "2-digit", minute: "2-digit" });
const tickDay = new Intl.DateTimeFormat("vi-VN", { timeZone, day: "2-digit", month: "2-digit" });
const fullTime = new Intl.DateTimeFormat("vi-VN", { timeZone, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

function axisValue(value: number, format: ValueFormat) {
  if (format === "percent") return `${value.toLocaleString("vi-VN")}%`;
  if (format === "ms") return value >= 1000 ? `${(value / 1000).toLocaleString("vi-VN")} s` : `${value}`;
  if (format === "bytesPerSecond") return formatBytes(value);
  return value >= 10000 ? `${value / 1000}K` : value.toLocaleString("vi-VN");
}

/** Clean upper bound and ticks (0 included) for a maximum value. */
function niceTicks(max: number, format: ValueFormat) {
  const top = format === "percent" ? Math.min(100, Math.max(max, 1)) : Math.max(max, format === "ms" ? 10 : 1);
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const niceStep = format === "count" ? Math.max(1, Math.ceil(step)) : step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + niceStep * 0.001; v += niceStep) ticks.push(Number(v.toFixed(6)));
  if (ticks[ticks.length - 1] < top) ticks.push(Number((ticks[ticks.length - 1] + niceStep).toFixed(6)));
  return ticks;
}

function bucketLabel(iso: string, granularity: Granularity) {
  const date = new Date(iso);
  return granularity === "day" ? tickDay.format(date) : tickTime.format(date);
}

/** Width of the element, kept in sync with layout changes. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Column top rounded by 4px (when tall enough), square at the baseline. */
function columnPath(x: number, y: number, width: number, height: number, rounded: boolean) {
  const r = rounded ? Math.min(4, width / 2, height) : 0;
  return `M${x},${y + height}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ""}H${x + width - r}${r ? `Q${x + width},${y} ${x + width},${y + r}` : ""}V${y + height}Z`;
}

export function TimeChart({ title, subtitle, kind, series, buckets, granularity, format, stacked = false, emptyText = "Chưa có mẫu trong khoảng thời gian này." }: {
  title: string; subtitle?: string; kind: "column" | "line"; series: ChartSeries[]; buckets: string[];
  granularity: Granularity; format: ValueFormat; stacked?: boolean; emptyText?: string;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const tableId = useId();
  const height = 210;
  const margin = { top: 12, right: 12, bottom: 26, left: 44 };
  const innerW = Math.max(0, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;
  const n = buckets.length;
  const hasData = series.some((s) => s.values.some((v) => v != null && Number.isFinite(v) && (kind === "line" || v > 0)));

  const max = useMemo(() => {
    if (stacked) return Math.max(0, ...buckets.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)));
    return Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v != null)));
  }, [buckets, series, stacked]);
  const ticks = niceTicks(max, format);
  const top = ticks[ticks.length - 1] || 1;
  const band = n ? innerW / n : 0;
  const x = (i: number) => margin.left + band * i + band / 2;
  const y = (v: number) => margin.top + innerH - (innerH * v) / top;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 64))));

  function pick(event: PointerEvent<SVGRectElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - rect.left) / rect.width) * n);
    setActive(Math.min(n - 1, Math.max(0, index)));
  }
  function keys(event: KeyboardEvent<SVGSVGElement>) {
    if (!n) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setActive((current) => Math.min(n - 1, Math.max(0, (current ?? n - 1) + (event.key === "ArrowRight" ? 1 : -1))));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : n - 1);
    } else if (event.key === "Escape") setActive(null);
  }

  const columnWidth = Math.max(2, Math.min(24, band * 0.72, band - 2));
  const tooltipLeft = active == null ? 0 : Math.min(Math.max(x(active), 90), Math.max(90, width - 90));

  return (
    <figure className="ui-card mon-chart">
      <figcaption className="ui-card-head">
        <div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
        {series.length > 1 && <ul className="mon-legend">{series.map((s) => <li key={s.key}>
          <span className={kind === "line" ? "mon-key-line" : "mon-key-box"} style={{ background: s.color }} aria-hidden="true" />{s.label}
        </li>)}</ul>}
      </figcaption>
      <div className="mon-plot" ref={wrapRef}>
        {!hasData ? <p className="ui-empty">{emptyText}</p> : width > 0 && <>
          <svg width={width} height={height} role="img" tabIndex={0} onKeyDown={keys} onFocus={() => setActive((v) => v ?? n - 1)} onBlur={() => setActive(null)}
            aria-label={`${title}. ${n} mốc thời gian, cao nhất ${formatValue(max, format)}. Dùng phím mũi tên để đọc từng mốc; bảng số liệu ở bên dưới.`}
            aria-describedby={tableId}>
            {ticks.map((t) => <g key={t}>
              <line className={t === 0 ? "mon-baseline" : "mon-gridline"} x1={margin.left} x2={width - margin.right} y1={y(t)} y2={y(t)} />
              <text className="mon-tick" x={margin.left - 8} y={y(t)} dy="0.32em" textAnchor="end">{axisValue(t, format)}</text>
            </g>)}
            {buckets.map((b, i) => i % labelEvery === 0 && <text key={b} className="mon-tick" x={x(i)} y={height - 6} textAnchor="middle">{bucketLabel(b, granularity)}</text>)}

            {active != null && <line className="mon-crosshair" x1={x(active)} x2={x(active)} y1={margin.top} y2={margin.top + innerH} />}

            {kind === "column" && buckets.map((b, i) => {
              let base = 0;
              const segments = series.map((s, si) => ({ s, si, v: s.values[i] ?? 0 })).filter((p) => p.v > 0);
              return <g key={b} className={active === i ? "is-active" : undefined}>{segments.map((p, k) => {
                const y0 = y(base);
                base += stacked ? p.v : 0;
                const y1 = stacked ? y(base) : y(p.v);
                const isTop = k === segments.length - 1 || !stacked;
                // 2px surface gap between stacked segments.
                const gap = stacked && k > 0 ? 2 : 0;
                const h = Math.max(1, y0 - y1 - gap);
                return <path key={p.s.key} d={columnPath(x(i) - columnWidth / 2, y1, columnWidth, h, isTop)} fill={p.s.color} />;
              })}</g>;
            })}

            {kind === "line" && series.map((s) => {
              const segments: string[] = [];
              let current = "";
              s.values.forEach((v, i) => {
                if (v == null) { if (current) segments.push(current); current = ""; return; }
                current += `${current ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
              });
              if (current) segments.push(current);
              const isolated = s.values.map((v, i) => v != null && s.values[i - 1] == null && s.values[i + 1] == null ? i : -1).filter((i) => i >= 0);
              return <g key={s.key}>
                {series.length === 1 && segments.map((d, k) => {
                  const points = d.slice(1).split("L").map((p) => p.split(",").map(Number));
                  const area = `${d}L${points[points.length - 1][0]},${y(0)}L${points[0][0]},${y(0)}Z`;
                  return <path key={`a${k}`} d={area} fill={s.color} opacity={0.1} />;
                })}
                {segments.map((d, k) => <path key={k} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
                {isolated.map((i) => <circle key={i} cx={x(i)} cy={y(s.values[i]!)} r={4} fill={s.color} stroke="var(--mon-surface)" strokeWidth={2} />)}
                {active != null && s.values[active] != null && <circle cx={x(active)} cy={y(s.values[active]!)} r={5} fill={s.color} stroke="var(--mon-surface)" strokeWidth={2} />}
              </g>;
            })}

            {/* Hit area: the whole plot, so the pointer only has to be near a time, not on a mark. */}
            <rect x={margin.left} y={margin.top} width={innerW} height={innerH} fill="transparent" onPointerMove={pick} onPointerLeave={() => setActive(null)} />
          </svg>
          {active != null && <div className="mon-tooltip" role="status" style={{ left: tooltipLeft }}>
            <strong>{fullTime.format(new Date(buckets[active]))}</strong>
            {series.map((s) => <div key={s.key}>
              <span className="mon-key-line" style={{ background: s.color }} aria-hidden="true" />
              <b>{formatValue(s.values[active], format)}</b><span>{s.label}</span>
            </div>)}
          </div>}
        </>}
      </div>
      {hasData && <details className="mon-more" id={tableId}>
        <summary>Bảng số liệu</summary>
        <div className="ui-table-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Thời điểm</th>{series.map((s) => <th scope="col" className="ui-num" key={s.key}>{s.label}</th>)}</tr></thead>
          <tbody>{buckets.map((b, i) => series.some((s) => s.values[i] != null) && <tr key={b}>
            <td>{fullTime.format(new Date(b))}</td>
            {series.map((s) => <td className="ui-num" key={s.key}>{formatValue(s.values[i], format)}</td>)}
          </tr>)}</tbody>
        </table></div>
      </details>}
    </figure>
  );
}

/** Small trend line for a table row: muted history, the latest value in the accent colour. */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const width = 120, height = 32, pad = 4;
  const known = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (known.length < 2) return <span className="al-muted">Chưa đủ lần đo</span>;
  const max = Math.max(...known.map((p) => p.v), 1e-9);
  const sx = (i: number) => pad + ((width - 2 * pad) * i) / Math.max(1, values.length - 1);
  const sy = (v: number) => height - pad - ((height - 2 * pad) * v) / max;
  let d = "";
  values.forEach((v, i) => { if (v == null) return; d += `${d && values[i - 1] != null ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`; });
  const last = known[known.length - 1];
  return <svg className="mon-spark" width={width} height={height} role="img" aria-label={label}>
    <path d={d} fill="none" stroke="var(--mon-neutral)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    <circle cx={sx(last.i)} cy={sy(last.v)} r={3.5} fill="var(--mon-series-1)" stroke="var(--mon-surface)" strokeWidth={2} />
  </svg>;
}
