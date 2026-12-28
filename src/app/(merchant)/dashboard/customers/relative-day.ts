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
