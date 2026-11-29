import { createElement as h, type CSSProperties, type ReactNode } from "react";
import type { themeFamilies } from "./theme-studio";

export const themePageKinds = {
  home: "Trang chủ", products: "Danh sách sản phẩm", product: "Chi tiết sản phẩm",
  category: "Danh mục", search: "Tìm kiếm", cart: "Giỏ hàng",
  contact: "Liên hệ", about: "Giới thiệu", custom: "Trang tùy chỉnh",
} as const;
export type PageKind = keyof typeof themePageKinds;
type Family = keyof typeof themeFamilies;
export type ThemeBlock = { id: string; kind: BlockKind; title: string; copy: string; limit: number; hidden: boolean; image?: string; builder?: BuilderBlock; appearance?: BlockAppearance; region?: "sidebar" };
export const pageColumnLayouts = { "sidebar-left": "Cột phụ bên trái", "sidebar-right": "Cột phụ bên phải" } as const;
export const retailMenuColors = { text: "Màu chữ", hover: "Màu khi rê chuột", active: "Màu mục đang mở" } as const;
export type RetailMenuItem = { id: string; label: string; kind: "page" | "category" | "external"; target: string; hidden?: boolean };
export type RetailMenu = {
  mode: "auto" | "custom"; links: RetailMenuItem[]; align?: "start" | "center" | "end";
  colors?: Partial<Record<keyof typeof retailMenuColors, string>>;
};
export type RetailMenuLink = { label: string; href: string; active?: boolean };
export type RetailBrandPart = "logo" | "name";
export const retailBrandLimits = { logoWidth: { min: 24, max: 96 }, gap: { min: 0, max: 32 }, nameSize: { min: 12, max: 40 } } as const;
// Header layout lives with the brand settings (mirrors theme_retail_brand_valid, 202611290010).
export const themeHeaderLayouts = {
  stacked: "Logo và giỏ hàng trên, menu bên dưới",
  inline: "Logo, menu và giỏ hàng cùng một hàng",
  centered: "Logo ở giữa, menu bên dưới",
} as const;
export type ThemeHeaderLayout = keyof typeof themeHeaderLayouts;
export type RetailBrandAppearance = Partial<Record<keyof typeof retailBrandLimits, number>> & {
  align?: "start" | "center" | "end"; nameColor?: string; showName?: boolean;
  headerLayout?: ThemeHeaderLayout; headerBackground?: string; headerText?: string; headerBorder?: boolean; catalogLink?: boolean; headerSticky?: boolean;
};
export type RetailCartIconAppearance = {
  iconSize?: number; iconColor?: string; badgeColor?: string; badgeText?: string; badgeStyle?: "round" | "pill" | "square"; showLabel?: boolean;
};
export const retailCartIconLimits = { min: 16, max: 36 } as const;
export const retailCartIconColors = { iconColor: "Màu biểu tượng", badgeColor: "Màu nền huy hiệu", badgeText: "Màu số lượng" } as const;

export const blockColors = { background: "Màu nền", text: "Màu chữ", button: "Màu nút" } as const;
export const blockDimensions = {
  maxWidth: { label: "Chiều rộng tối đa", min: 240, max: 1440, step: 1 },
  minHeight: { label: "Chiều cao tối thiểu", min: 0, max: 720, step: 1 },
  padding: { label: "Khoảng đệm", min: 0, max: 96, step: 1 },
  radius: { label: "Bo góc", min: 0, max: 64, step: 1 },
} as const;
// Extended design options for page blocks (Theme Studio "Thiết kế" tab). Mirrors
// theme_block_appearance_valid in 202611290007_block_appearance_extended.sql.
export const blockSpacing = {
  marginTop: { label: "Khoảng cách phía trên", min: 0, max: 160, step: 4 },
  marginBottom: { label: "Khoảng cách phía dưới", min: 0, max: 160, step: 4 },
  paddingY: { label: "Đệm trên và dưới", min: 0, max: 96, step: 4 },
  paddingX: { label: "Đệm trái và phải", min: 0, max: 96, step: 4 },
} as const;
export const blockBorderWidth = { borderWidth: { label: "Độ dày viền", min: 0, max: 8, step: 1 } } as const;
export const blockOverlay = { overlay: { label: "Độ tối lớp phủ", min: 0, max: 80, step: 5 } } as const;
export const blockExtraColors = { borderColor: "Màu viền" } as const;
export const blockChoices = {
  textAlign: { label: "Căn chữ", options: { start: "Trái", center: "Giữa", end: "Phải" } },
  textSize: { label: "Cỡ chữ", options: { sm: "Nhỏ", md: "Vừa", lg: "Lớn" } },
  shadow: { label: "Đổ bóng", options: { none: "Không", sm: "Nhẹ", md: "Vừa", lg: "Đậm" } },
  backgroundFit: { label: "Cách hiển thị ảnh nền", options: { cover: "Phủ kín khối", contain: "Vừa khung" } },
  // The value is the device the block is hidden on (storefront breakpoint: 768px).
  hideOn: { label: "Hiển thị trên", options: { mobile: "Chỉ máy tính (ẩn trên điện thoại)", desktop: "Chỉ điện thoại (ẩn trên máy tính)" } },
} as const;
type BlockChoiceValues = { [K in keyof typeof blockChoices]: keyof (typeof blockChoices)[K]["options"] };
const blockNumbers = { ...blockDimensions, ...blockSpacing, ...blockBorderWidth, ...blockOverlay } as const;
export type BlockAppearance = Partial<
  Record<keyof typeof blockColors | keyof typeof blockExtraColors, string>
  & Record<keyof typeof blockNumbers, number>
  & BlockChoiceValues
  & { backgroundImage: string }
>;
export const cartColumnLayouts = { "60-40": "60 / 40", "65-35": "65 / 35", "70-30": "70 / 30" } as const;
export const cartColumnRange = { min: 50, max: 75, initial: 65 } as const;
export const cartAppearanceLabels = {
  title: "Tiêu đề giỏ hàng",
  summary: "Tiêu đề tóm tắt",
  checkout: "Nhãn nút thanh toán",
} as const;
export const checkoutPanels = {
  contact: "Thông tin nhận hàng",
  delivery: "Phương thức nhận hàng",
  payment: "Phương thức thanh toán",
  summary: "Đơn hàng của bạn",
} as const;
export type CheckoutPanel = keyof typeof checkoutPanels;
export type CheckoutAppearance = Partial<Record<CheckoutPanel, { title?: string; appearance?: BlockAppearance }>>;
export type CartAppearance = {
  columns?: keyof typeof cartColumnLayouts | number;
  list?: BlockAppearance;
  summary?: BlockAppearance;
  labels?: Partial<Record<keyof typeof cartAppearanceLabels, string>>;
  checkout?: CheckoutAppearance;
};

export function cartProductsPercent(columns?: CartAppearance["columns"]): number | undefined {
  if (typeof columns === "number") {
    return Number.isInteger(columns) && columns >= cartColumnRange.min && columns <= cartColumnRange.max ? columns : undefined;
  }
  if (columns && Object.hasOwn(cartColumnLayouts, columns)) return Number(columns.split("-")[0]);
}

function validBlockAppearance(value: unknown): value is BlockAppearance {
  return plain(value) && Object.entries(value).every(([key, field]) => {
    if (Object.hasOwn(blockColors, key) || Object.hasOwn(blockExtraColors, key)) return typeof field === "string" && /^#[0-9a-f]{6}$/i.test(field);
    if (Object.hasOwn(blockChoices, key)) {
      return typeof field === "string" && Object.hasOwn(blockChoices[key as keyof typeof blockChoices].options, field);
    }
    if (key === "backgroundImage") return typeof field === "string" && themeStudioImageKey.test(field);
    if (!Object.hasOwn(blockNumbers, key)) return false;
    const bounds = blockNumbers[key as keyof typeof blockNumbers];
    return typeof field === "number" && Number.isInteger(field) && field >= bounds.min && field <= bounds.max;
  });
}

/** Validated copy of an appearance object, or null when any key is invalid. */
export function readBlockAppearance(value: unknown): BlockAppearance | null {
  return validBlockAppearance(value) ? { ...value } : null;
}

const blockShadows = { none: "none", sm: "0 1px 3px #0f172a1f", md: "0 6px 18px #0f172a24", lg: "0 16px 40px #0f172a33" } as const;
const blockTextScale = { sm: "0.875em", lg: "1.2em" } as const;

/** Concrete styles for the extended options. Only keys that are set produce a property,
 *  so unset options never override theme or template CSS (e.g. the policy page border). */
function extendedAppearanceStyle(appearance: BlockAppearance): CSSProperties {
  const style: CSSProperties = {};
  if (appearance.marginTop !== undefined) style.marginBlockStart = `${appearance.marginTop}px`;
  if (appearance.marginBottom !== undefined) style.marginBlockEnd = `${appearance.marginBottom}px`;
  if (appearance.paddingY !== undefined) style.paddingBlock = `${appearance.paddingY}px`;
  if (appearance.paddingX !== undefined) style.paddingInline = `${appearance.paddingX}px`;
  if (appearance.textAlign) style.textAlign = appearance.textAlign;
  if (appearance.textSize && appearance.textSize !== "md") style.fontSize = blockTextScale[appearance.textSize];
  if (appearance.borderWidth) style.border = `${appearance.borderWidth}px solid ${appearance.borderColor ?? "#d8dee8"}`;
  if (appearance.shadow) style.boxShadow = blockShadows[appearance.shadow];
  const image = themeImagePublicUrl(appearance.backgroundImage);
  if (image) {
    const shade = (appearance.overlay ?? 0) / 100;
    style.backgroundImage = `${shade ? `linear-gradient(rgb(0 0 0 / ${shade}), rgb(0 0 0 / ${shade})), ` : ""}url("${image}")`;
    style.backgroundSize = appearance.backgroundFit ?? "cover";
    style.backgroundPosition = "center";
    style.backgroundRepeat = "no-repeat";
  }
  return style;
}

function validCheckoutAppearance(value: unknown): value is CheckoutAppearance {
  return plain(value) && Object.entries(value).every(([panel, options]) => Object.hasOwn(checkoutPanels, panel)
    && plain(options) && Object.entries(options).every(([key, field]) =>
      key === "appearance" ? validBlockAppearance(field)
        : key === "title" && typeof field === "string" && Boolean(field.trim()) && Array.from(field).length <= 60));
}

export function blockAppearanceStyle(appearance?: BlockAppearance): CSSProperties | undefined {
  if (!appearance || !validBlockAppearance(appearance)) return;
  // Base keys stay CSS variables: each element type (block, button, cart panel) maps them differently.
  const variables = Object.fromEntries(Object.entries(appearance)
    .filter(([key]) => Object.hasOwn(blockColors, key) || Object.hasOwn(blockDimensions, key))
    .map(([key, value]) => [`--builder-${key}`, typeof value === "number" ? `${value}px` : value]));
  return { ...variables, ...extendedAppearanceStyle(appearance) } as CSSProperties;
}

type BuilderField = { label: string; type: "text" | "textarea" | "url" | "imageUrl" | "number"; max: number };
type BuilderProps = Record<string, string | number>;
export const bannerPartLabels = { title: "Tiêu đề", body: "Mô tả", image: "Ảnh", button: "Nút" } as const;
export const bannerAlignments = { start: "Trái", center: "Giữa", end: "Phải" } as const;
export const bannerImageRatios = { "16/9": "16:9", "4/3": "4:3", "1/1": "1:1" } as const;
export type BannerPart = keyof typeof bannerPartLabels;
export type BannerPartStyle = {
  align?: keyof typeof bannerAlignments;
  fontSize?: number;
  ratio?: keyof typeof bannerImageRatios;
  appearance?: BlockAppearance;
};
export type BannerParts = Partial<Record<BannerPart, BannerPartStyle>>;
export type BannerDevice = "desktop" | "mobile";
export type BannerPoint = { x: number; y: number };
export type BannerFreeLayout = Partial<Record<BannerDevice, Partial<Record<BannerPart, BannerPoint>>>>;
const bannerDefaultPositions: Record<BannerDevice, Record<BannerPart, BannerPoint>> = {
  desktop: { image: { x: 94, y: 48 }, title: { x: 8, y: 18 }, body: { x: 8, y: 46 }, button: { x: 6, y: 82 } },
  mobile: { image: { x: 50, y: 0 }, title: { x: 50, y: 54 }, body: { x: 50, y: 73 }, button: { x: 50, y: 93 } },
};
export function bannerPosition(layout: BannerFreeLayout, part: BannerPart, device: BannerDevice): BannerPoint {
  return layout[device]?.[part] ?? bannerDefaultPositions[device][part];
}
export function clampBannerCoordinate(value: number) {
  return Math.min(100, Math.max(0, Math.round(value)));
}
export const productCardLabels = { image: "Ảnh", name: "Tên sản phẩm", price: "Giá", badge: "Nhãn sản phẩm", button: "Nút xem sản phẩm" } as const;
export type ProductCardPart = keyof typeof productCardLabels;
export type ProductCardStyle = BannerPartStyle & { hidden?: boolean };
export type ProductCardAppearance = Partial<Record<ProductCardPart, ProductCardStyle>>;
export const productGridLimits = {
  desktop: { min: 1, max: 6 },
  mobile: { min: 1, max: 3 },
  gap: { min: 0, max: 40 },
} as const;
export type ProductGridAppearance = Partial<Record<keyof typeof productGridLimits, number>>;
export const productDetailPanels = {
  gallery: "Ảnh sản phẩm", purchase: "Khung thông tin mua hàng", title: "Tên sản phẩm", price: "Giá",
  options: "Lựa chọn sản phẩm", buttons: "Nút mua hàng",
  description: "Mô tả sản phẩm", reviews: "Đánh giá",
} as const;
export type ProductDetailPanel = keyof typeof productDetailPanels;
export type ProductDetailAppearance = {
  gallery?: { ratio?: keyof typeof bannerImageRatios; position?: "left" | "right"; fit?: "cover" | "contain" };
  purchase?: { titleSize?: number; priceSize?: number; options?: "wrap" | "stack"; appearance?: BlockAppearance; buttons?: BlockAppearance };
  content?: {
    reviewsFirst?: boolean;
    description?: { title?: string; fontSize?: number; appearance?: BlockAppearance };
    reviews?: { title?: string; limit?: number; rating?: "stars" | "score"; appearance?: BlockAppearance };
  };
};
type BuilderContext = {
  brand: string;
  hideBrand?: boolean;
  navigation: { label: string; href: string }[];
  products: (limit: number) => ReactNode;
  image?: ReactNode;
  bannerParts?: BannerParts;
  bannerFreeLayout?: BannerFreeLayout;
  bannerDevice?: BannerDevice;
  decorateBanner?: (part: BannerPart, content: ReactNode) => ReactNode;
  /** Theme Studio only: renders a text prop as an inline editor instead of plain text. */
  editText?: (key: string, value: string, tag: InlineTextTag) => ReactNode;
};
export type InlineTextTag = "h2" | "p" | "li";

/** Text prop as its element, or the inline editor when the Studio asks for one. */
function editable(props: BuilderProps, context: BuilderContext, key: string, tag: InlineTextTag) {
  const value = String(props[key] ?? "");
  return context.editText ? context.editText(key, value, tag) : h(tag, { key }, value);
}
type BuilderDefinition = {
  label: string;
  fields: Record<string, BuilderField>;
  defaultProps: BuilderProps;
  render: (props: BuilderProps, context: BuilderContext) => ReactNode;
};
const titleField = { label: "Tiêu đề", type: "text", max: 100 } as const;
const bodyField = { label: "Nội dung", type: "textarea", max: 500 } as const;
const buttonField = { label: "Nhãn nút", type: "text", max: 80 } as const;
const linkField = { label: "Đường dẫn nút", type: "url", max: 500 } as const;

export function validBuilderHref(href: string) {
  if (!href || /[\s\\\u0000-\u001f\u007f]/.test(href)) return false;
  if (href.startsWith("#") || /^\/(?!\/)/.test(href)) return true;
  try {
    const url = new URL(href);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function builderButton(props: BuilderProps) {
  const url = String(props.href);
  return props.button && validBuilderHref(url) ? h("a", { className: "builder-block-button", href: url }, props.button) : null;
}

function renderBannerPart(part: BannerPart, content: ReactNode, context: BuilderContext) {
  if (!content && !context.decorateBanner) return null;
  const { align, fontSize, ratio, appearance } = context.bannerParts?.[part] ?? {};
  const layout = context.bannerFreeLayout;
  const desktop = layout ? bannerPosition(layout, part, "desktop") : undefined;
  const mobile = layout ? bannerPosition(layout, part, "mobile") : undefined;
  const style = {
    ...blockAppearanceStyle(appearance),
    "--banner-align": align,
    "--banner-font": fontSize === undefined ? undefined : `${fontSize}px`,
    "--banner-ratio": ratio,
    "--banner-desktop-x": desktop ? `${desktop.x}%` : undefined,
    "--banner-desktop-y": desktop ? `${desktop.y}%` : undefined,
    "--banner-mobile-x": mobile ? `${mobile.x}%` : undefined,
    "--banner-mobile-y": mobile ? `${mobile.y}%` : undefined,
  } as CSSProperties;
  return h("div", { className: "builder-banner-part", "data-banner-part": part,
    "data-banner-font": fontSize === undefined ? undefined : true, "data-banner-ratio": ratio, style },
    context.decorateBanner ? context.decorateBanner(part, content) : content);
}

export const pageBuilderRegistry = {
  header: {
    label: "Đầu trang", fields: { title: { ...titleField, label: "Tên thương hiệu" } }, defaultProps: { title: "" },
    render: (props, { brand, navigation, hideBrand }) => hideBrand && !navigation.length ? null : h("header", { className: "builder-block-header" },
      hideBrand ? null : h("strong", null, props.title || brand),
      navigation.length ? h("nav", { "aria-label": "Menu cửa hàng" },
        navigation.map(({ label, href }) => h("a", { key: href, href }, label))) : null),
  },
  hero: {
    label: "Banner", fields: { title: titleField, body: bodyField, button: buttonField, href: linkField },
    defaultProps: { title: "Chào mừng đến cửa hàng", body: "", button: "", href: "" },
    render: (props, context) => {
      const banner = h("div", { className: "builder-block-banner", "data-banner-free": context.bannerFreeLayout ? true : undefined,
        "data-banner-device": context.bannerDevice },
      renderBannerPart("image", context.image, context),
      renderBannerPart("title", props.title ? h("h2", null, props.title) : null, context),
      renderBannerPart("body", props.body ? h("p", null, props.body) : null, context),
      renderBannerPart("button", builderButton(props), context));
      return context.bannerFreeLayout ? h("div", { className: "builder-banner-position-frame" }, banner) : banner;
    },
  },
  text: {
    label: "Văn bản", fields: { title: titleField, body: bodyField }, defaultProps: { title: "Tiêu đề", body: "" },
    render: (props, context) => h("div", null, editable(props, context, "title", "h2"), editable(props, context, "body", "p"), context.image),
  },
  highlights: {
    label: "Điểm nổi bật", fields: { title: titleField, first: { ...bodyField, label: "Mục 1" },
      second: { ...bodyField, label: "Mục 2" }, third: { ...bodyField, label: "Mục 3" } },
    defaultProps: { title: "Điểm nổi bật", first: "", second: "", third: "" },
    render: (props, context) => h("div", null, editable(props, context, "title", "h2"), h("ul", { className: "builder-block-highlights" },
      ["first", "second", "third"].filter(key => props[key] || context.editText).map(key => editable(props, context, key, "li")))),
  },
  products: {
    label: "Danh sách sản phẩm", fields: { title: titleField, limit: { label: "Số lượng", type: "number", max: 12 } },
    defaultProps: { title: "Sản phẩm", limit: 6 },
    render: (props, context) => h("div", null, editable(props, context, "title", "h2"), context.products(Number(props.limit))),
  },
  cta: {
    label: "Kêu gọi hành động", fields: { title: titleField, button: buttonField, href: linkField },
    defaultProps: { title: "Khám phá ngay", button: "", href: "" },
    render: (props, context) => h("div", { className: "builder-block-banner" }, editable(props, context, "title", "h2"), builderButton(props)),
  },
  footer: {
    label: "Chân trang", fields: { body: bodyField }, defaultProps: { body: "" },
    render: (props, { brand }) => h("footer", null, props.body || brand),
  },
  sidebar: {
    label: "Điều hướng cột phụ", fields: { title: titleField, button: { ...buttonField, label: "Tên liên kết bổ sung" }, href: linkField },
    defaultProps: { title: "Khám phá", button: "", href: "" },
    render: (props, context) => h("nav", { className: "builder-sidebar-nav", "aria-label": String(props.title || "Điều hướng cột phụ") },
      props.title || context.editText ? editable(props, context, "title", "h2") : null,
      h("ul", null, context.navigation.map(({ label, href }) => h("li", { key: href }, h("a", { href }, label)))),
      builderButton(props)),
  },
  custom: {
    label: "Khối tùy chỉnh", fields: { title: titleField, body: bodyField,
      imageUrl: { label: "Ảnh (HTTPS)", type: "imageUrl", max: 500 }, button: buttonField, href: linkField },
    defaultProps: { title: "", body: "", imageUrl: "", button: "", href: "" },
    render: (props, context) => h("div", { className: "builder-block-custom" }, props.title || context.editText ? editable(props, context, "title", "h2") : null,
      props.body || context.editText ? editable(props, context, "body", "p") : null,
      typeof props.imageUrl === "string" && validPageOgImage(props.imageUrl)
        ? h("img", { className: "theme-content-image", src: props.imageUrl, alt: "", loading: "lazy", referrerPolicy: "no-referrer" })
        : context.image,
      builderButton(props)),
  },
} satisfies Record<string, BuilderDefinition>;

export type BuilderType = keyof typeof pageBuilderRegistry;
export type BuilderBlock = { type: BuilderType; props: BuilderProps; parts?: BannerParts; card?: ProductCardAppearance; grid?: ProductGridAppearance; freeLayout?: BannerFreeLayout };
export type BuilderTemplate = { id: string; name: string; builder: BuilderBlock; appearance?: BlockAppearance; updatedAt?: string };

export function builderDefinition(type: BuilderType): BuilderDefinition {
  return pageBuilderRegistry[type];
}

export function createBuilderBlock(type: BuilderType, id: string): ThemeBlock {
  return { ...createThemeBlock("announcement", id), builder: { type, props: { ...builderDefinition(type).defaultProps } } };
}

export function readBuilderBlock(value: unknown): BuilderBlock | null {
  if (!plain(value) || Object.keys(value).length !== 2 + Number(Object.hasOwn(value, "parts")) + Number(Object.hasOwn(value, "card")) + Number(Object.hasOwn(value, "grid")) + Number(Object.hasOwn(value, "freeLayout")) || typeof value.type !== "string"
    || !Object.hasOwn(pageBuilderRegistry, value.type) || !plain(value.props)) return null;
  const type = value.type as BuilderType;
  const parts = value.parts;
  if (Object.hasOwn(value, "parts") && (type !== "hero" || !validBannerParts(parts))) return null;
  const card = value.card;
  if (Object.hasOwn(value, "card") && (type !== "products" || !validProductCard(card))) return null;
  const grid = value.grid;
  if (Object.hasOwn(value, "grid") && (type !== "products" || !validProductGrid(grid))) return null;
  const freeLayout = value.freeLayout;
  if (Object.hasOwn(value, "freeLayout") && (type !== "hero" || !validBannerFreeLayout(freeLayout))) return null;
  const fields = Object.entries(builderDefinition(type).fields);
  const props = value.props;
  if (Object.keys(props).length !== fields.length) return null;
  for (const [key, field] of fields) {
    const prop = props[key];
    if (field.type === "number") {
      if (typeof prop !== "number" || !Number.isInteger(prop) || prop < 1 || prop > field.max) return null;
    } else if (typeof prop !== "string" || Array.from(prop).length > field.max
      || (field.type === "url" && prop && !validBuilderHref(prop))
      || (field.type === "imageUrl" && prop && !validPageOgImage(prop))) return null;
  }
  return { type, props: props as BuilderProps, ...(validBannerParts(parts) ? { parts } : {}),
    ...(validProductCard(card) ? { card } : {}), ...(validProductGrid(grid) ? { grid } : {}),
    ...(validBannerFreeLayout(freeLayout) ? { freeLayout } : {}) };
}

function validBannerFreeLayout(value: unknown): value is BannerFreeLayout {
  return plain(value) && Object.entries(value).every(([device, parts]) => (device === "desktop" || device === "mobile")
    && plain(parts) && Object.entries(parts).every(([part, point]) => Object.hasOwn(bannerPartLabels, part)
      && plain(point) && Object.keys(point).length === 2 && [point.x, point.y].every(coordinate =>
        typeof coordinate === "number" && Number.isInteger(coordinate) && coordinate >= 0 && coordinate <= 100)));
}

function validProductGrid(value: unknown): value is ProductGridAppearance {
  return plain(value) && Object.entries(value).every(([key, field]) => {
    if (!Object.hasOwn(productGridLimits, key) || typeof field !== "number" || !Number.isInteger(field)) return false;
    const { min, max } = productGridLimits[key as keyof typeof productGridLimits];
    return field >= min && field <= max;
  });
}

function validProductCard(value: unknown): value is ProductCardAppearance {
  return plain(value) && Object.entries(value).every(([part, style]) => Object.hasOwn(productCardLabels, part)
    && plain(style) && Object.entries(style).every(([key, field]) => {
      if (key === "hidden") return ["image", "badge", "button"].includes(part) && typeof field === "boolean";
      if (key === "align") return part !== "image" && typeof field === "string" && Object.hasOwn(bannerAlignments, field);
      if (key === "fontSize") return part !== "image" && typeof field === "number" && Number.isInteger(field) && field >= 12 && field <= 72;
      if (key === "ratio") return part === "image" && typeof field === "string" && Object.hasOwn(bannerImageRatios, field);
      return key === "appearance" && part === "button" && validBlockAppearance(field);
    }));
}

function validBannerParts(value: unknown): value is BannerParts {
  return plain(value) && Object.entries(value).every(([part, style]) => Object.hasOwn(bannerPartLabels, part)
    && plain(style) && Object.entries(style).every(([key, field]) => {
      if (key === "align") return part !== "image" && typeof field === "string" && Object.hasOwn(bannerAlignments, field);
      if (key === "fontSize") return part !== "image" && typeof field === "number" && Number.isInteger(field) && field >= 12 && field <= 72;
      if (key === "ratio") return part === "image" && typeof field === "string" && Object.hasOwn(bannerImageRatios, field);
      return key === "appearance" && part === "button" && validBlockAppearance(field);
    }));
}
export const contentPageTemplates = {
  content: "Nội dung", contact: "Liên hệ", faq: "Câu hỏi thường gặp", policy: "Chính sách",
} as const;
export type ContentPageTemplate = keyof typeof contentPageTemplates;
export type ThemePageMeta = {
  retailCartIcon?: RetailCartIconAppearance;
  retailMenu?: RetailMenu;
  retailBrand?: RetailBrandAppearance;
  detail?: ProductDetailAppearance;
  cart?: CartAppearance;
  columns?: keyof typeof pageColumnLayouts;
  template?: ContentPageTemplate; homepage?: boolean; navigation?: boolean; createdAt?: string; updatedAt?: string;
  seoTitle?: string; seoDescription?: string; ogTitle?: string; ogDescription?: string; ogImage?: string; noindex?: boolean;
};
export type ThemePage = { id: string; kind: PageKind; slug: string; title: string; description: string; visible: boolean; blocks: ThemeBlock[]; meta?: ThemePageMeta };

export function canBeThemeHome(kind: PageKind) {
  return kind === "home" || kind === "custom" || kind === "about" || kind === "contact";
}

export function findThemeHome(pages: ThemePage[]) {
  return pages.find(page => page.visible && page.meta?.homepage)
    ?? pages.find(page => page.kind === "home" && page.visible && page.meta?.homepage !== false);
}

export function resolveThemePage(pages: ThemePage[], slug?: string) {
  return slug === undefined ? findThemeHome(pages) : pages.find(page => page.slug === slug && page.visible);
}

export function themePageInNavigation(page: Pick<ThemePage, "visible" | "meta" | "kind">) {
  return page.visible && (page.meta?.navigation ?? ["contact", "about", "custom", "products", "search", "cart"].includes(page.kind));
}

export function resolveRetailMenu(menu: RetailMenu, pages: ThemePage[], categories: { id: string; name: string }[],
  base: string, current?: { pageId?: string; categoryId?: string; secondaryView?: boolean }): RetailMenuLink[] {
  const home = findThemeHome(pages);
  const pageLink = (page: ThemePage, label: string): RetailMenuLink => ({
    label,
    href: page.id === home?.id ? base || "/" : `${base}/pages/${page.slug}`,
    active: !current?.secondaryView && !current?.categoryId && page.id === current?.pageId,
  });
  if (menu.mode === "auto") {
    return [
      { label: "Trang chủ", href: base || "/", active: !current?.secondaryView && !current?.categoryId && (!current?.pageId || current.pageId === home?.id) },
      ...pages.filter(page => page.id !== home?.id && page.kind !== "product" && themePageInNavigation(page))
        .map(page => pageLink(page, page.title || themePageKinds[page.kind])),
    ];
  }
  return menu.links.flatMap<RetailMenuLink>(item => {
    if (item.hidden) return [];
    if (item.kind === "page") {
      const page = pages.find(page => page.id.toLowerCase() === item.target.toLowerCase() && page.visible && page.kind !== "product");
      return page ? [pageLink(page, item.label)] : [];
    }
    if (item.kind === "category") {
      const category = categories.find(category => category.name.localeCompare(item.target.trim(), "vi", { sensitivity: "accent" }) === 0);
      return category ? [{ label: item.label, href: `${base || "/"}?${new URLSearchParams({ category: category.id })}`, active: category.id === current?.categoryId }] : [];
    }
    return validPageOgImage(item.target) ? [{ label: item.label, href: item.target }] : [];
  });
}

export function themePageTemplate(page: ThemePage) {
  return page.kind === "custom" ? page.meta?.template ?? "content" : page.kind;
}

export function validPageOgImage(value: string) {
  if (value.length > 2048 || !value.startsWith("https://")
    || !/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?(?:[/?#]|$)/i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

export const componentGroups = { banner: "Banner và thông báo", catalog: "Sản phẩm và bộ sưu tập", content: "Nội dung và thông tin" } as const;
type CatalogGroup = keyof typeof componentGroups;
type Source = "catalog" | "categories" | "store" | "reviews" | "text";
const entry = (label: string, description: string, group: CatalogGroup, source: Source, families?: readonly Family[]) =>
  ({ label, description, group, source, families, responsive: true, schema: 2, renderer: "ThemeBlockContent" });
export const themeBlocks = {
  announcement: entry("Thông báo", "Hiển thị nội dung thông báo và ảnh tùy chọn.", "banner", "text"),
  story: entry("Giới thiệu thương hiệu", "Kết hợp lời giới thiệu của theme với mô tả cửa hàng.", "content", "store"),
  contact: entry("Liên hệ cửa hàng", "Hiển thị địa chỉ và số điện thoại của cửa hàng.", "content", "store"),
  testimonials: entry("Đánh giá", "Hiển thị đánh giá hiện có của cửa hàng.", "content", "reviews"),
  categories: entry("Danh mục sản phẩm", "Tạo lưới liên kết đến danh mục của cửa hàng.", "catalog", "categories"),
  new_arrivals: entry("Sản phẩm mới", "Hiển thị lưới sản phẩm từ catalog của cửa hàng.", "catalog", "catalog"),
  food_menu: entry("Thực đơn", "Hiển thị món ăn cho cửa hàng ngành thực phẩm.", "catalog", "catalog", ["food"]),
  fashion_collection: entry("Bộ sưu tập thời trang", "Hiển thị lưới sản phẩm cho ngành thời trang.", "catalog", "catalog", ["fashion"]),
  beauty_collection: entry("Sản phẩm chăm sóc cá nhân", "Hiển thị lưới sản phẩm cho ngành chăm sóc cá nhân.", "catalog", "catalog", ["beauty"]),
  electronics_collection: entry("Sản phẩm điện tử", "Hiển thị lưới sản phẩm cho ngành điện tử.", "catalog", "catalog", ["electronics"]),
  home_collection: entry("Bộ sưu tập gia dụng", "Hiển thị lưới sản phẩm cho ngành gia dụng.", "catalog", "catalog", ["home"]),
} as const;
export type BlockKind = keyof typeof themeBlocks;
export type ComponentStatus = "active" | "disabled" | "deprecated";
export const componentStatuses = { active: "Đang hoạt động", disabled: "Đã vô hiệu hóa", deprecated: "Ngừng khuyến nghị" } as const;
export function componentStatus(kind: BlockKind, disabled: readonly string[], deprecated: readonly string[]): ComponentStatus {
  return disabled.includes(kind) ? "disabled" : deprecated.includes(kind) ? "deprecated" : "active";
}
export const componentFields = {
  title: { label: "Tiêu đề", type: "string", required: true, default: "", min: 0, max: 100 },
  copy: { label: "Nội dung", type: "text", required: true, default: "", min: 0, max: 500 },
  limit: { label: "Số mục hiển thị", type: "number", required: true, default: 6, min: 1, max: 12 },
  hidden: { label: "Ẩn", type: "boolean", required: true, default: false },
  image: { label: "Ảnh nội dung", type: "image", required: false, default: null },
} as const;
export function fieldsForComponent(kind: BlockKind) {
  const keys: (keyof typeof componentFields)[] = ["title", "copy"];
  if (["catalog", "categories", "reviews"].includes(themeBlocks[kind].source)) keys.push("limit");
  if (kind === "announcement") keys.push("image");
  keys.push("hidden");
  return keys;
}
export function createThemeBlock(kind: BlockKind, id: string): ThemeBlock {
  return { id, kind, title: componentFields.title.default, copy: componentFields.copy.default,
    limit: componentFields.limit.default, hidden: componentFields.hidden.default };
}
export function componentReleases(kind: BlockKind) {
  const base = { version: "1.0.0", note: "Renderer và các trường cấu hình chuẩn của manifest v2." };
  return kind === "announcement" ? [{ version: "1.1.0", note: "Thêm khóa ảnh tùy chọn. Instance cũ dùng chung renderer." }, base] : [base];
}
export const componentSources = { catalog: "Sản phẩm", categories: "Danh mục", store: "Thông tin cửa hàng", reviews: "Đánh giá", text: "Nội dung tĩnh" } as const;

export function filterThemeComponents<T extends { kind: BlockKind; status: ComponentStatus; themes: number; updatedAt?: string }>(
  entries: T[],
  filters: { term?: string; group?: string; source?: string; status?: string; family?: string; compatibility?: string; version?: string; responsive?: string; order?: string },
) {
  const term = filters.term?.trim().toLocaleLowerCase("vi");
  const nameOrder = new Intl.Collator("vi");
  return entries.filter(({ kind, status }) => {
    const entry = themeBlocks[kind];
    const compatible = blockCompatible(kind, filters.family);
    return (!term || `${entry.label} ${kind} ${entry.description}`.toLocaleLowerCase("vi").includes(term)) &&
      (!filters.group || entry.group === filters.group) && (!filters.source || entry.source === filters.source) &&
      (!filters.status || status === filters.status) && (!filters.version || componentReleases(kind)[0].version === filters.version) &&
      (!filters.responsive || entry.responsive === (filters.responsive === "yes")) &&
      (!filters.family || filters.compatibility === "all" || compatible === (filters.compatibility !== "incompatible"));
  }).sort((a, b) => {
    const name = nameOrder.compare(themeBlocks[a.kind].label, themeBlocks[b.kind].label);
    if (filters.order === "name_desc") return -name;
    if (filters.order === "usage") return b.themes - a.themes || name;
    if (filters.order === "updated") return (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0) || name;
    return name;
  });
}
export function blockCompatible(kind: BlockKind, family?: string) {
  if (!Object.hasOwn(themeBlocks, kind)) return false;
  const allowed = themeBlocks[kind].families;
  return !allowed || !family || allowed.some(value => value === family);
}
export const themePageSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const nodeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const themeStudioImageKey = /^theme-studio\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg|webp)$/;

export function themeImagePublicUrl(key: string | undefined) {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return origin && key && themeStudioImageKey.test(key)
    ? `${origin.replace(/\/$/, "")}/storage/v1/object/public/platform-assets/${key}` : null;
}

function plain(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function validRetailMenu(value: unknown): value is RetailMenu {
  if (!plain(value) || Object.keys(value).some(key => !["mode", "links", "align", "colors"].includes(key))
    || (value.mode !== "auto" && value.mode !== "custom") || !Array.isArray(value.links) || value.links.length > 16) return false;
  if (Object.hasOwn(value, "align") && value.align !== "start" && value.align !== "center" && value.align !== "end") return false;
  if (Object.hasOwn(value, "colors") && (!plain(value.colors) || !Object.entries(value.colors).every(([key, color]) =>
    Object.hasOwn(retailMenuColors, key) && typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)))) return false;
  const ids = new Set<string>();
  return value.links.every(item => {
    if (!plain(item) || Object.keys(item).some(key => !["id", "label", "kind", "target", "hidden"].includes(key))
      || typeof item.id !== "string" || !nodeId.test(item.id) || ids.has(item.id.toLowerCase())
      || typeof item.label !== "string" || !item.label.trim() || Array.from(item.label).length > 60
      || typeof item.target !== "string" || (Object.hasOwn(item, "hidden") && typeof item.hidden !== "boolean")) return false;
    ids.add(item.id.toLowerCase());
    if (item.kind === "page") return nodeId.test(item.target);
    if (item.kind === "category") return Boolean(item.target.trim()) && Array.from(item.target).length <= 100;
    return item.kind === "external" && validPageOgImage(item.target);
  });
}

function validRetailBrand(value: unknown): value is RetailBrandAppearance {
  return plain(value) && Object.entries(value).every(([key, field]) => {
    if (key === "align") return field === "start" || field === "center" || field === "end";
    if (key === "nameColor" || key === "headerBackground" || key === "headerText") return typeof field === "string" && /^#[0-9a-f]{6}$/i.test(field);
    if (key === "showName" || key === "headerBorder" || key === "catalogLink" || key === "headerSticky") return typeof field === "boolean";
    if (key === "headerLayout") return typeof field === "string" && Object.hasOwn(themeHeaderLayouts, field);
    if (!Object.hasOwn(retailBrandLimits, key) || typeof field !== "number" || !Number.isInteger(field)) return false;
    const { min, max } = retailBrandLimits[key as keyof typeof retailBrandLimits];
    return field >= min && field <= max;
  });
}

function validRetailCartIcon(value: unknown): value is RetailCartIconAppearance {
  return plain(value) && Object.entries(value).every(([key, field]) => {
    if (key === "iconSize") return typeof field === "number" && Number.isInteger(field) && field >= retailCartIconLimits.min && field <= retailCartIconLimits.max;
    if (key === "badgeStyle") return field === "round" || field === "pill" || field === "square";
    if (key === "showLabel") return typeof field === "boolean";
    return Object.hasOwn(retailCartIconColors, key) && typeof field === "string" && /^#[0-9a-f]{6}$/i.test(field);
  });
}

function validProductDetailContent(value: unknown): boolean {
  return plain(value) && Object.entries(value).every(([key, settings]) => {
    if (key === "reviewsFirst") return typeof settings === "boolean";
    if ((key !== "description" && key !== "reviews") || !plain(settings)) return false;
    return Object.entries(settings).every(([field, setting]) => {
      if (field === "title") return typeof setting === "string" && Boolean(setting.trim()) && Array.from(setting).length <= 60;
      if (field === "appearance") return validBlockAppearance(setting);
      if (key === "description") return field === "fontSize" && typeof setting === "number"
        && Number.isInteger(setting) && setting >= 12 && setting <= 32;
      if (field === "rating") return setting === "stars" || setting === "score";
      return field === "limit" && typeof setting === "number" && Number.isInteger(setting) && setting >= 1 && setting <= 10;
    });
  });
}

function validPageMeta(value: unknown, kind: PageKind, visible: boolean): value is ThemePageMeta {
  if (!plain(value)) return false;
  return Object.entries(value).every(([key, entry]) => {
    switch (key) {
      case "retailMenu": return kind === "home" && validRetailMenu(entry);
      case "retailBrand": return kind === "home" && validRetailBrand(entry);
      case "retailCartIcon": return kind === "home" && validRetailCartIcon(entry);
      case "detail": return kind === "product" && plain(entry) && Object.entries(entry).every(([panel, settings]) =>
        panel === "content" ? validProductDetailContent(settings)
        : plain(settings) && (panel === "gallery" ? Object.entries(settings).every(([field, value]) =>
          field === "ratio" ? typeof value === "string" && Object.hasOwn(bannerImageRatios, value)
            : field === "position" ? value === "left" || value === "right" : field === "fit" && (value === "cover" || value === "contain"))
          : panel === "purchase" && Object.entries(settings).every(([field, value]) =>
            field === "appearance" || field === "buttons" ? validBlockAppearance(value)
              : field === "options" ? value === "wrap" || value === "stack"
              : (field === "titleSize" || field === "priceSize") && typeof value === "number" && Number.isInteger(value) && value >= 12 && value <= 72)));
      case "columns": return kind !== "cart" && typeof entry === "string" && Object.hasOwn(pageColumnLayouts, entry);
      case "cart": return kind === "cart" && plain(entry) && Object.entries(entry).every(([setting, field]) =>
        setting === "columns" ? (typeof field === "string" || typeof field === "number") && cartProductsPercent(field as CartAppearance["columns"]) !== undefined
          : setting === "checkout" ? validCheckoutAppearance(field)
          : setting === "labels" ? plain(field) && Object.entries(field).every(([label, text]) =>
            Object.hasOwn(cartAppearanceLabels, label) && typeof text === "string" && Boolean(text.trim()) && Array.from(text).length <= 60)
          : (setting === "summary" || setting === "list") && validBlockAppearance(field));
      case "template": return kind === "custom" && typeof entry === "string" && Object.hasOwn(contentPageTemplates, entry);
      case "homepage": return typeof entry === "boolean" && (!entry || visible && canBeThemeHome(kind));
      case "navigation": case "noindex": return typeof entry === "boolean";
      case "createdAt": case "updatedAt": return typeof entry === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(entry);
      case "seoTitle": case "ogTitle": return typeof entry === "string" && Array.from(entry).length <= 100;
      case "seoDescription": case "ogDescription": return typeof entry === "string" && Array.from(entry).length <= 240;
      case "ogImage": return typeof entry === "string" && validPageOgImage(entry);
      default: return false;
    }
  });
}

export function readThemePages(input: unknown): ThemePage[] | null {
  if (!Array.isArray(input) || input.length > 16) return null;
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const kinds = new Set<string>();
  let homepage = false;
  for (const page of input) {
    if (!plain(page) || Object.keys(page).length !== (Object.hasOwn(page, "meta") ? 8 : 7) || typeof page.id !== "string" || !nodeId.test(page.id)
      || typeof page.kind !== "string" || !Object.hasOwn(themePageKinds, page.kind)
      || typeof page.slug !== "string" || page.slug.length > 64 || !themePageSlug.test(page.slug)
      || (page.kind === "custom" ? Object.hasOwn(themePageKinds, page.slug) : page.slug !== page.kind)
      || typeof page.title !== "string" || Array.from(page.title).length > 100
      || typeof page.description !== "string" || Array.from(page.description).length > 240
      || typeof page.visible !== "boolean" || (page.kind !== "custom" && !page.visible)
      || !Array.isArray(page.blocks) || page.blocks.length > 16
      || ids.has(page.id.toLowerCase()) || slugs.has(page.slug) || (page.kind !== "custom" && kinds.has(page.kind))) return null;
    if (Object.hasOwn(page, "meta")) {
      if (!validPageMeta(page.meta, page.kind as PageKind, page.visible) || (homepage && page.meta.homepage)) return null;
      if (page.meta.homepage) homepage = true;
    }
    ids.add(page.id.toLowerCase()); slugs.add(page.slug); kinds.add(page.kind);
    for (const block of page.blocks) {
      if (!plain(block) || Object.keys(block).length !== 6 + Number(Object.hasOwn(block, "image")) + Number(Object.hasOwn(block, "builder")) + Number(Object.hasOwn(block, "appearance")) + Number(Object.hasOwn(block, "region")) || typeof block.id !== "string" || !nodeId.test(block.id)
        || ids.has(block.id.toLowerCase()) || typeof block.kind !== "string" || !Object.hasOwn(themeBlocks, block.kind)
        || typeof block.title !== "string" || Array.from(block.title).length > componentFields.title.max
        || typeof block.copy !== "string" || Array.from(block.copy).length > componentFields.copy.max
        || typeof block.limit !== "number" || !Number.isInteger(block.limit) || block.limit < componentFields.limit.min || block.limit > componentFields.limit.max
        || typeof block.hidden !== "boolean"
        || (Object.hasOwn(block, "region") && (block.region !== "sidebar" || page.kind === "cart"))
        || (Object.hasOwn(block, "appearance") && !validBlockAppearance(block.appearance))
        || (Object.hasOwn(block, "builder") && (block.kind !== "announcement" || !readBuilderBlock(block.builder)))
        || (Object.hasOwn(block, "image") && (block.kind !== "announcement" || typeof block.image !== "string" || !themeStudioImageKey.test(block.image)))) return null;
      ids.add(block.id.toLowerCase());
    }
  }
  return input as ThemePage[];
}

/** Validates one block with the same rules as a page (used for clipboard paste). */
export function readThemeBlock(value: unknown): ThemeBlock | null {
  const page = { id: "00000000-0000-4000-8000-000000000000", kind: "custom", slug: "clipboard",
    title: "", description: "", visible: true, blocks: [value] };
  return readThemePages([page])?.[0].blocks[0] ?? null;
}

// Public rendering recovers valid pages and blocks from malformed legacy data.
// Editors still require the entire document to pass readThemePages.
export function readablePublicThemePages(input: unknown): ThemePage[] {
  const valid = readThemePages(input);
  if (valid) return valid;
  if (!Array.isArray(input)) return [];
  const pages: ThemePage[] = [];
  for (const page of input.slice(0, 16)) {
    if (!plain(page)) continue;
    const empty = { ...page, blocks: [] };
    if (!readThemePages([...pages, empty])) continue;
    const blocks: ThemeBlock[] = [];
    for (const block of (Array.isArray(page.blocks) ? page.blocks.slice(0, 16) : [])) {
      if (readThemePages([...pages, { ...page, blocks: [...blocks, block] }])) blocks.push(block);
    }
    pages.push({ ...empty, blocks } as ThemePage);
  }
  return pages;
}
