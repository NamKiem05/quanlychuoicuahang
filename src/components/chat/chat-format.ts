/** Display helpers shared by the admin chat page and the store chat widget. */

type TimedMessage = { sender_role: string; created_at: string };

const vietnamDay = (date: Date) => date.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

/** Day separator label in Vietnam time: "Hôm nay", "Hôm qua" or the date. */
export function chatDayLabel(value: string, now = Date.now()) {
  const target = vietnamDay(new Date(value));
  if (target === vietnamDay(new Date(now))) return "Hôm nay";
  if (target === vietnamDay(new Date(now - 86_400_000))) return "Hôm qua";
  return target;
}

/** Hour and minute in Vietnam time, e.g. "14:05". */
export function chatClock(value: string) {
  return new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
}

/**
 * Where a message sits in the thread: a day separator is needed when the day changes, and
 * consecutive messages from the same side within 5 minutes are grouped (name and avatar once).
 */
export function chatLayout(message: TimedMessage, previous: TimedMessage | undefined, now = Date.now()) {
  const newDay = !previous || chatDayLabel(previous.created_at, now) !== chatDayLabel(message.created_at, now);
  const grouped = !newDay && previous?.sender_role === message.sender_role
    && Date.parse(message.created_at) - Date.parse(previous.created_at) < 5 * 60_000;
  return { newDay, grouped };
}
