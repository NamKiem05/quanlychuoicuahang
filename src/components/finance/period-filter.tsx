import Link from "next/link";
import LinkPending from "@/components/ui/link-pending";
import { periodPresets, type Period, type PeriodPreset } from "@/lib/finance";

/** Preset chips and a custom range, as a GET form (the page reads them from the URL). */
export default function PeriodFilter({ period, action, presets, hidden }: {
  period: Period; action: string; presets?: readonly PeriodPreset[]; hidden?: Record<string, string>;
}) {
  const shown = (presets ?? (Object.keys(periodPresets) as PeriodPreset[])).filter((preset) => preset !== "custom");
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
