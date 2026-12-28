import Link from "next/link";
import SidebarIcon from "./sidebar-icon";

/** One day of a report: the day before, a date box, the day after, and "Hôm nay" when on another day. */
export default function DayNav({ action, day, label, hidden }: {
  action: string; label: string;
  day: { day: string; today: string; previous: string; next: string | null };
  /** Other filters of the page, kept when the day changes. */
  hidden?: Record<string, string>;
}) {
  const href = (date: string) => {
    const search = new URLSearchParams(hidden);
    if (date !== day.today) search.set("date", date);
    const text = search.toString();
    return text ? `${action}?${text}` : action;
  };
  return (
    <>
      {day.day !== day.today && <Link className="ui-btn ui-btn-ghost" href={href(day.today)}>Hôm nay</Link>}
      <nav className="ui-days" aria-label="Chọn ngày">
        <Link className="ui-btn ui-btn-icon" href={href(day.previous)} aria-label="Ngày trước"><SidebarIcon name="arrowLeft" /></Link>
        {/* key: the date box is uncontrolled, so the arrows must give it a new form to show the new day. */}
        <form key={day.day} method="get" action={action}>
          {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <input className="ui-input" type="date" name="date" defaultValue={day.day} max={day.today} aria-label={label} required />
          <button type="submit" className="ui-btn">Xem</button>
        </form>
        {day.next ? <Link className="ui-btn ui-btn-icon" href={href(day.next)} aria-label="Ngày sau"><SidebarIcon name="arrowRight" /></Link>
          : <span className="ui-btn ui-btn-icon" aria-disabled="true" aria-label="Chưa có ngày sau"><SidebarIcon name="arrowRight" /></span>}
      </nav>
    </>
  );
}
