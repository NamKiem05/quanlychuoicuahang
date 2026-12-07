import StoreTrackOrderPage, { generateMetadata } from "../../track-order/store-track-order-page";
export { generateMetadata };
export const instant = false;
export default function Page(props: Omit<Parameters<typeof StoreTrackOrderPage>[0], "hosted">) { return <StoreTrackOrderPage {...props} />; }
