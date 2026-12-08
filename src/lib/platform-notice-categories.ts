import type { SidebarIconName } from "@/components/ui/sidebar-icon";

/** Categories of platform notices (platform_notifications.category): label and icon, shared by the notices page and the header bell. */
export const platformNoticeCategories: Record<string, { label: string; icon: SidebarIconName }> = {
  general: { label: "Thông báo chung", icon: "bell" },
  maintenance: { label: "Bảo trì", icon: "settings" },
  feature: { label: "Tính năng mới", icon: "layers" },
  payment: { label: "Thanh toán", icon: "payment" },
  expiry: { label: "Hết hạn dịch vụ", icon: "calendar" },
  legal: { label: "Chính sách & điều khoản", icon: "pages" },
};
