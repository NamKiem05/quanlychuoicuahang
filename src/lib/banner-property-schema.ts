import {
  bannerAlignments, bannerImageRatios, bannerPosition, blockBorderWidth, blockChoices, blockColors, blockDimensions,
  blockExtraColors, blockOverlay, blockSpacing, componentFields,
  pageBuilderRegistry, themeStudioImageKey, validBuilderHref,
  type BannerDevice, type BannerPart, type BannerPoint, type ThemeBlock,
} from "./theme-pages";
import type { ComponentPropertySchema, PropertyField, PropertyNode } from "./theme-property-schema";

const hero = pageBuilderRegistry.hero;

function content(key: keyof typeof hero.fields): PropertyField {
  const { label, type, max } = hero.fields[key];
  return {
    id: key, label,
    control: { kind: type === "url" ? "link" : type, max },
    help: type === "url" ? "Nhập đường dẫn bắt đầu bằng /, # hoặc https://." : undefined,
    validate: value => typeof value === "string" && Array.from(value).length <= max
      && (type !== "url" || value === "" || validBuilderHref(value)),
    defaultValue: hero.defaultProps[key],
    storage: { path: ["builder", "props", key] }, reset: "default",
  };
}

function integer(min: number, max: number) {
  return (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function appearance(path: string[]): PropertyField[] {
  return [
    ...Object.entries(blockColors).map(([key, label]): PropertyField => ({
      id: key, label, control: { kind: "color" },
      validate: value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value),
      storage: { path: [...path, key] }, reset: "remove",
    })),
    ...Object.entries(blockDimensions).map(([key, { label, min, max }]): PropertyField => ({
      id: key, label, control: { kind: "size", min, max, unit: "px" },
      validate: integer(min, max), storage: { path: [...path, key] }, reset: "remove",
    })),
  ];
}

const image: PropertyField = {
  id: "image", label: "Ảnh Banner", control: { kind: "image" },
  help: "Chọn ảnh PNG, JPEG hoặc WebP tối đa 2 MB.",
  validate: value => typeof value === "string" && themeStudioImageKey.test(value),
  storage: { path: ["image"] }, reset: "remove",
};

const layout: PropertyField = {
  id: "freeLayout", label: "Bố cục Banner", control: { kind: "boolean" },
  help: "Bật để kéo từng phần tử hoặc nhập tọa độ. Tắt sẽ bỏ tọa độ đã đặt.",
  validate: value => typeof value === "boolean", defaultValue: false, reset: "none",
  storage: {
    read: ({ block }) => Boolean(block.builder?.freeLayout),
    write: ({ block }, value) => {
      if (block.builder?.type !== "hero") return block;
      const builder = { ...block.builder };
      if (value) builder.freeLayout ??= {};
      else delete builder.freeLayout;
      return { ...block, builder };
    },
  },
};

export function placeBannerPart(block: ThemeBlock, device: BannerDevice, part: BannerPart, point: BannerPoint) {
  const layout = block.builder?.freeLayout;
  if (block.builder?.type !== "hero" || !layout || !integer(0, 100)(point.x) || !integer(0, 100)(point.y)) return block;
  const current = bannerPosition(layout, part, device);
  if (current.x === point.x && current.y === point.y) return block;
  return { ...block, builder: { ...block.builder, freeLayout: {
    ...layout, [device]: { ...layout[device], [part]: point },
  } } };
}

function position(part: BannerPart): PropertyField[] {
  return (["x", "y"] as const).map(axis => ({
    id: axis, label: axis.toUpperCase(), help: "Nhập tọa độ hoặc kéo phần tử trên Canvas.",
    control: { kind: "number", min: 0, max: 100, unit: "%" },
    validate: integer(0, 100), reset: "default",
    available: ({ block }) => Boolean(block.builder?.freeLayout),
    defaultValue: ({ device }) => bannerPosition({}, part, device)[axis],
    storage: {
      read: ({ block, device }) => block.builder?.freeLayout?.[device]?.[part]?.[axis],
      write: ({ block, device }, value) => {
        if (!block.builder?.freeLayout || typeof value !== "number") return block;
        return placeBannerPart(block, device, part, { ...bannerPosition(block.builder.freeLayout, part, device), [axis]: value });
      },
    },
  }));
}

function option(id: string, label: string, part: BannerPart, options: Readonly<Record<string, string>>): PropertyField {
  return {
    id, label, control: { kind: id === "align" ? "alignment" : "select", options },
    validate: value => typeof value === "string" && Object.hasOwn(options, value),
    storage: { path: ["builder", "parts", part, id] }, reset: "remove",
  };
}

function element(id: string, label: string, part: BannerPart, fields: PropertyField[]): PropertyNode {
  const design: PropertyField[] = part === "image" ? [option("ratio", "Tỷ lệ ảnh", part, bannerImageRatios)] : [
    option("align", "Căn lề", part, bannerAlignments),
    { id: "fontSize", label: "Cỡ chữ", control: { kind: "number", min: 12, max: 72, unit: "px" },
      validate: integer(12, 72), storage: { path: ["builder", "parts", part, "fontSize"] }, reset: "remove" },
    ...(part === "button" ? appearance(["builder", "parts", part, "appearance"]) : []),
  ];
  return { id, kind: "element", label, groups: [
    { id: "copy", label: "Nội dung", tab: "content", fields },
    { id: "style", label: "Giao diện", tab: "design", fields: design },
    { id: "position", label: "Vị trí", tab: "advanced", fields: position(part) },
  ] };
}

export const bannerPartTrail = { title: ["content", "heading"], body: ["content", "description"], button: ["content", "button"], image: ["image"] } as const;

const visibility: PropertyField = {
  id: "hidden", label: "Ẩn component", control: { kind: "boolean" }, validate: value => typeof value === "boolean",
  defaultValue: false, storage: { path: ["hidden"] }, reset: "default",
};
function sizes(path: string[], entries: Readonly<Record<string, { label: string; min: number; max: number }>>, unit = "px"): PropertyField[] {
  return Object.entries(entries).map(([key, { label, min, max }]): PropertyField => ({
    id: key, label, control: { kind: "size", min, max, unit },
    validate: integer(min, max), storage: { path: [...path, key] }, reset: "remove",
  }));
}
function choice(path: string[], key: keyof typeof blockChoices): PropertyField {
  const { label, options } = blockChoices[key];
  return {
    id: key, label, control: { kind: "select", options },
    validate: value => typeof value === "string" && Object.hasOwn(options, value),
    storage: { path: [...path, key] }, reset: "remove",
  };
}
const blockStyle = ["appearance"];
const borderColor: PropertyField = {
  id: "borderColor", label: blockExtraColors.borderColor, control: { kind: "color" },
  validate: value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value),
  storage: { path: [...blockStyle, "borderColor"] }, reset: "remove",
};
const backgroundImage: PropertyField = {
  id: "backgroundImage", label: "Ảnh nền", control: { kind: "image" }, help: "PNG, JPEG hoặc WebP tối đa 2 MB.",
  validate: value => typeof value === "string" && themeStudioImageKey.test(value),
  storage: { path: [...blockStyle, "backgroundImage"] }, reset: "remove",
};
// Page blocks get the full design set; banner parts and buttons keep the base "Giao diện" fields.
const designGroups = [
  { id: "style", label: "Giao diện", tab: "design", fields: appearance(blockStyle) },
  { id: "spacing", label: "Khoảng cách", tab: "design", fields: sizes(blockStyle, blockSpacing) },
  { id: "text", label: "Chữ", tab: "design", fields: [choice(blockStyle, "textAlign"), choice(blockStyle, "textSize")] },
  { id: "border", label: "Viền và đổ bóng", tab: "design", fields: [
    ...sizes(blockStyle, blockBorderWidth), borderColor, choice(blockStyle, "shadow"),
  ] },
  { id: "background", label: "Ảnh nền", tab: "design", fields: [
    backgroundImage, choice(blockStyle, "backgroundFit"),
    ...sizes(blockStyle, blockOverlay, "%"),
  ] },
] as const;
const banner: ComponentPropertySchema = {
  type: "hero", version: 1, metadata: { label: hero.label, source: "system" },
  root: {
    id: "hero", label: hero.label, kind: "component",
    groups: [...designGroups, { id: "layout", label: "Bố cục và hiển thị", tab: "advanced", fields: [layout, visibility, choice(blockStyle, "hideOn")] }],
    children: [
      { id: "content", label: "Nội dung Banner", kind: "container",
        groups: [{ id: "copy", label: "Văn bản và nút", tab: "content", fields: [content("title"), content("body"), content("button"), content("href")] }],
        children: [
          element("heading", "Tiêu đề", "title", [content("title")]),
          element("description", "Mô tả", "body", [content("body")]),
          element("button", "Nút", "button", [content("button"), content("href")]),
        ] },
      element("image", "Ảnh Banner", "image", [image]),
    ],
  },
};

function legacyCopy(key: "title" | "copy"): PropertyField {
  const { label, max } = componentFields[key];
  return {
    id: key, label, control: { kind: key === "title" ? "text" : "textarea", max },
    validate: value => typeof value === "string" && Array.from(value).length <= max,
    defaultValue: "", storage: { path: [key] }, reset: "default",
  };
}

const announcement: ComponentPropertySchema = {
  type: "announcement", version: 1, metadata: { label: "Thông báo", source: "system" },
  root: { id: "announcement", kind: "component", label: "Thông báo", groups: [
    { id: "copy", label: "Nội dung", tab: "content", fields: [legacyCopy("title"), legacyCopy("copy"), image] },
    ...designGroups, { id: "visibility", label: "Hiển thị", tab: "advanced", fields: [visibility, choice(blockStyle, "hideOn")] },
  ] },
};

const registry: Readonly<Record<string, ComponentPropertySchema>> = { hero: banner, announcement };

export function propertySchemaFor(block: ThemeBlock) {
  const type = block.builder?.type ?? block.kind;
  return Object.hasOwn(registry, type) ? registry[type] : undefined;
}
