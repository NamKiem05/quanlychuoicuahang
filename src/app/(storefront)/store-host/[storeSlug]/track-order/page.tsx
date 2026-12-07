import StorePage from "../../../[storeSlug]/store-page";
export { generateMetadata } from "../../../[storeSlug]/track-order/page";
export const instant = false;
/** /track-order on a store's own domain: that store's "Đơn hàng" page. */
export default function HostPage(props: Omit<Parameters<typeof StorePage>[0], "hosted" | "view">) { return <StorePage {...props} hosted view="orders" />; }
