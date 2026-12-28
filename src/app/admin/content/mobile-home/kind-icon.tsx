import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";

const icons: Record<string, SidebarIconName> = { banner: "image", category: "layers", product: "menu", store: "store", voucher: "gift", content: "text" };

/** What a homepage section shows (banners, dishes, stores…), as an icon. */
export default function KindIcon({ kind }: { kind: string }) {
  return <SidebarIcon name={icons[kind] ?? "layers"} />;
}
