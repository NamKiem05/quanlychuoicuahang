/** Small pieces shared by the customer list and the customer page. */
const paths = {
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  download: "M12 3v12 M7 10l5 5 5-5 M4 21h16",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  mail: "M3 5h18v14H3z M3 7l9 6 9-6",
  pin: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  bag: "M5 8h14l-1 13H6z M9 8V6a3 3 0 0 1 6 0v2",
  back: "M15 18l-6-6 6-6",
  dish: "M3 13h18 M5 13a7 7 0 0 1 14 0 M12 6V4 M4 17h16",
} as const;

export function CustomerIcon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

/** First letter of the last word of the name ("Nguyễn Thị Lan" → "L"), on a light blue circle. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  const letter = name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase("vi-VN") || "?";
  return <span className={`cu-avatar${large ? " is-large" : ""}`} aria-hidden="true">{letter}</span>;
}

/** One figure of a <dl className="cu-stats">: label, value and a short note. */
export function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd><dd className="cu-stat-note">{note}</dd></div>;
}

const dayFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const vietnamDay = (at: number) => Math.floor((at + 7 * 3_600_000) / 86_400_000);

/** "Hôm nay", "Hôm qua", "5 ngày trước", or the date after 30 days. */
export function relativeDay(iso: string) {
  const at = new Date(iso).getTime();
  const days = vietnamDay(Date.now()) - vietnamDay(at);
  if (days <= 0) return "Hôm nay";
  if (days === 1) return "Hôm qua";
  if (days < 30) return `${days} ngày trước`;
  return dayFormat.format(at);
}
