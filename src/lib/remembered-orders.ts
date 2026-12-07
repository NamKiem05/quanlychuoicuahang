/**
 * Orders a guest placed on this device, per store, kept in the browser (localStorage) so the store's
 * "Đơn hàng" page can list them without asking again. Only the order code and the phone the guest
 * typed are stored; the order itself is always re-read through track_guest_order (code + phone).
 * Nothing is sent anywhere else, and another device never sees this list.
 */
export type RememberedOrder = { code: string; phone: string; at: string };

const maxOrders = 30;
export const rememberedOrdersEvent = "growdesk:remembered-orders";
const key = (storeId: string) => `growdesk-orders:${storeId}`;

export function readRememberedOrders(storeId: string): RememberedOrder[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key(storeId)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RememberedOrder =>
      Boolean(item) && typeof item.code === "string" && typeof item.phone === "string" && typeof item.at === "string"
      && item.code.length <= 40 && item.phone.length <= 20);
  } catch {
    return [];
  }
}

/** Newest first, one entry per order code, at most 30 orders per store. */
export function rememberOrder(storeId: string, code: string, phone: string) {
  try {
    const rest = readRememberedOrders(storeId).filter((item) => item.code !== code);
    const next = [{ code, phone, at: new Date().toISOString() }, ...rest].slice(0, maxOrders);
    localStorage.setItem(key(storeId), JSON.stringify(next));
    window.dispatchEvent(new Event(rememberedOrdersEvent));
  } catch { /* Private mode or storage full: the order can still be found by code and phone. */ }
}

export function forgetOrder(storeId: string, code: string) {
  try {
    localStorage.setItem(key(storeId), JSON.stringify(readRememberedOrders(storeId).filter((item) => item.code !== code)));
    window.dispatchEvent(new Event(rememberedOrdersEvent));
  } catch { /* Nothing to forget when storage is unavailable. */ }
}
