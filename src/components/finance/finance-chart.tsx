"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export type ChartPoint = { date: string; revenue: number; spending: number; profit: number };

const series = [
  { key: "revenue", label: "Doanh thu", slot: 1 },
  { key: "spending", label: "Tổng chi phí", slot: 2 },
  { key: "profit", label: "Lợi nhuận ròng", slot: 3 },
] as const;

const height = 260;
// Room on the right for the end labels ("Lợi nhuận ròng 1,25 tr"); narrow charts drop them and keep the legend.
const wideMargin = { top: 16, right: 148, bottom: 28, left: 56 };
const narrowMargin = { top: 16, right: 16, bottom: 28, left: 48 };

/** "1,2 tr", "350 N", "-80 N": axis and end labels. */
function compact(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  if (abs >= 1_000) return `${Math.round(value / 1_000).toLocaleString("vi-VN")} N`;
  return value.toLocaleString("vi-VN");
}
const money = (value: number) => `${(Math.round(value) || 0).toLocaleString("vi-VN")} đ`;

function niceStep(range: number) {
  const raw = range / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

function dateLabel(date: string, bucket: "day" | "month") {
  const [year, month, day] = date.split("-");
  return bucket === "month" ? `Th${Number(month)}/${year.slice(2)}` : `${day}/${month}`;
}

/**
 * Revenue, total spending (cost of goods + operating expenses) and estimated net profit over the
 * period, on one money axis. Hover or arrow keys move a crosshair; the tooltip lists the three values.
 */
export default function FinanceChart({ points, bucket }: { points: ChartPoint[]; bucket: "day" | "month" }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(320, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = useMemo(() => {
    const values = points.flatMap((point) => [point.revenue, point.spending, point.profit]);
    const low = Math.min(0, ...values);
    const high = Math.max(1, ...values);
    const step = niceStep(high - low);
    const min = Math.floor(low / step) * step;
    const max = Math.ceil(high / step) * step;
    const ticks: number[] = [];
    for (let value = min; value <= max + step / 2; value += step) ticks.push(value);
    return { min, max, ticks };
  }, [points]);

  const narrow = width < 560;
  const margin = narrow ? narrowMargin : wideMargin;
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const x = (index: number) => margin.left + (points.length <= 1 ? plotWidth / 2 : index * plotWidth / (points.length - 1));
  const y = (value: number) => margin.top + (scale.max - value) * plotHeight / (scale.max - scale.min || 1);

  const paths = series.map((item) => ({
    ...item,
    d: points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point[item.key]).toFixed(1)}`).join(""),
  }));

  // End labels, pushed apart so they never overlap.
  const ends = series.map((item) => ({ ...item, value: points.at(-1)?.[item.key] ?? 0 }))
    .map((item) => ({ ...item, y: y(item.value) }))
    .sort((a, b) => a.y - b.y);
  for (let index = 1; index < ends.length; index += 1) {
    if (ends[index].y - ends[index - 1].y < 15) ends[index].y = ends[index - 1].y + 15;
  }

  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotWidth / 70))));

  function pick(event: PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / Math.max(bounds.width, 1);
    setActive(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
  }
  function keys(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setActive((current) => {
      const start = current ?? points.length - 1;
      return Math.min(points.length - 1, Math.max(0, start + (event.key === "ArrowRight" ? 1 : -1)));
    });
  }

  const shown = active === null ? null : points[active];
  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active) - 90, 0), width - 190);

  return (
    <div className="fi-chart" ref={box}>
      <ul className="fi-legend" aria-label="Chú giải">
        {series.map((item) => <li key={item.key}><i data-slot={item.slot} />{item.label}</li>)}
      </ul>
      <div className="fi-chart-plot">
        <svg width={width} height={height} role="img" tabIndex={0} onKeyDown={keys} onBlur={() => setActive(null)}
          aria-label="Biểu đồ doanh thu, chi phí và lợi nhuận theo thời gian. Dùng phím mũi tên để xem từng mốc.">
          {scale.ticks.map((tick) => (
            <g key={tick} className={tick === 0 ? "fi-axis is-zero" : "fi-axis"}>
              <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
              <text x={margin.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{compact(tick)}</text>
            </g>
          ))}
          {points.map((point, index) => index === points.length - 1 || (index % labelEvery === 0 && points.length - 1 - index >= labelEvery) ? (
            <text key={point.date} className="fi-axis-x" x={x(index)} y={height - 8} textAnchor="middle">{dateLabel(point.date, bucket)}</text>
          ) : null)}
          {shown && active !== null && <line className="fi-crosshair" x1={x(active)} x2={x(active)} y1={margin.top} y2={margin.top + plotHeight} />}
          {paths.map((path) => <path key={path.key} d={path.d} className="fi-line" data-slot={path.slot} />)}
          {points.length === 1 && paths.map((path) => <circle key={path.key} cx={x(0)} cy={y(points[0][path.key])} r={4} className="fi-dot" data-slot={path.slot} />)}
          {shown && active !== null && series.map((item) => (
            <circle key={item.key} cx={x(active)} cy={y(shown[item.key])} r={4.5} className="fi-dot" data-slot={item.slot} />
          ))}
          {!narrow && ends.map((end) => (
            <text key={end.key} className="fi-end" x={width - margin.right + 10} y={end.y} dy="0.32em">{end.label} {compact(end.value)}</text>
          ))}
          <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} fill="transparent"
            onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setActive(null)} />
        </svg>
        {shown && (
          <div className="fi-tip" style={{ left: tipLeft }} role="status">
            <b>{bucket === "month" ? `Tháng ${dateLabel(shown.date, "month").slice(2)}` : new Date(`${shown.date}T00:00:00Z`).toLocaleDateString("vi-VN", { timeZone: "UTC" })}</b>
            {series.map((item) => (
              <span key={item.key}><strong>{money(shown[item.key])}</strong><i data-slot={item.slot} />{item.label}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
