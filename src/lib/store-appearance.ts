export const storeThemes = [
  { id: "green", label: "Xanh lá", color: "#16863f", description: "Tươi mát, gần gũi" },
  { id: "orange", label: "Cam ấm", color: "#c74f0a", description: "Nổi bật, năng động" },
  { id: "blue", label: "Xanh dương", color: "#156fec", description: "Sạch sẽ, hiện đại" },
  { id: "rose", label: "Đỏ hồng", color: "#df2261", description: "Ấm áp, trẻ trung" },
  // Added by migration 202611300005. Every accent keeps white button text at >= 4.5:1 (WCAG AA).
  { id: "red", label: "Đỏ tươi", color: "#e3251e", description: "Kích thích vị giác, đồ nướng, lẩu" },
  { id: "amber", label: "Vàng nghệ", color: "#b06107", description: "Ấm cúng, bánh mì, cơm gà" },
  { id: "teal", label: "Xanh ngọc", color: "#0b8282", description: "Mát mẻ, trà, nước ép" },
  { id: "purple", label: "Tím", color: "#9452e0", description: "Ngọt ngào, chè, trà sữa" },
  { id: "brown", label: "Nâu cà phê", color: "#aa6231", description: "Mộc mạc, cà phê, bánh ngọt" },
  { id: "charcoal", label: "Đen sang trọng", color: "#2f2f33", description: "Tinh tế, nhà hàng, bar" },
] as const;

export type StoreThemePreset = (typeof storeThemes)[number]["id"];

/**
 * Colours a Theme Studio manifest may use. The database manifest validators still list only
 * the original four, so the theme builder offers these and store pages use the full list.
 */
export const themeStudioPresets = storeThemes.filter((theme) => ["green", "orange", "blue", "rose"].includes(theme.id));

export function getStoreBannerUrls(value: unknown, legacyUrl: string | null) {
  const urls = Array.isArray(value) ? value.filter((url): url is string => typeof url === "string" && url.length > 0) : [];
  return [...new Set(urls.length ? urls : legacyUrl ? [legacyUrl] : [])].slice(0, 3);
}

export const storefrontStyles = [
  { id: "original", label: "Giao diện hiện tại", description: "Banner ngang và thẻ món bo góc." },
  { id: "modern", label: "Hiện đại", description: "Chữ đậm, thẻ món nổi khối, nút bo tròn." },
  { id: "cozy", label: "Ấm cúng", description: "Nền kem, chữ có chân, viền nâu nhẹ." },
  { id: "minimal", label: "Tối giản", description: "Nền trắng, viền mảnh, không đổ bóng." },
  // Added by migration 202611300006.
  { id: "bold", label: "Năng động", description: "Viền đen, chữ hoa đậm — ăn vặt, đường phố." },
  { id: "fresh", label: "Tươi mát", description: "Bo tròn, nền nhạt — trà, nước ép, healthy." },
  { id: "classic", label: "Truyền thống", description: "Giấy ngà, chữ có chân — phở, cơm nhà, đặc sản." },
] as const;

export type StorefrontStyle = (typeof storefrontStyles)[number]["id"];

export function isStorefrontStyle(value: unknown): value is StorefrontStyle {
  return storefrontStyles.some((style) => style.id === value);
}

/**
 * Styles a shop owner can pick on the Giao diện page (decided 2026-12-09). The other styles still
 * render for a store that already has one, but can no longer be chosen or saved.
 */
export const selectableStorefrontStyles = storefrontStyles.filter((style) => style.id === "original" || style.id === "classic");
export function isSelectableStorefrontStyle(value: unknown): value is StorefrontStyle {
  return selectableStorefrontStyles.some((style) => style.id === value);
}

/** Styles a Theme Studio manifest may use: the database manifest validators list only these four. */
export const themeStudioStyles = storefrontStyles.filter((style) => ["original", "modern", "cozy", "minimal"].includes(style.id));
export function isThemeStudioStyle(value: unknown): value is StorefrontStyle {
  return themeStudioStyles.some((style) => style.id === value);
}

export const storefrontSectionIds = ["hero", "menu", "reviews", "story"] as const;
export type StorefrontSection = (typeof storefrontSectionIds)[number];

export const storefrontSections: { id: StorefrontSection; label: string; description: string; required?: boolean }[] = [
  { id: "hero", label: "Banner cửa hàng", description: "Hiển thị trọn ảnh bìa ở phần banner." },
  { id: "menu", label: "Thực đơn", description: "Danh sách món khách có thể chọn và đặt.", required: true },
  { id: "reviews", label: "Đánh giá", description: "Nhận xét đã được cửa hàng duyệt." },
  { id: "story", label: "Giới thiệu cửa hàng", description: "Lời nhắn và thông tin về quán." },
];

export const layoutPresets = [
  {
    id: "classic",
    label: "Cân bằng",
    description: "Banner trước, tiếp đến là thực đơn.",
    sectionOrder: ["hero", "menu", "reviews", "story"],
  },
  {
    id: "menu-first",
    label: "Thực đơn trước",
    description: "Đưa món ăn lên đầu để khách chọn nhanh.",
    sectionOrder: ["menu", "hero", "reviews", "story"],
  },
  {
    id: "story-first",
    label: "Giới thiệu trước",
    description: "Kể về cửa hàng trước khi khách xem món.",
    sectionOrder: ["hero", "story", "menu", "reviews"],
  },
] as const;

export type StorefrontLayoutPreset = (typeof layoutPresets)[number]["id"];

export const defaultSectionOrder: StorefrontSection[] = ["hero", "menu", "reviews", "story"];

export function isStoreThemePreset(value: string): value is StoreThemePreset {
  return storeThemes.some((theme) => theme.id === value);
}

/** A colour allowed in a Theme Studio manifest (see themeStudioPresets). */
export function isThemeStudioPreset(value: string): value is StoreThemePreset {
  return themeStudioPresets.some((theme) => theme.id === value);
}

export function isStorefrontLayoutPreset(value: string): value is StorefrontLayoutPreset {
  return layoutPresets.some((layout) => layout.id === value);
}

export function isStorefrontSection(value: unknown): value is StorefrontSection {
  return typeof value === "string" && storefrontSectionIds.includes(value as StorefrontSection);
}

export function normalizeSectionOrder(value: unknown): StorefrontSection[] {
  if (!Array.isArray(value)) return [...defaultSectionOrder];
  const requested = value.filter(isStorefrontSection);
  const unique = [...new Set(requested)];
  return [...unique, ...defaultSectionOrder.filter((section) => !unique.includes(section))];
}

export function normalizeHiddenSections(value: unknown): StorefrontSection[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isStorefrontSection).filter((section) => section !== "menu"))];
}
