import StoreTrackOrderPage, { generateMetadata } from "../../../track-order/store-track-order-page";
export { generateMetadata };
export const instant = false;
export default function HostPage(props: Omit<Parameters<typeof StoreTrackOrderPage>[0], "hosted">) { return <StoreTrackOrderPage {...props} hosted />; }
