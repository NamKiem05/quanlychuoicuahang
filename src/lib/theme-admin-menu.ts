export const themeAdminMenu = [
  { slug: "overview", label: "Tổng quan", icon: "overview" },
  { slug: "", label: "Kho giao diện", icon: "layers" },
  { slug: "studio", label: "Theme Studio", icon: "brush" },
  { slug: "pages", label: "Quản lý trang", icon: "pages" },
  { slug: "components", label: "Thư viện Component", icon: "components" },
  { slug: "versions", label: "Quản lý phiên bản", icon: "history" },
  { slug: "marketplace", label: "Marketplace", icon: "store" },
  { slug: "licenses", label: "Quản lý License", icon: "key" },
  { slug: "support", label: "Hỗ trợ giao diện", icon: "headset" },
  { slug: "settings", label: "Cấu hình Theme", icon: "settings" },
] as const;
export function themeAdminPath(slug: string) { return slug ? `/admin/themes/${slug}` : "/admin/themes"; }
