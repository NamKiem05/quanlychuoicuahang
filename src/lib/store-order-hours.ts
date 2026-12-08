/** One order window in minutes since midnight (Vietnam time); close < open runs past midnight. */
export type OrderWindow = [number, number];
/**
 * Seven entries, index 0 = Sunday. Each day is null (closed) or its windows.
 * The single-window form [open, close] saved before migration 202611300004 is still read.
 */
export type OrderHours = (OrderWindow[] | OrderWindow | null)[];

export const MAX_ORDER_WINDOWS = 3;
const weekdays = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const minuteMs = 60_000;

export function formatOrderHour(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The windows of one day, sorted by opening time, whichever format was stored. */
export function dayWindows(entry: OrderHours[number] | undefined): OrderWindow[] {
  if (!entry) return [];
  const windows = typeof entry[0] === "number" ? [entry as OrderWindow] : (entry as OrderWindow[]);
  return [...windows].sort((a, b) => a[0] - b[0]);
}

/**
 * Checks the windows of one day: valid minutes, open ≠ close, at most three, no overlap.
 * A window past midnight counts until 24:00 for the overlap check of its own day.
 */
export function validateDayWindows(windows: OrderWindow[]): string | null {
  if (windows.length > MAX_ORDER_WINDOWS) return "Mỗi ngày có tối đa 3 khung giờ.";
  for (const [opens, closes] of windows) {
    if (![opens, closes].every((value) => Number.isInteger(value) && value >= 0 && value < 1440)) return "Giờ không hợp lệ.";
    if (opens === closes) return "Giờ mở và giờ đóng phải khác nhau.";
  }
  const sorted = [...windows].sort((a, b) => a[0] - b[0]);
  for (let index = 1; index < sorted.length; index++) {
    const [previousOpens, previousCloses] = sorted[index - 1];
    const previousEnd = previousCloses < previousOpens ? 1440 : previousCloses;
    if (sorted[index][0] < previousEnd) return "Các khung giờ trong cùng một ngày không được chồng nhau.";
  }
  return null;
}

/** Today's order windows (Vietnam time) as "07:00–10:00 · 17:00–21:00"; null when the store takes no orders today. */
export function todayOrderHoursLabel(hours: OrderHours, timestamp: number) {
  const day = new Date(timestamp + 420 * minuteMs).getUTCDay();
  const windows = dayWindows(hours[day]);
  return windows.length ? windows.map(([opens, closes]) => `${formatOrderHour(opens)}–${formatOrderHour(closes)}`).join(" · ") : null;
}

export function getOrderHoursStatus(hours: OrderHours | null, timestamp: number) {
  if (!hours) return { open: true, nextOpening: null };

  // Vietnam uses UTC+07:00. Reading UTC fields avoids the browser's local zone.
  const vietnamTime = new Date(timestamp + 420 * minuteMs);
  const day = vietnamTime.getUTCDay();
  const minute = vietnamTime.getUTCHours() * 60 + vietnamTime.getUTCMinutes();
  const openToday = dayWindows(hours[day]).some(([opens, closes]) => minute >= opens && (opens > closes || minute < closes));
  const openFromYesterday = dayWindows(hours[(day + 6) % 7]).some(([opens, closes]) => opens > closes && minute < closes);
  if (openToday || openFromYesterday) return { open: true, nextOpening: null };

  for (let offset = 0; offset <= 7; offset++) {
    const nextDay = (day + offset) % 7;
    const next = dayWindows(hours[nextDay]).find(([opens]) => offset > 0 || opens > minute);
    if (!next) continue;
    const label = offset === 0 ? "hôm nay" : offset === 1 ? "ngày mai" : weekdays[nextDay];
    return { open: false, nextOpening: `${formatOrderHour(next[0])} ${label}` };
  }
  return { open: false, nextOpening: null };
}
