/**
 * The database refuses order lookups from a network that entered too many wrong code + phone pairs
 * (20 in 15 minutes, migration 202612290004). No imports: unit tested in tests/order-lookup.test.mjs.
 */
export const orderLookupBlockedMessage = "Mạng của bạn đã nhập sai thông tin đơn quá nhiều lần. Vui lòng thử lại sau 15 phút.";

export function isOrderLookupBlocked(error: { code?: string } | null | undefined): boolean {
  return error?.code === "PT429";
}
