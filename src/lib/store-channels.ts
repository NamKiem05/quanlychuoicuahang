/** Where a store takes orders or is shown; each has its own switch on the dashboard home (202612280002). */
export const storeChannels = ["online", "dineIn", "app"] as const;
export type StoreChannel = (typeof storeChannels)[number];
