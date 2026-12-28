/** Where a store takes orders or is shown; each has its own switch on the dashboard home (202612280002). */
export const storeChannels = ["online", "dineIn", "app"] as const;
export type StoreChannel = (typeof storeChannels)[number];

/** Orders need a running service plan (enforce_merchant_order_plan refuses them otherwise); being listed in the app does not. */
export function channelNeedsPlan(channel: StoreChannel) {
  return channel !== "app";
}
