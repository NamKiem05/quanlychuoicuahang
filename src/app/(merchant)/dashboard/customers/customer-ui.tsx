/** Small pieces shared by the customer list and the customer page. */
const paths = {
  users: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1 M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M22 19v-1a4 4 0 0 0-3-3.9 M16 3.1a3.5 3.5 0 0 1 0 6.8",
  repeat: "M17 2l4 4-4 4 M3 11V9a3 3 0 0 1 3-3h15 M7 22l-4-4 4-4 M21 13v2a3 3 0 0 1-3 3H3",
  spark: "M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4z",
  coins: "M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7 M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5",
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

/** First letter of the last word of the name ("Nguyễn Thị Lan" → "L"), on a circle tinted from the name. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  const letter = name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase("vi-VN") || "?";
  const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
  return <span className={`cu-avatar${large ? " is-large" : ""}`} data-hue={hue} aria-hidden="true">{letter}</span>;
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
