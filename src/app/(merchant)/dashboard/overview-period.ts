/*
 * Order bars of the dashboard's period (get_merchant_overview_range gives one row per day): by day up
 * to 14 days, by week (from Monday) up to 98 days, by month beyond, so the card never holds more than
 * 14 bars. Pure, for the unit tests.
 */

export type DailyOrders = { day: string; total: number | string };
export type OrderBar = { key: string; label: string; title: string; total: number };

export function orderUnit(days: number): "ngày" | "tuần" | "tháng" {
  return days <= 14 ? "ngày" : days <= 98 ? "tuần" : "tháng";
}

export function groupDailyOrders(days: readonly DailyOrders[]): { unit: "ngày" | "tuần" | "tháng"; bars: OrderBar[] } {
  const unit = orderUnit(days.length);
  const bars = new Map<string, OrderBar>();
  for (const row of days) {
    const day = row.day.slice(0, 10);
    let key = day;
    if (unit === "tuần") {
      const date = new Date(`${day}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      key = date.toISOString().slice(0, 10);
    } else if (unit === "tháng") key = `${day.slice(0, 7)}-01`;
    const short = `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const bar = bars.get(key) ?? {
      key,
      label: unit === "tháng" ? `${key.slice(5, 7)}/${key.slice(2, 4)}` : short,
      title: unit === "tháng" ? `Tháng ${key.slice(5, 7)}/${key.slice(0, 4)}` : unit === "tuần" ? `Tuần từ ${short}` : short,
      total: 0,
    };
    bar.total += Number(row.total) || 0;
    bars.set(key, bar);
  }
  return { unit, bars: [...bars.values()] };
}

/** Whole-number axis for the order bars: round steps, 2 to 5 of them, from the top value down to 0. */
export function orderAxis(peak: number) {
  const target = Math.max(1, peak / 5);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((value) => value >= target) ?? target;
  const count = Math.max(2, Math.ceil(peak / step));
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => (count - index) * step) };
}
