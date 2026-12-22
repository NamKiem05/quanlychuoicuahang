/**
 * Seasonal themes (migration 202612210004): a layer of colours, pictures and light effects the
 * platform puts over its surfaces for a period. Shared by the admin pages and the preview; the
 * database checks the same rules again (seasonal_theme_config_valid).
 */

export const seasonalKinds = {
  tet: "Tết Nguyên Đán",
  christmas: "Giáng sinh",
  valentine: "Valentine",
  halloween: "Halloween",
  mid_autumn: "Trung thu",
  black_friday: "Black Friday",
  womens_day: "Quốc tế Phụ nữ",
  custom: "Sự kiện khác",
} as const;
export type SeasonalKind = keyof typeof seasonalKinds;

export const seasonalColorKeys = ["primary", "secondary", "accent", "button", "background", "surface", "text", "border", "price", "section_title", "tabbar"] as const;
export type SeasonalColorKey = (typeof seasonalColorKeys)[number];
export const seasonalColorLabels: Record<SeasonalColorKey, { label: string; hint: string; fallback: string }> = {
  primary: { label: "Màu chính", hint: "Đầu trang, mục đang chọn", fallback: "#2563EB" },
  secondary: { label: "Màu phụ", hint: "Chữ phụ trên nền màu chính", fallback: "#64748B" },
  accent: { label: "Màu nhấn", hint: "Huy hiệu, điểm nhấn nhỏ", fallback: "#F59E0B" },
  button: { label: "Màu nút", hint: "Nút chính (chữ trắng)", fallback: "#2563EB" },
  background: { label: "Màu nền", hint: "Nền trang", fallback: "#F8FAFC" },
  surface: { label: "Màu thẻ", hint: "Nền thẻ quán, thẻ món", fallback: "#FFFFFF" },
  text: { label: "Màu chữ", hint: "Chữ chính; trên app: tên món, tên quán, danh mục ở trang chủ", fallback: "#1E293B" },
  price: { label: "Màu giá", hint: "Giá món ở trang chủ app", fallback: "#2563EB" },
  border: { label: "Màu viền", hint: "Đường viền, đường kẻ", fallback: "#E2E8F0" },
  tabbar: { label: "Màu thanh menu", hint: "Thanh menu dưới cùng app. Chữ và biểu tượng tự đổi sáng/tối cho dễ đọc", fallback: "#FFFFFF" },
  section_title: { label: "Màu chữ tiêu đề mục", hint: "Tiêu đề trên khung có ảnh nền (app). Trống: chữ tối trên nhãn trắng", fallback: "#1E293B" },
};

export const seasonalImageKeys = ["thumbnail", "banner", "logo", "decoration", "background", "icon", "illustration",
  "scene", "section_badge", "section_badge_2", "section_badge_3", "edge", "divider", "tabbar", "box_background", "corner_left", "corner_right",
  "tabbar_background", "tab_home", "tab_favorites", "tab_orders", "tab_notifications", "tab_account"] as const;
export type SeasonalImageKey = (typeof seasonalImageKeys)[number];
export const seasonalImageLabels: Record<SeasonalImageKey, { label: string; hint: string; ratio: string; fit: "cover" | "contain" }> = {
  thumbnail: { label: "Ảnh đại diện", hint: "Hiện trong danh sách chủ đề", ratio: "16 / 9", fit: "cover" },
  banner: { label: "Banner trang chủ", hint: "Ảnh ngang ở đầu trang chủ, tỉ lệ 2:1", ratio: "2 / 1", fit: "cover" },
  logo: { label: "Logo sự kiện", hint: "Thay logo trên đầu trang trong thời gian sự kiện, ảnh vuông", ratio: "1 / 1", fit: "contain" },
  decoration: { label: "Hình trang trí đầu trang", hint: "Ảnh PNG/WebP nền trong suốt, đặt ở góc phải đầu trang", ratio: "3 / 1", fit: "contain" },
  background: { label: "Hình nền trang chủ", hint: "Ảnh dọc (vd 1080×1920) phủ cả trang chủ app; banner, danh mục, thẻ quán và thẻ món nằm đè lên, ảnh đứng yên khi cuộn. Nên dùng ảnh nhạt, ít chi tiết để chữ dễ đọc", ratio: "9 / 16", fit: "cover" },
  icon: { label: "Biểu tượng", hint: "Biểu tượng nhỏ cạnh lời chào", ratio: "1 / 1", fit: "contain" },
  illustration: { label: "Ảnh minh họa", hint: "Dùng ở trang trống (giỏ hàng trống, chưa có đơn)", ratio: "4 / 3", fit: "contain" },
  box_background: { label: "Hình nền khung mục", hint: "Ảnh ngang (vd 1200×600) làm nền bên trong các khung trên trang chủ app: khung món, khung quán, khung danh mục. Thẻ món và thẻ quán nằm trên ảnh, nên dùng ảnh nhạt", ratio: "2 / 1", fit: "cover" },
  scene: { label: "Ảnh nền đầu trang", hint: "Ảnh ngang (vd 1200×600) nằm dưới địa chỉ, ô tìm kiếm và thanh trạng thái: làng tuyết, phố Tết… Khung đầu trang co giãn theo tỉ lệ ảnh (cao tối đa 40% màn hình) và thu lại khi cuộn. Phần trên ảnh nên thoáng để chữ dễ đọc", ratio: "2 / 1", fit: "cover" },
  section_badge: { label: "Huy hiệu tiêu đề mục 1", hint: "PNG nền trong suốt, vuông (vd 240×240): chuông, hộp quà… gắn ở góc tiêu đề mỗi mục", ratio: "1 / 1", fit: "contain" },
  section_badge_2: { label: "Huy hiệu tiêu đề mục 2", hint: "Không bắt buộc. Có 2–3 huy hiệu thì các mục dùng lần lượt", ratio: "1 / 1", fit: "contain" },
  section_badge_3: { label: "Huy hiệu tiêu đề mục 3", hint: "Không bắt buộc", ratio: "1 / 1", fit: "contain" },
  edge: { label: "Viền trang trí", hint: "Dải PNG trong suốt thấp, lặp ngang (vd 400×40): tuyết đọng, dây hoa… phủ lên mép trên tiêu đề mục", ratio: "10 / 1", fit: "contain" },
  divider: { label: "Ảnh giữa các mục", hint: "PNG trong suốt, ngang 4:1 (vd 1200×300): xe tuần lộc, đèn lồng… hiện một lần giữa trang chủ", ratio: "4 / 1", fit: "contain" },
  corner_left: { label: "Ảnh góc trên trái khung", hint: "PNG nền trong suốt, vuông (vd 200×200): chuông, ngôi sao… nằm ở góc trên bên trái mọi khung mục, nhô nhẹ ra ngoài mép", ratio: "1 / 1", fit: "contain" },
  corner_right: { label: "Ảnh góc trên phải khung", hint: "PNG nền trong suốt, vuông (vd 200×200): hộp quà, người tuyết… nằm ở góc trên bên phải mọi khung mục", ratio: "1 / 1", fit: "contain" },
  tabbar_background: { label: "Ảnh nền thanh menu", hint: "Ảnh ngang dài (vd 1200×180) phủ cả thanh menu dưới cùng. Nên dùng ảnh nhạt hoặc đặt thêm Màu thanh menu để chữ dễ đọc", ratio: "8 / 1", fit: "cover" },
  tab_home: { label: "Biểu tượng tab Trang chủ", hint: "PNG nền trong suốt, vuông (vd 96×96): cây thông, ngôi nhà tuyết. Thay biểu tượng của tab này", ratio: "1 / 1", fit: "contain" },
  tab_favorites: { label: "Biểu tượng tab Yêu thích", hint: "PNG nền trong suốt, vuông (vd 96×96): trái tim, ngôi sao. Thay biểu tượng của tab này", ratio: "1 / 1", fit: "contain" },
  tab_orders: { label: "Biểu tượng tab Đơn hàng", hint: "PNG nền trong suốt, vuông (vd 96×96): hộp quà, túi quà. Thay biểu tượng của tab này", ratio: "1 / 1", fit: "contain" },
  tab_notifications: { label: "Biểu tượng tab Thông báo", hint: "PNG nền trong suốt, vuông (vd 96×96): chuông Noel. Thay biểu tượng của tab này", ratio: "1 / 1", fit: "contain" },
  tab_account: { label: "Biểu tượng tab Tài khoản", hint: "PNG nền trong suốt, vuông (vd 96×96): ông già Noel, người tuyết. Thay biểu tượng của tab này", ratio: "1 / 1", fit: "contain" },
  tabbar: { label: "Trang trí thanh tab", hint: "Dải PNG trong suốt ngang 8:1 (vd 1200×150) nằm trên mép thanh tab dưới cùng", ratio: "8 / 1", fit: "contain" },
};

/** Home section types the app draws inside a box, so they can take their own box picture. */
export const seasonalBoxedSectionTypes = ["categories", "time_based", "featured_products", "best_selling_products", "for_you",
  "discounted_products", "popular_stores", "new_stores", "favorite_stores", "recent_stores"] as const;
export const SEASONAL_SECTION_CODE = /^[a-z][a-z0-9_]{1,59}$/;
export const SEASONAL_SECTION_IMAGES_MAX = 40;
/** Form and upload key of a section's box picture: "box-<code>" (codes have no "-", so no clash with picture keys). */
/** A home section's own pictures: its box background and its two top-corner pictures, each its own config map. */
export const seasonalSectionSlots = { box: "section_images", cornerl: "section_corner_left", cornerr: "section_corner_right" } as const;
export type SeasonalSectionSlot = keyof typeof seasonalSectionSlots;
/** Colours a home section can set for itself: its title, its cards' text and its prices. */
export const seasonalSectionColorMaps = ["section_title_colors", "section_text_colors", "section_price_colors"] as const;
/** The form and upload key of a section picture, e.g. box-featured_products or cornerl-categories. */
export const sectionImageKey = (code: string, slot: SeasonalSectionSlot = "box") => `${slot}-${code}`;
export function sectionSlotOf(key: string): { slot: SeasonalSectionSlot; code: string } | null {
  const match = /^(box|cornerl|cornerr)-(.+)$/.exec(key);
  return match && SEASONAL_SECTION_CODE.test(match[2]) ? { slot: match[1] as SeasonalSectionSlot, code: match[2] } : null;
}
export const sectionCodeOf = (key: string) => sectionSlotOf(key)?.code ?? null;

/** Pictures shown small on the app (stickers, corners, tab icons): kept at 256 px. */
const SMALL_PICTURES = new Set<string>(["logo", "icon", "corner_left", "corner_right", "section_badge", "section_badge_2", "section_badge_3",
  "tab_home", "tab_favorites", "tab_orders", "tab_notifications", "tab_account"]);

/**
 * The longest side, in pixels, a theme picture is stored at: about what a phone shows (1080 px wide
 * screens), no more. A bigger picture only costs the customer data and makes the app stutter.
 */
export function seasonalImageMaxSide(key: string): number {
  const slot = sectionSlotOf(key)?.slot;
  if (slot) return slot === "box" ? 1080 : 256;
  if (SMALL_PICTURES.has(key)) return 256;
  if (key === "decoration") return 384;
  if (key === "thumbnail") return 720;
  // The wallpaper is tall: 1080 × 1920 fits.
  if (key === "background") return 1920;
  return 1080;
}
export type SeasonalSection = { code: string; title: string; type: string; active: boolean };

export const seasonalEffectKeys = ["snow", "apricot_blossom", "peach_blossom", "fireworks", "hearts", "sparkle"] as const;
export type SeasonalEffectKey = (typeof seasonalEffectKeys)[number];
export const seasonalEffectLabels: Record<SeasonalEffectKey, string> = {
  snow: "Tuyết rơi",
  apricot_blossom: "Hoa mai rơi",
  peach_blossom: "Hoa đào rơi",
  fireworks: "Pháo hoa",
  hearts: "Trái tim bay",
  sparkle: "Ánh sáng lấp lánh",
};
export const seasonalIntensityLabels = { 1: "Nhẹ", 2: "Vừa", 3: "Nhiều" } as const;
export type SeasonalIntensity = 1 | 2 | 3;

export type SeasonalConfig = {
  colors?: Partial<Record<SeasonalColorKey, string>>;
  images?: Partial<Record<SeasonalImageKey, string>>;
  /** Box picture per home section code; the app falls back to images.box_background. */
  section_images?: Record<string, string>;
  section_corner_left?: Record<string, string>;
  section_corner_right?: Record<string, string>;
  /** Title colour per home section code on a box picture; wins over colors.section_title. */
  section_title_colors?: Record<string, string>;
  /** Card text and price colours per home section code; win over colors.text and colors.price. */
  section_text_colors?: Record<string, string>;
  section_price_colors?: Record<string, string>;
  effects?: Partial<Record<SeasonalEffectKey, { enabled: boolean; intensity: SeasonalIntensity }>>;
  greeting?: string;
};

export const seasonalAudiences = {
  app: "App GrowFood",
  stores: "Website cửa hàng (quán tự chọn tham gia)",
  all: "App và website cửa hàng",
} as const;
export type SeasonalAudience = keyof typeof seasonalAudiences;

export type SeasonalThemeRow = {
  id: string;
  code: string;
  name: string;
  kind: SeasonalKind;
  draft: SeasonalConfig;
  published: SeasonalConfig | null;
  revision: number;
  activation: "auto" | "manual";
  starts_at: string | null;
  ends_at: string | null;
  manual_active: boolean;
  time_zone: string;
  paused: boolean;
  priority: number;
  audience: SeasonalAudience;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
};

export const SEASONAL_THEME_COLUMNS =
  "id, code, name, kind, draft, published, revision, activation, starts_at, ends_at, manual_active, time_zone, paused, priority, audience, created_by, updated_by, created_at, updated_at, published_at";

/** Ready-made starting points; the admin can change everything afterwards. */
export const seasonalPresets: Record<SeasonalKind, SeasonalConfig> = {
  tet: { greeting: "Chúc mừng năm mới", colors: { primary: "#C8102E", secondary: "#FCE7B2", accent: "#F5B700", button: "#C8102E", background: "#FFF8F0", surface: "#FFFFFF", text: "#2B1B17", border: "#F1D9C4", price: "#C8102E" }, effects: { apricot_blossom: { enabled: true, intensity: 2 } } },
  christmas: { greeting: "Giáng sinh an lành", colors: { primary: "#B91C1C", secondary: "#DCFCE7", accent: "#15803D", button: "#B91C1C", background: "#F8FAF5", surface: "#FFFFFF", text: "#1F2A1F", border: "#E3E8DD", price: "#B91C1C" }, effects: { snow: { enabled: true, intensity: 2 } } },
  valentine: { greeting: "Valentine ngọt ngào", colors: { primary: "#DB2777", secondary: "#FCE7F3", accent: "#F472B6", button: "#BE185D", background: "#FFF5F8", surface: "#FFFFFF", text: "#3B1A2A", border: "#F7D6E3", price: "#DB2777" }, effects: { hearts: { enabled: true, intensity: 1 } } },
  halloween: { greeting: "Halloween vui vẻ", colors: { primary: "#C2410C", secondary: "#FFEDD5", accent: "#7C3AED", button: "#C2410C", background: "#FFF8F1", surface: "#FFFFFF", text: "#1C1917", border: "#F3DCC7", price: "#C2410C" }, effects: { sparkle: { enabled: true, intensity: 1 } } },
  mid_autumn: { greeting: "Trung thu đoàn viên", colors: { primary: "#B45309", secondary: "#FEF3C7", accent: "#D97706", button: "#B45309", background: "#FFFBEB", surface: "#FFFFFF", text: "#292524", border: "#F3E3C0", price: "#B45309" }, effects: { sparkle: { enabled: true, intensity: 1 } } },
  black_friday: { greeting: "Black Friday giảm sâu", colors: { primary: "#111827", secondary: "#E5E7EB", accent: "#F59E0B", button: "#111827", background: "#F9FAFB", surface: "#FFFFFF", text: "#111827", border: "#E5E7EB", price: "#111827" } },
  womens_day: { greeting: "Chúc mừng ngày 8/3", colors: { primary: "#BE185D", secondary: "#FCE7F3", accent: "#F59E0B", button: "#BE185D", background: "#FFF7FA", surface: "#FFFFFF", text: "#3B1A2A", border: "#F5D5E2", price: "#BE185D" }, effects: { peach_blossom: { enabled: true, intensity: 1 } } },
  custom: {},
};

const HEX = /^#[0-9a-f]{6}$/i;
const IMAGE_PATH = /^seasonal\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;
export const SEASONAL_CODE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const isSeasonalImagePath = (value: unknown): value is string => typeof value === "string" && IMAGE_PATH.test(value);

/** The same rules as seasonal_theme_config_valid, so the form explains a refusal before the database does. */
export function seasonalConfigProblem(config: SeasonalConfig): string | null {
  for (const [key, value] of Object.entries(config.colors ?? {})) {
    if (!(seasonalColorKeys as readonly string[]).includes(key) || !HEX.test(String(value))) return "Màu phải có dạng #RRGGBB.";
  }
  for (const [key, value] of Object.entries(config.images ?? {})) {
    if (!(seasonalImageKeys as readonly string[]).includes(key) || !isSeasonalImagePath(value)) return "Ảnh không hợp lệ.";
  }
  for (const map of Object.values(seasonalSectionSlots)) {
    const sectionImages = Object.entries(config[map] ?? {});
    if (sectionImages.length > SEASONAL_SECTION_IMAGES_MAX) return "Quá nhiều ảnh riêng của mục.";
    for (const [code, value] of sectionImages) {
      if (!SEASONAL_SECTION_CODE.test(code) || !isSeasonalImagePath(value)) return "Ảnh không hợp lệ.";
    }
  }
  for (const map of seasonalSectionColorMaps) {
    const sectionColors = Object.entries(config[map] ?? {});
    if (sectionColors.length > SEASONAL_SECTION_IMAGES_MAX) return "Quá nhiều màu riêng của mục.";
    for (const [code, value] of sectionColors) {
      if (!SEASONAL_SECTION_CODE.test(code) || !HEX.test(String(value))) return "Màu phải có dạng #RRGGBB.";
    }
  }
  for (const [key, value] of Object.entries(config.effects ?? {})) {
    if (!(seasonalEffectKeys as readonly string[]).includes(key) || typeof value?.enabled !== "boolean" || ![1, 2, 3].includes(value.intensity)) return "Hiệu ứng không hợp lệ.";
  }
  if (config.greeting !== undefined && (config.greeting.length > 60 || /[<>]/.test(config.greeting))) return "Lời chào tối đa 60 ký tự và không chứa dấu < >.";
  return null;
}

/** Public address of a picture in platform-assets. */
export function seasonalAssetUrl(path: string | null | undefined, base = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!isSeasonalImagePath(path) || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/platform-assets/${path}`;
}

export type SeasonalStatus = { key: "draft" | "paused" | "off" | "scheduled" | "live" | "ended"; label: string; tone: "on" | "off" | "wait" };

/** Where a theme stands now, from its schedule (the same rule as seasonal_theme_is_live). */
export function seasonalStatus(theme: Pick<SeasonalThemeRow, "published" | "paused" | "activation" | "manual_active" | "starts_at" | "ends_at">, now = Date.now()): SeasonalStatus {
  if (!theme.published) return { key: "draft", label: "Bản nháp", tone: "off" };
  if (theme.paused) return { key: "paused", label: "Tạm dừng", tone: "off" };
  if (theme.activation === "manual") return theme.manual_active ? { key: "live", label: "Đang chạy", tone: "on" } : { key: "off", label: "Đã tắt", tone: "off" };
  if (theme.starts_at && now < Date.parse(theme.starts_at)) return { key: "scheduled", label: "Đã lên lịch", tone: "wait" };
  if (theme.ends_at && now >= Date.parse(theme.ends_at)) return { key: "ended", label: "Đã kết thúc", tone: "off" };
  return { key: "live", label: "Đang chạy", tone: "on" };
}

/** Same value whatever the key order (JSON from the database is not ordered). */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  return value;
}
export const hasUnpublishedSeasonalChanges = (theme: Pick<SeasonalThemeRow, "draft" | "published">) =>
  !theme.published || JSON.stringify(canonical(theme.draft)) !== JSON.stringify(canonical(theme.published));

/** Themes on auto schedules whose windows overlap and that reach the same audience. */
export function seasonalOverlaps(themes: SeasonalThemeRow[]): Map<string, string[]> {
  const reaches = (a: SeasonalAudience, b: SeasonalAudience) => a === "all" || b === "all" || a === b;
  const scheduled = themes.filter((theme) => theme.published && !theme.paused && theme.activation === "auto" && theme.starts_at && theme.ends_at);
  const overlaps = new Map<string, string[]>();
  for (const a of scheduled) for (const b of scheduled) {
    if (a.id === b.id || !reaches(a.audience, b.audience)) continue;
    if (Date.parse(a.starts_at!) < Date.parse(b.ends_at!) && Date.parse(b.starts_at!) < Date.parse(a.ends_at!)) {
      overlaps.set(a.id, [...(overlaps.get(a.id) ?? []), b.name]);
    }
  }
  return overlaps;
}

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((index) => {
      const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  if (!HEX.test(a) || !HEX.test(b)) return 21;
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** White or dark text, whichever reads better on a background colour (badges on the accent colour). */
export const readableOn = (background: string) => (contrastRatio("#FFFFFF", background) >= 4.5 ? "#FFFFFF" : "#1E293B");

const vnDateTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** An instant as the value of a datetime-local input, in Vietnam time. */
export const toVietnamInput = (iso: string | null) => (iso ? vnDateTime.format(new Date(iso)).replace(" ", "T") : "");
/** A datetime-local value typed in Vietnam time (UTC+7, no daylight saving) as an ISO instant. */
export function fromVietnamInput(value: FormDataEntryValue | null): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return null;
  const date = new Date(`${text}:00+07:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
