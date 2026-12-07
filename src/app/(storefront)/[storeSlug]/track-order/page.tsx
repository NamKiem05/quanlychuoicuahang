import type { Metadata } from "next";
import StorePage, { generateMetadata as storeMetadata } from "../store-page";

type Props = Omit<Parameters<typeof StorePage>[0], "hosted" | "view">;

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const store = await storeMetadata({ params });
  const name = typeof store.title === "string" ? store.title.replace(/ \| Cửa hàng trực tuyến$/, "") : "";
  return { title: name ? `Đơn hàng | ${name}` : "Đơn hàng", robots: { index: false } };
}
export const instant = false;
/** The store's "Đơn hàng" page: the guest's orders at this store, inside the store's own website. */
export default function Page(props: Props) { return <StorePage {...props} view="orders" />; }
