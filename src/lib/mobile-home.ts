// The customer app's home page as configured by platform admins (/admin/content/mobile-home):
// sections in public.homepage_sections, hand-picked items in homepage_section_items and the
// ranking weights in recommendation_settings (migrations 202612170001…0005). The app gets the
// resolved page from get_mobile_homepage; nothing here runs in the app.
// Admins edit the draft; "Xuất bản" copies the whole draft to the published tables the app reads
// and records a version (202612170006). Each section's own draft flag keeps it out of a publish.

export const sectionTypes = {
  banners: { label: "Banner quảng cáo", kind: "banner", items: "banner", note: "Banner do bạn thêm; chưa có thì dùng ảnh bìa các quán gần khách (khi bật dự phòng)." },
  categories: { label: "Danh mục món ăn", kind: "category", items: "category", note: "Ô danh mục: mở một ngành hàng (danh sách quán thuộc ngành) hoặc tìm kiếm theo từ khóa. Gỡ ô không xóa ngành hàng gốc." },
  featured_products: { label: "Món nổi bật", kind: "product", items: "product", note: "Món chọn tay (thủ công, kết hợp) rồi món xếp hạng theo trọng số (tự động, kết hợp)." },
  featured_stores: { label: "Cửa hàng nổi bật", kind: "store", items: "store", note: "Quán chọn tay (thủ công, kết hợp) rồi quán được chấm điểm cao và đặt nhiều (tự động, kết hợp)." },
  favorite_products: { label: "Món yêu thích của khách", kind: "product", items: null, note: "Món khách đã thả tim, mới nhất trước. Chỉ khách đăng nhập." },
  favorite_stores: { label: "Quán yêu thích của khách", kind: "store", items: null, note: "Quán khách đã thả tim. Khách chưa đăng nhập: app lấy từ máy (bật \"Khách vãng lai dùng dữ liệu trên máy\")." },
  recent_stores: { label: "Quán đã xem", kind: "store", items: null, note: "Quán khách mở gần đây, không trùng. Khách chưa đăng nhập: app lấy từ máy." },
  nearby_stores: { label: "Quán gần bạn", kind: "store", items: null, note: "Quán trong bán kính quanh địa chỉ giao hàng, quán đang mở trước. Cần vị trí của khách." },
  popular_stores: { label: "Quán được yêu thích", kind: "store", items: null, note: "Quán đang mở, điểm đánh giá cao và nhiều đơn 30 ngày." },
  best_selling_products: { label: "Món bán chạy", kind: "product", items: null, note: "Số lượng bán thành công trong 24 giờ, 7 ngày hoặc 30 ngày (không tính đơn hủy, hoàn tiền toàn bộ)." },
  discounted_products: { label: "Món đang giảm giá", kind: "product", items: null, note: "Món có giá khuyến mãi thấp hơn giá gốc ở quán đang mở." },
  for_you: { label: "Dành riêng cho bạn", kind: "product", items: null, note: "Theo món, quán, danh mục, tìm kiếm và khoảng giá khách hay chọn; thiếu dữ liệu thì dùng món phổ biến quanh khách." },
  new_stores: { label: "Cửa hàng mới", kind: "store", items: null, note: "Quán mới hoạt động trong số ngày cấu hình, có nhãn \"Mới\"." },
  reorder: { label: "Đặt lại món quen", kind: "product", items: null, note: "Món khách từng đặt thành công, giá hôm nay. Chỉ khách đăng nhập." },
  time_based: { label: "Gợi ý theo khung giờ", kind: "product", items: null, note: "Tiêu đề và từ khóa theo khung giờ hiện tại (có thể qua nửa đêm)." },
  vouchers: { label: "Mã giảm giá", kind: "voucher", items: null, note: "Mã công khai của các quán quanh khách." },
  all_stores: { label: "Tất cả cửa hàng", kind: "store", items: null, note: "Danh sách quán có bộ lọc Gần tôi / Bán chạy / Đánh giá của app." },
  promo_stores: { label: "Cửa hàng đang khuyến mãi", kind: "store", items: null, note: "Quán quanh khách có món đang giảm giá hoặc mã công khai, quán đang mở trước; tính lúc khách mở app." },
  today_promotions: { label: "Khuyến mãi hôm nay", kind: "voucher", items: "promotion", note: "Chiến dịch GrowDesk do bạn nhập (chỉ để hiển thị, không tạo mã áp dụng được), rồi mã công khai của các quán quanh khách. App ghi rõ \"GrowDesk\" hay \"Của quán\"." },
  custom_content: { label: "Nội dung tùy chỉnh", kind: "content", items: null, note: "Một khối chữ thuần, ảnh và một nút bấm. Không nhận HTML." },
} as const;
export type SectionType = keyof typeof sectionTypes;
export const isSectionType = (value: unknown): value is SectionType => typeof value === "string" && Object.hasOwn(sectionTypes, value);

export const dataSources = {
  manual: "Thủ công", automatic: "Tự động", personalized: "Cá nhân hóa",
  location_based: "Theo vị trí", time_based: "Theo khung giờ", hybrid: "Kết hợp",
} as const;
export type DataSource = keyof typeof dataSources;

export const layoutTypes = {
  horizontal_scroll: "Cuộn ngang", vertical_list: "Danh sách dọc", grid_2_columns: "Lưới 2 cột",
  grid_3_columns: "Lưới 3 cột", banner_slider: "Banner trượt", category_grid: "Lưới danh mục",
  featured_card: "Thẻ nổi bật", store_list: "Danh sách quán", product_list: "Danh sách món (xếp hạng)",
} as const;
export type LayoutType = keyof typeof layoutTypes;

/** Layouts the app draws for each kind of item. */
export const layoutsFor: Record<(typeof sectionTypes)[SectionType]["kind"], LayoutType[]> = {
  banner: ["banner_slider"],
  category: ["category_grid"],
  product: ["horizontal_scroll", "grid_2_columns", "grid_3_columns", "product_list", "vertical_list"],
  store: ["store_list", "vertical_list", "horizontal_scroll", "featured_card"],
  voucher: ["horizontal_scroll"],
  content: ["featured_card"],
};

/** Data sources that make sense for each type (the resolver ignores the others). */
export const sourcesFor: Record<SectionType, DataSource[]> = {
  banners: ["manual"], categories: ["manual"],
  featured_products: ["hybrid", "manual", "automatic"], featured_stores: ["hybrid", "manual", "automatic"],
  favorite_products: ["personalized"], favorite_stores: ["personalized"], recent_stores: ["personalized"], reorder: ["personalized"],
  for_you: ["personalized"], nearby_stores: ["location_based"], vouchers: ["location_based"], all_stores: ["location_based"],
  popular_stores: ["automatic"], best_selling_products: ["automatic"], discounted_products: ["automatic"], new_stores: ["automatic"],
  time_based: ["time_based"],
  promo_stores: ["location_based"], today_promotions: ["hybrid"], custom_content: ["manual"],
};

export const audiences = {
  all: "Mọi khách", guest: "Khách chưa đăng nhập", signed_in: "Khách đã đăng nhập",
  new_customer: "Khách đăng nhập chưa có đơn thành công", returning: "Khách đã từng đặt thành công",
} as const;
export type Audience = keyof typeof audiences;

export const categoryIcons = {
  food: "Đồ ăn", drink: "Đồ uống", coffee: "Cà phê", fastfood: "Đồ ăn nhanh", noodle: "Bún, phở",
  cake: "Bánh ngọt", snack: "Ăn vặt", all: "Xem tất cả",
} as const;

export const targetTypes = {
  store: "Mở cửa hàng (slug)", product: "Mở món (slug-quán/id-món)", search: "Tìm kiếm (từ khóa)",
  category: "Danh mục (từ khóa)", business_category: "Ngành hàng (danh sách quán)", promotion: "Trang ưu đãi", url: "Trang web (https://)",
} as const;
export type TargetType = keyof typeof targetTypes;

export type HomeSection = {
  id: string; code: string; title: string; subtitle: string; description: string;
  section_type: SectionType; data_source: DataSource; layout_type: LayoutType;
  icon: string | null; background_color: string | null; text_color: string | null;
  sort_order: number; item_limit: number; minimum_items: number; is_active: boolean;
  status: "draft" | "published"; hide_if_empty: boolean; requires_login: boolean; show_view_all: boolean;
  start_at: string | null; end_at: string | null; province_codes: number[] | null; audience: Audience;
  settings: Record<string, unknown>; updated_at: string;
};
export const sectionColumns = "id, code, title, subtitle, description, section_type, data_source, layout_type, icon, background_color, text_color, sort_order, item_limit, minimum_items, is_active, status, hide_if_empty, requires_login, show_view_all, start_at, end_at, province_codes, audience, settings, updated_at";

export type HomeSectionItem = {
  id: string; item_type: "product" | "store" | "banner" | "category" | "promotion"; product_id: string | null; store_id: string | null;
  title: string | null; subtitle: string | null; tag: string | null; image_url: string | null; icon: string | null;
  tint: string | null; soft: string | null; target_type: TargetType | null; target_value: string | null;
  sort_order: number; is_active: boolean; start_at: string | null; end_at: string | null;
};
export const itemColumns = "id, item_type, product_id, store_id, title, subtitle, tag, image_url, icon, tint, soft, target_type, target_value, sort_order, is_active, start_at, end_at";

export type RankingSettings = {
  sales_weight: number; rating_weight: number; view_weight: number; distance_weight: number;
  favorite_weight: number; promotion_weight: number; per_store_cap: number; default_radius_m: number;
  new_store_days: number; recent_store_limit: number; updated_at: string;
};
export const rankingColumns = "sales_weight, rating_weight, view_weight, distance_weight, favorite_weight, promotion_weight, per_store_cap, default_radius_m, new_store_days, recent_store_limit, updated_at";
export const weightFields = [
  ["sales_weight", "Số lượng bán"], ["rating_weight", "Đánh giá"], ["view_weight", "Lượt xem"],
  ["distance_weight", "Khoảng cách"], ["favorite_weight", "Lượt yêu thích"], ["promotion_weight", "Mức khuyến mãi"],
] as const;

/**
 * Settings keys each type reads, besides the common ones (view_all, empty_text, dedupe, radius_m)
 * that have their own fields. Anything else in the "Cài đặt riêng" box is refused.
 */
export const specialSettings: Partial<Record<SectionType, Record<string, string>>> = {
  banners: { fallback: "\"store_banners\": chưa có banner thì dùng ảnh bìa quán gần khách" },
  featured_products: { weights: "trọng số riêng {\"sales\":0.35,\"rating\":0.2,\"view\":0.15,\"distance\":0.15,\"favorite\":0.1,\"promotion\":0.05}" },
  for_you: { weights: "trọng số riêng, như Món nổi bật" },
  favorite_stores: { guest_local: "true: khách chưa đăng nhập dùng dữ liệu trên máy" },
  recent_stores: { guest_local: "true: khách chưa đăng nhập dùng dữ liệu trên máy" },
  nearby_stores: { sort: "\"rating\": xếp theo đánh giá thay vì khoảng cách", require_delivery: "true: chỉ quán giao được tới khách" },
  best_selling_products: { window: "\"24h\", \"7d\" hoặc \"30d\"" },
  new_stores: { days: "số ngày được coi là quán mới (1–365)" },
  time_based: { timezone: "múi giờ, ví dụ \"Asia/Ho_Chi_Minh\"", slots: "[{\"from\":\"06:00\",\"to\":\"10:00\",\"title\":\"…\",\"subtitle\":\"…\",\"keywords\":[\"phở\"]}]" },
};
/** Keys of a custom_content section, edited with their own fields. */
export const contentKeys = ["body", "image_url", "button_label", "target_type", "target_value"] as const;
const commonKeys: string[] = ["view_all", "empty_text", "dedupe", "radius_m", ...contentKeys];

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const stringList = (value: unknown, max: number) => Array.isArray(value) && value.length > 0 && value.length <= max && value.every((item) => typeof item === "string" && item.trim().length > 0 && item.length <= 40);

/** Checks the type-specific settings; returns a reason in Vietnamese or null when valid. */
export function settingsProblem(type: SectionType, settings: Record<string, unknown>): string | null {
  const allowed = specialSettings[type] ?? {};
  for (const [key, value] of Object.entries(settings)) {
    if (commonKeys.includes(key)) continue;
    if (!Object.hasOwn(allowed, key)) return `Khóa "${key}" không dùng cho loại mục này.`;
    switch (key) {
      case "fallback": if (value !== "store_banners" && value !== null) return "fallback chỉ nhận \"store_banners\"."; break;
      case "guest_local": case "require_delivery": if (typeof value !== "boolean") return `${key} phải là true hoặc false.`; break;
      case "sort": if (value !== "rating") return "sort chỉ nhận \"rating\" (bỏ khóa này để xếp theo khoảng cách)."; break;
      case "window": if (!["24h", "7d", "30d"].includes(String(value))) return "window chỉ nhận \"24h\", \"7d\" hoặc \"30d\"."; break;
      case "days": if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 365) return "days phải là số nguyên 1–365."; break;
      case "timezone": if (typeof value !== "string" || !/^[A-Za-z_]+\/[A-Za-z_]+$/.test(value)) return "timezone không hợp lệ."; break;
      case "weights": {
        if (!value || typeof value !== "object" || Array.isArray(value)) return "weights phải là một đối tượng.";
        const names = ["sales", "rating", "view", "distance", "favorite", "promotion"];
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.some(([name, weight]) => !names.includes(name) || typeof weight !== "number" || weight < 0 || weight > 1)) return "weights chỉ gồm sales, rating, view, distance, favorite, promotion, mỗi giá trị 0–1.";
        const sum = entries.reduce((total, [, weight]) => total + (weight as number), 0);
        if (entries.length !== names.length || Math.abs(sum - 1) > 0.001) return "weights cần đủ 6 trọng số và tổng bằng 1 (100%).";
        break;
      }
      case "slots": {
        if (!Array.isArray(value) || !value.length || value.length > 12) return "slots phải là danh sách 1–12 khung giờ.";
        for (const slot of value as Record<string, unknown>[]) {
          if (!slot || typeof slot !== "object" || !hhmm.test(String(slot.from)) || !hhmm.test(String(slot.to)) || slot.from === slot.to) return "Mỗi khung giờ cần from/to dạng HH:MM, khác nhau (to nhỏ hơn from là qua nửa đêm).";
          if (typeof slot.title !== "string" || !slot.title.trim() || slot.title.length > 80) return "Mỗi khung giờ cần title 1–80 ký tự.";
          if (slot.subtitle !== undefined && (typeof slot.subtitle !== "string" || slot.subtitle.length > 160)) return "subtitle tối đa 160 ký tự.";
          if (!stringList(slot.keywords, 20)) return "keywords phải là danh sách 1–20 từ, mỗi từ tối đa 40 ký tự.";
        }
        break;
      }
    }
  }
  return null;
}

/** The type-specific part of a section's settings, for the "Cài đặt riêng" box. */
export function specialPart(settings: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => !commonKeys.includes(key)));
}

export type ViewAll = { type: "section" } | { type: "route"; value: string } | { type: "all_stores"; value: "near" | "rating" | "sales" };
export const appRoutes = { "/favorites": "Tab Yêu thích", "/viewed": "Quán đã xem", "/deals": "Món khuyến mãi", "/search": "Tìm kiếm", "/notifications": "Thông báo" } as const;

export function viewAllLabel(value: unknown) {
  const view = value as ViewAll | undefined;
  if (!view || typeof view !== "object") return "Không có";
  if (view.type === "section") return "Trang riêng của mục";
  if (view.type === "all_stores") return `Danh sách quán (${{ near: "Gần tôi", rating: "Đánh giá", sales: "Bán chạy" }[view.value] ?? view.value})`;
  return appRoutes[view.value as keyof typeof appRoutes] ?? view.value;
}

/** A datetime-local value read as Vietnam time; empty means no limit; undefined when malformed. */
export function vietnamTime(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return undefined;
  const date = new Date(`${text}:00+07:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** A stored time as the value of a datetime-local input, in Vietnam time. */
export function inputTime(value: string | null) {
  if (!value) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Whether the section shows in the app now, in words. */
export function sectionState(section: Pick<HomeSection, "is_active" | "status" | "start_at" | "end_at">, now = Date.now()): { state: "on" | "off" | "wait" | "draft"; text: string } {
  if (section.status === "draft") return { state: "draft", text: "Bản nháp" };
  if (!section.is_active) return { state: "off", text: "Đang tắt" };
  if (section.start_at && new Date(section.start_at).getTime() > now) return { state: "wait", text: "Chờ đến giờ" };
  if (section.end_at && new Date(section.end_at).getTime() <= now) return { state: "off", text: "Hết hạn" };
  return { state: "on", text: "Đang hiện" };
}

export type HomepageConfig = { draft_changed_at: string; published_version_id: string | null; published_at: string | null };
export type HomepageVersion = {
  id: string; version_no: number; status: "published" | "archived"; note: string; section_count: number; item_count: number;
  restored_from_no: number | null; published_at: string; published_by_name: string | null;
};

/** Whether the draft has changes the app does not show yet. */
export function hasUnpublishedChanges(config: Pick<HomepageConfig, "draft_changed_at" | "published_at"> | null) {
  if (!config) return false;
  if (!config.published_at) return true;
  return new Date(config.draft_changed_at).getTime() > new Date(config.published_at).getTime();
}
