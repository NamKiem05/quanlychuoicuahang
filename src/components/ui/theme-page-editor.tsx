"use client";
import { createElement, useEffect, useEffectEvent, useRef, useState, type DragEvent, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { readBlockClipboard, writeBlockClipboard } from "@/lib/theme-block-clipboard";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  blockCompatible, componentFields, componentGroups, componentStatus, componentStatuses, createThemeBlock, fieldsForComponent,
  blockAppearanceStyle, blockChoices, builderDefinition, cartAppearanceLabels, cartColumnRange, cartProductsPercent, createBuilderBlock, pageBuilderRegistry, pageColumnLayouts, type BuilderTemplate, type BuilderType, type CartAppearance,
  canBeThemeHome, contentPageTemplates, themeHeaderLayouts, type InlineTextTag, type RetailBrandAppearance, findThemeHome, themeBlocks, themePageKinds, themePageTemplate, type ContentPageTemplate, type BlockKind, type PageKind, type ThemeBlock, type ThemePage,
} from "@/lib/theme-pages";
import ThemeSections, { ThemeBlockContent, ThemeBlockImage, ThemePageColumns, type BlockData } from "@/components/storefront/theme-sections";
import { maxThemeImageBytes } from "@/lib/theme-studio-image";
import { bannerPartTrail, placeBannerPart, propertySchemaFor } from "@/lib/banner-property-schema";
import { replaceSelectedBlock, resolvePropertySelection, writeProperty } from "@/lib/theme-property-access";
import type { PropertyChange, SelectionPath } from "@/lib/theme-property-schema";
import { themeComponentPreviewData } from "./theme-component-preview-data";
import BuilderPropertyFields from "./builder-property-fields";
import BannerDragHandle from "./banner-drag-handle";
import ThemePropertiesInspector from "./theme-properties-inspector";
import ProductCardPartFields from "./product-card-part-fields";
import ProductGridFields from "./product-grid-fields";
import SidebarIcon, { type SidebarIconName } from "./sidebar-icon";
import RetailMenuFields from "./retail-menu-fields";
import RetailThemeNavigation from "@/components/storefront/retail-theme-navigation";
import RetailThemeBrand from "@/components/storefront/retail-theme-brand";
import RetailBrandFields from "./retail-brand-fields";
import RetailHeaderCart from "@/components/storefront/retail-header-cart";
import ThemeHeader from "@/components/storefront/theme-header";
import RetailCartIconFields from "./retail-cart-icon-fields";
import { ImagePreview } from "@/components/ui/image-field";
import { themeImagePublicUrl } from "@/lib/theme-pages";
import { bannerPartLabels, bannerPosition, productCardLabels, type BannerDevice, type BannerPart, type BannerPoint, type ProductCardPart } from "@/lib/theme-pages";
import BlockAppearanceFields from "./block-appearance-fields";
import RetailCart, { type CartPreviewPanel, type CartPreviewSelection } from "@/components/retail/retail-cart";
import RetailCheckout from "@/components/retail/retail-checkout";
import RetailProductDetail, { type ProductDetailSelection } from "@/components/storefront/retail-product-detail";
import ProductDetailFields from "./product-detail-fields";
import { checkoutPanels, productDetailPanels, resolveRetailMenu, type RetailBrandPart, type RetailMenu, type CheckoutAppearance, type CheckoutPanel, type ProductDetailAppearance, type ProductDetailPanel } from "@/lib/theme-pages";

const sampleCart = themeComponentPreviewData.products.slice(0, 3).map(product => ({
  id: product.id, product: { ...product, description: "", category: "", label: "", stock_quantity: null, optionGroups: [] },
  quantity: 1, unitPrice: product.price, optionLabels: [],
}));
const previewOnly = () => {};
const detailSample = {
  ...sampleCart[0].product, name: "Sản phẩm mẫu", description: "Thông tin minh họa từ catalog cửa hàng.",
  category: "Sản phẩm", stock_quantity: 12,
  variants: [
    { id: "small", attributes: { "Kích thước": "Nhỏ" }, price: 35000, stock: 12 },
    { id: "large", attributes: { "Kích thước": "Lớn" }, price: 49000, stock: 6 },
  ],
};
const detailSampleReviews = Array.from({ length: 10 }, (_, index) => ({
  id: `sample-review-${index}`, dishes: [detailSample.name],
  displayName: `Khách hàng mẫu ${index + 1}`, rating: index % 2 === 0 ? 5 : 4,
  body: "Nội dung đánh giá minh họa.", createdAt: "",
}));

// One recognisable icon per component in the visual editor palette and layer list.
const builderIcons: Record<BuilderType, SidebarIconName> = {
  header: "layoutTop", hero: "image", text: "text", highlights: "reviews", products: "bag",
  cta: "megaphone", footer: "layoutBottom", sidebar: "columns", custom: "components",
};
const blockIcons: Record<BlockKind, SidebarIconName> = {
  announcement: "bell", story: "store", contact: "headset", testimonials: "reviews", categories: "folders",
  new_arrivals: "box", food_menu: "menu", fashion_collection: "bag", beauty_collection: "brush",
  electronics_collection: "box", home_collection: "warehouse",
};
const pageIcons: Record<PageKind, SidebarIconName> = Object.fromEntries(
  Object.keys(themePageKinds).map(kind => [kind, kind === "home" ? "overview" : kind === "product" ? "bag" : kind === "cart" ? "cart" : "pages"]),
) as Record<PageKind, SidebarIconName>;
const blockIcon = (block: ThemeBlock): SidebarIconName => block.builder ? builderIcons[block.builder.type] : blockIcons[block.kind];
type EditorPanel = "components" | "templates" | "layers" | "pages" | "design";
const editorPanels: { id: Exclude<EditorPanel, "templates">; label: string; icon: SidebarIconName }[] = [
  { id: "components", label: "Thêm", icon: "plus" },
  { id: "layers", label: "Lớp", icon: "layers" },
  { id: "pages", label: "Trang", icon: "pages" },
  { id: "design", label: "Thiết kế", icon: "brush" },
];

function HeaderColor({ label, value, onChange }: { label: string; value?: string; onChange: (value?: string) => void }) {
  return <label>{label}
    <span className="theme-color-field" data-unset={value === undefined || undefined}>
      <input type="color" aria-label={`${label}: chọn màu`} value={value ?? "#ffffff"} onChange={event => onChange(event.target.value)} />
      <input type="text" aria-label={`${label}: mã màu`} maxLength={7} spellCheck={false} placeholder="Theo giao diện"
        defaultValue={value ?? ""} key={value ?? "unset"} onBlur={event => {
          const text = event.target.value.trim().toLowerCase();
          if (!text) onChange(undefined);
          else if (/^#?[0-9a-f]{6}$/.test(text)) onChange(text.startsWith("#") ? text : `#${text}`);
          else event.target.value = value ?? "";
        }} />
    </span>
  </label>;
}

function ProductDetailPreview({ appearance, selection }: { appearance?: ProductDetailAppearance; selection?: ProductDetailSelection }) {
  return <div inert={!selection} aria-label="Chi tiết sản phẩm minh họa">
    <RetailProductDetail product={detailSample} store={{ delivery_enabled: true, delivery_radius_m: 5000, bankTransfer: null, phone: null }}
      appearance={appearance} previewSelection={selection} reviews={detailSampleReviews} related={[]} acceptsOrders
      onBack={previewOnly} onRelated={previewOnly} onConfirm={() => null} />
  </div>;
}

function CartLayoutPreview({ appearance, selection }: { appearance?: CartAppearance; selection?: CartPreviewSelection }) {
  return <div inert={!selection} aria-label="Giỏ hàng minh họa">
    <RetailCart appearance={appearance} previewSelection={selection} lines={sampleCart} cartCount={sampleCart.length}
      subtotal={sampleCart.reduce((total, line) => total + line.unitPrice, 0)} discount={0} appliedCode={null}
      promotionInput="" promotionFeedback={null} promotionStale={false} applying={false} acceptsOrders checkoutError=""
      recommendations={[]} onChange={previewOnly} onPromotionInput={previewOnly} onApply={previewOnly} onClear={previewOnly}
      onContinue={previewOnly} onCheckout={previewOnly} onDetail={previewOnly} />
  </div>;
}

function CheckoutLayoutPreview({ appearance, selection }: {
  appearance?: CheckoutAppearance;
  selection?: { active?: CheckoutPanel; select: (panel: CheckoutPanel) => void };
}) {
  const subtotal = sampleCart.reduce((total, line) => total + line.unitPrice, 0);
  return <div inert={!selection} aria-label="Thanh toán minh họa">
    <RetailCheckout appearance={appearance} preview previewSelection={selection}
      lines={sampleCart} cartCount={sampleCart.length} subtotal={subtotal} discount={0} total={subtotal}
      storeName="Cửa hàng mẫu" deliveryEnabled deliveryFee={25000} deliveryRadius={5000} bankTransfer
      fulfillment="pickup" payment="cash_on_pickup" ghnEnabled={false} quoteReady quoteStatus={null}
      promoInput="" promoCode={null} promoFeedback={null} promoStale={false} acceptsOrders submitting={false} applying={false} error=""
      onBack={previewOnly} onSubmit={previewOnly} onFulfillment={previewOnly} onPayment={previewOnly}
      onAddressChange={previewOnly} onPromoInput={previewOnly} onPromoApply={previewOnly} onPromoClear={previewOnly} />
  </div>;
}

export type StudioPageTools = {
  pages: string; components: string;
  initialPage?: string;
  templates?: BuilderTemplate[];
  visualEditor?: { title: string; publishHref: string; detailsHref?: string };
  upload?: (form: FormData) => Promise<{ key?: string; error?: string }>;
};

export default function ThemePageEditor({ pages, update, family, readOnly, width, disabledComponents = [], deprecatedComponents = [], maxCustomPages = 16, studio, navigation = true, previewRevision = 0, preset, zoom = 1, pagePreview = false, storePreview, themeSettings, toolbarSlot, onNavigationChange }: {
  pages: ThemePage[]; update: (pages: ThemePage[] | ((current: ThemePage[]) => ThemePage[]), separateHistory?: boolean) => void;
  family?: string; readOnly: boolean; width: number; disabledComponents?: string[]; deprecatedComponents?: string[]; maxCustomPages?: number;
  studio?: StudioPageTools; navigation?: boolean; previewRevision?: number; preset?: string; zoom?: number; pagePreview?: boolean; storePreview?: BlockData;
  themeSettings?: ReactNode;
  /** Visual editor only: element in the command bar that receives the page picker. */
  toolbarSlot?: HTMLElement | null;
  onNavigationChange?: (open: boolean) => void;
}) {
  const previewDialog = useRef<HTMLDialogElement>(null);
  const productInspector = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const [paletteView, setPaletteView] = useState<EditorPanel>("components");
  const [paletteSearch, setPaletteSearch] = useState("");
  const [inspectorView, setInspectorView] = useState<"content" | "design" | "advanced">("content");
  const [pageId, setPageId] = useState(studio?.initialPage ?? "");
  const [blockId, setBlockId] = useState("");
  const [propertySelection, setPropertySelection] = useState<SelectionPath>();
  const [productSelection, setProductSelection] = useState<{ id: string; part: ProductCardPart }>();
  const [cartSelection, setCartSelection] = useState<{ pageId: string; panel: CartPreviewPanel }>();
  const [cartScreen, setCartScreen] = useState<"cart" | "checkout">("cart");
  const [checkoutSelection, setCheckoutSelection] = useState<CheckoutPanel>();
  const [detailSelection, setDetailSelection] = useState<ProductDetailPanel>();
  const [menuSelected, setMenuSelected] = useState(false);
  const [brandSelection, setBrandSelection] = useState<RetailBrandPart>();
  const [cartIconSelected, setCartIconSelected] = useState(false);
  const [headerSelected, setHeaderSelected] = useState(false);
  const [view, setView] = useState<"pages" | "components" | "layers">("pages");
  const [pageSearch,setPageSearch]=useState("");
  const [kindFilter,setKindFilter]=useState("");
  const matchingPages=pages.filter(p=>(!kindFilter||p.kind===kindFilter) && p.title.toLocaleLowerCase("vi").includes(pageSearch.trim().toLocaleLowerCase("vi")));
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [dropPosition, setDropPosition] = useState<string>();
  const [notice, setNotice] = useState("");
  const [inlineEditing, setInlineEditing] = useState<string>();
  const page = pages.find(p => p.id === pageId) ?? pages[0];
  const isHome = Boolean(page && findThemeHome(pages)?.id === page.id);
  const selected = page?.blocks.find(block => block.id === blockId);
  const statusOf = (kind: BlockKind) => componentStatus(kind, disabledComponents, deprecatedComponents);
  const allowedKinds = (Object.keys(themeBlocks) as BlockKind[]).filter(kind => statusOf(kind) === "active" && blockCompatible(kind, family));
  const selectedFields = selected ? fieldsForComponent(selected.kind) : [];
  const visualEditor = Boolean(studio?.visualEditor);
  const searchPalette = (label: string) => !visualEditor || label.toLocaleLowerCase("vi").includes(paletteSearch.trim().toLocaleLowerCase("vi"));
  const fitZoom = visualEditor && canvasWidth > 0 ? Math.min(zoom, (canvasWidth - 28) / width) : zoom;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!visualEditor || !canvas) return;
    const observer = new ResizeObserver(([entry]) => setCanvasWidth(entry.contentRect.width));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [visualEditor, page?.id, previewRevision]);
  const builder = selected?.builder;
  const rootSelection = page && selected ? { pageId: page.id, blockId: selected.id, trail: [] } : undefined;
  const requestedPath = propertySelection && propertySelection.pageId === rootSelection?.pageId
    && propertySelection.blockId === rootSelection.blockId ? propertySelection : rootSelection;
  const requestedSelection = studio && requestedPath ? resolvePropertySelection(pages, requestedPath, propertySchemaFor) : undefined;
  const inspectorPath = requestedSelection ? requestedPath : rootSelection;
  const inspectorSelection = requestedSelection ?? (studio && rootSelection
    ? resolvePropertySelection(pages, rootSelection, propertySchemaFor) : undefined);
  const bannerDevice: BannerDevice = width <= 520 ? "mobile" : "desktop";
  function selectBanner(blockId: string, trail: readonly string[] = []) {
    setBlockId(blockId);
    setPropertySelection({ pageId: page.id, blockId, trail });
  }

  function editProperty(path: SelectionPath, fieldId: string, change: PropertyChange) {
    update(current => writeProperty(current, path, fieldId, change, { device: bannerDevice, canEdit: !readOnly }, propertySchemaFor),
      change.kind === "reset" || fieldId === "image");
  }
  const productPart = builder?.type === "products" && productSelection?.id === selected?.id ? productSelection?.part : undefined;
  useEffect(() => {
    if (!productPart) return;
    const inspector = productInspector.current;
    if (inspector && inspector.getBoundingClientRect().top > window.innerHeight - 100) {
      inspector.scrollIntoView({ block: "start", inline: "nearest" });
    }
  }, [productPart, selected?.id]);
  const showingCheckout = page?.kind === "cart" && cartScreen === "checkout";
  const showingDetail = Boolean(studio && page?.kind === "product");
  const showingRetailMenu = Boolean(studio && page?.kind === "home");
  const menu: RetailMenu = page?.meta?.retailMenu ?? { mode: "auto", links: [] };
  const menuPreview = showingRetailMenu ? { align: menu.align, colors: menu.colors,
    links: resolveRetailMenu(menu, pages, (storePreview ?? themeComponentPreviewData).categories, "", { pageId: page?.id }),
  } : undefined;
  const editingMenu = showingRetailMenu && menuSelected && !selected && !readOnly;
  const editingBrand = showingRetailMenu && !editingMenu && !selected && !readOnly ? brandSelection : undefined;
  const editingCartIcon = showingRetailMenu && !selected && !readOnly && cartIconSelected;
  const editingHeader = showingRetailMenu && !selected && !readOnly && headerSelected && !menuSelected && !brandSelection && !cartIconSelected;
  const brandName = (storePreview ?? themeComponentPreviewData).store.name;
  const detailPanel = showingDetail ? detailSelection : undefined;
  const cartPanel = !showingCheckout && !selected && cartSelection?.pageId === page?.id ? cartSelection?.panel : undefined;
  const checkoutPanel = showingCheckout ? checkoutSelection : undefined;
  const columns = page?.meta?.columns;
  const cartPercent = cartProductsPercent(page?.meta?.cart?.columns);
  const blockLabel = (block: ThemeBlock) => block.builder
    ? String(block.builder.props.title || builderDefinition(block.builder.type).label)
    : block.title || themeBlocks[block.kind].label;
  const renderPreview = Boolean(studio || pagePreview || storePreview);
  const canAddCustom = pages.length < 16 && pages.filter(item => item.kind === "custom").length < maxCustomPages;
  function edit(patch: Partial<ThemePage>) {
    update(pages.map(item => item.id === page.id ? { ...item, ...patch } : item));
  }
  /** Merge header options into the home page's retailBrand; undefined removes a key. */
  function updateHeader(patch: Partial<RetailBrandAppearance>) {
    const brand: RetailBrandAppearance = { ...page.meta?.retailBrand };
    for (const [key, value] of Object.entries(patch) as [keyof RetailBrandAppearance, unknown][]) {
      if (value === undefined) delete brand[key];
      else Object.assign(brand, { [key]: value });
    }
    const meta = { ...page.meta };
    if (Object.keys(brand).length) meta.retailBrand = brand;
    else delete meta.retailBrand;
    edit({ meta });
  }
  function selectPage(id: string) {
    setPageId(id); setBlockId(""); setCartSelection(undefined); setCartScreen("cart"); setCheckoutSelection(undefined);
    setDetailSelection(undefined); setMenuSelected(false); setBrandSelection(undefined); setCartIconSelected(false); setHeaderSelected(false);
  }
  function openPanel(panel: EditorPanel) {
    // Clicking the open panel's rail button collapses the sidebar; any other button opens it.
    const active = paletteView === panel || (panel === "components" && paletteView === "templates");
    if (active && navigation) { onNavigationChange?.(false); return; }
    setPaletteView(panel);
    if (!navigation) onNavigationChange?.(true);
  }
  function add(kind: PageKind) {
    if (pages.length >= 16 || (kind === "custom" ? !canAddCustom : pages.some(p => p.kind === kind))) return;
    const id = crypto.randomUUID();
    update([...pages, { id, kind, slug: kind === "custom" ? `trang-${id.slice(0,8)}` : kind, title: themePageKinds[kind], description: "", visible: true, blocks: [] }]);
    setPageId(id);
  }
  function addBlock(kind: BlockKind, before?: string) {
    if (readOnly || !page || page.blocks.length >= 16 || !allowedKinds.includes(kind)) return;
    insertBlock(createThemeBlock(kind, crypto.randomUUID()), before);
  }
  function insertBlock(block: ThemeBlock, before?: string) {
    if (readOnly || !page || page.blocks.length >= 16 || !allowedKinds.includes(block.kind)) return;
    const blocks = [...page.blocks];
    const index = before ? blocks.findIndex(item => item.id === before) : blocks.length;
    if (index < 0) return;
    blocks.splice(index, 0, block);
    edit({ blocks });
    setBlockId(block.id); setView("layers");
  }
  function placeInRegion(block: ThemeBlock, region?: ThemeBlock["region"]) {
    const next = { ...block };
    if (region) next.region = region;
    else delete next.region;
    return next;
  }
  const componentType = "application/x-growdesk-component";
  const builderType = "application/x-growdesk-builder-block";
  const templateType = "application/x-growdesk-builder-template";
  const rearrangeType = "application/x-growdesk-block-id";
  function acceptDrop(event: DragEvent, target?: string, sidebarEnd = false) {
    if (readOnly || !page) return;
    const adding = event.dataTransfer.types.includes(componentType);
    const addingBuilder = event.dataTransfer.types.includes(builderType);
    const addingTemplate = event.dataTransfer.types.includes(templateType);
    if (!adding && !addingBuilder && !addingTemplate && !event.dataTransfer.types.includes(rearrangeType)) return;
    event.preventDefault();
    event.stopPropagation();
    const position = target ?? (sidebarEnd ? "sidebar-end" : "end");
    if (event.type !== "drop") { setDropPosition(position); return; }
    setDropPosition(undefined);
    const region = columns ? sidebarEnd ? "sidebar" : page.blocks.find(item => item.id === target)?.region : undefined;
    if (adding) {
      const kind = event.dataTransfer.getData(componentType) as BlockKind;
      if (allowedKinds.includes(kind)) insertBlock(placeInRegion(createThemeBlock(kind, crypto.randomUUID()), region), target);
    }
    else if (addingBuilder) {
      const type = event.dataTransfer.getData(builderType);
      if (Object.hasOwn(pageBuilderRegistry, type)) insertBlock(placeInRegion(createBuilderBlock(type as BuilderType, crypto.randomUUID()), region), target);
    } else if (addingTemplate) {
      const template = studio?.templates?.find(item => item.id === event.dataTransfer.getData(templateType));
      if (template) insertBlock(placeInRegion(templateBlock(template), region), target);
    } else {
      const id = event.dataTransfer.getData(rearrangeType);
      const block = page.blocks.find(item => item.id === id);
      if (!block || id === target) return;
      const blocks = page.blocks.filter(item => item.id !== id);
      const index = target ? blocks.findIndex(item => item.id === target) : blocks.length;
      if (index < 0) return;
      blocks.splice(index, 0, columns ? placeInRegion(block, region) : block);
      edit({ blocks });
    }
  }
  /** New block from a library template: content and design are copied, never linked. */
  function templateBlock(template: BuilderTemplate): ThemeBlock {
    const block = { ...createBuilderBlock(template.builder.type, crypto.randomUUID()), builder: template.builder };
    return template.appearance ? { ...block, appearance: { ...template.appearance } } : block;
  }
  function insertTemplate(template: BuilderTemplate, before?: string) {
    insertBlock(templateBlock(template), before);
  }
  function duplicateBlock(block: ThemeBlock, index: number) {
    insertBlock({ ...block, id: crypto.randomUUID() }, page.blocks[index + 1]?.id);
  }
  function deleteBlock(block: ThemeBlock) {
    if (!window.confirm("Xóa component khỏi bản nháp?")) return;
    edit({ blocks: page.blocks.filter(item => item.id !== block.id) });
    if (blockId === block.id) setBlockId("");
  }
  function toggleHidden(block: ThemeBlock) {
    edit({ blocks: page.blocks.map(item => item.id === block.id ? { ...item, hidden: !item.hidden } : item) });
  }
  /** Block next to this one within the same column region (blocks move inside their region only). */
  function neighborOf(block: ThemeBlock, offset: -1 | 1) {
    const peers = columns ? page.blocks.filter(item => item.region === block.region) : page.blocks;
    return peers[peers.indexOf(block) + offset];
  }
  function editBlock(patch: Partial<ThemeBlock>) {
    edit({ blocks: page.blocks.map(block => {
      if (block.id !== selected?.id) return block;
      const next = { ...block, ...patch };
      if (next.image === undefined) delete next.image;
      if (next.appearance === undefined) delete next.appearance;
      if (next.region === undefined) delete next.region;
      return next;
    }) });
  }
  function moveBannerPart(id: string, part: BannerPart, point: BannerPoint) {
    if (readOnly) return;
    update(current => replaceSelectedBlock(current, { pageId: page.id, blockId: id, trail: bannerPartTrail[part] },
      block => placeBannerPart(block, bannerDevice, part, point)), true);
  }
  function move(from: string, to: string) {
    const order = [...page.blocks];
    const origin = order.findIndex(block => block.id === from);
    const end = order.findIndex(block => block.id === to);
    if (origin < 0 || end < 0 || origin === end) return;
    order.splice(end, 0, ...order.splice(origin, 1));
    edit({ blocks: order });
  }
  function setBuilderText(id: string, key: string, value: string) {
    edit({ blocks: page.blocks.map(block => block.id === id && block.builder
      ? { ...block, builder: { ...block.builder, props: { ...block.builder.props, [key]: value } } } : block) });
  }
  /** Inline text editor for the selected builder block: Enter saves, Esc cancels. */
  function inlineEditor(block: ThemeBlock) {
    if (!block.builder) return undefined;
    const fields: Readonly<Record<string, { label: string; max: number }>> = builderDefinition(block.builder.type).fields;
    return function inlineText(key: string, value: string, tag: InlineTextTag) {
      return createElement(tag, {
      key: `${key}:${value}`, className: "theme-inline-edit", contentEditable: "plaintext-only", suppressContentEditableWarning: true,
      role: "textbox", spellCheck: true, "aria-label": `Sửa ${fields[key]?.label ?? key}`, "data-placeholder": fields[key]?.label ?? "",
      onFocus: () => setInlineEditing(block.id),
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        else if (event.key === "Escape") { event.preventDefault(); event.currentTarget.textContent = value; event.currentTarget.blur(); }
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        setInlineEditing(undefined);
        const max = fields[key]?.max ?? 500;
        const next = Array.from((event.currentTarget.textContent ?? "").replace(/s+/g, " ").trim()).slice(0, max).join("");
        if (next === value) { event.currentTarget.textContent = value; return; }
        setBuilderText(block.id, key, next);
      },
    }, value);
    };
  }
  /** Reason a block cannot be added to this page, or "" when it can. */
  function blockedReason(block: ThemeBlock) {
    if (page.blocks.length >= 16) return "Trang đã đủ 16 khối.";
    if (!allowedKinds.includes(block.kind)) return "Khối này không dùng được cho ngành hàng của giao diện hoặc đang bị tắt trong Thư viện Component.";
    return "";
  }
  function copyBlock(block: ThemeBlock) {
    setNotice(writeBlockClipboard(block) ? `Đã sao chép “${blockLabel(block)}”. Nhấn Ctrl+V để dán, kể cả ở trang khác.` : "Trình duyệt không cho lưu bộ nhớ tạm.");
  }
  function pasteBlock() {
    const block = readBlockClipboard(crypto.randomUUID());
    if (!block) { setNotice("Chưa có khối nào được sao chép."); return; }
    const reason = blockedReason(block);
    if (reason) { setNotice(`Không dán được: ${reason}`); return; }
    // Paste right after the selected block (same column), otherwise at the end of the page.
    const after = selected ? page.blocks[page.blocks.indexOf(selected) + 1]?.id : undefined;
    insertBlock(placeInRegion(block, columns ? selected?.region : undefined), after);
    setNotice(`Đã dán “${blockLabel(block)}”.`);
  }
  /** Blocks in canvas order, as the visual editor shows them (hidden ones included). */
  const canvasBlocks = page ? page.blocks.filter(block => (visualEditor || !block.hidden) && blockCompatible(block.kind, family)) : [];
  function selectSibling(offset: -1 | 1) {
    const index = selected ? canvasBlocks.indexOf(selected) : -1;
    const next = canvasBlocks[index < 0 ? (offset > 0 ? 0 : canvasBlocks.length - 1) : index + offset];
    if (!next) return;
    setPropertySelection(undefined); setProductSelection(undefined); setBlockId(next.id);
    document.querySelector(`[data-editor-block="${next.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (event.defaultPrevented || !page || target?.closest("input,textarea,select,[contenteditable],dialog[open]")) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => { event.preventDefault(); action(); };
    if (command && !event.altKey && key === "v") return run(pasteBlock);
    if (!selected) {
      if (!command && !event.altKey && (key === "arrowdown" || key === "arrowup")) run(() => selectSibling(key === "arrowdown" ? 1 : -1));
      return;
    }
    // Leave Ctrl+C alone while the user has text selected, so normal copying still works.
    if (command && (key === "c" || key === "x") && !window.getSelection()?.isCollapsed) return;
    if (command && key === "c") return run(() => copyBlock(selected));
    if (command && key === "x") return run(() => { copyBlock(selected); deleteBlock(selected); });
    if (command && key === "d") return run(() => {
      const reason = blockedReason(selected);
      if (reason) setNotice(`Không nhân bản được: ${reason}`);
      else duplicateBlock(selected, page.blocks.indexOf(selected));
    });
    if (command) return;
    if (key === "delete" || key === "backspace") return run(() => deleteBlock(selected));
    if (key === "escape") return run(() => { setBlockId(""); setPropertySelection(undefined); setProductSelection(undefined); });
    if (key === "arrowup" || key === "arrowdown") {
      const offset = key === "arrowdown" ? 1 : -1;
      return run(() => {
        if (!event.altKey) { selectSibling(offset); return; }
        const neighbor = neighborOf(selected, offset);
        if (neighbor) move(selected.id, neighbor.id);
      });
    }
  });
  useEffect(() => {
    if (!visualEditor || readOnly) return;
    const listener = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [visualEditor, readOnly]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  async function upload(file: File) {
    if (!studio?.upload || !selected || selected.kind !== "announcement" || uploading) return;
    if (!file.size || file.size > maxThemeImageBytes) { setUploadMessage("Chọn ảnh có dung lượng tối đa 2 MB."); return; }
    const form = new FormData();
    form.set("image", file);
    setUploading(true);
    setUploadMessage("Đang tải ảnh…");
    try {
      const result = await studio.upload(form);
      if (!result.key) { setUploadMessage(result.error ?? "Chưa tải được ảnh."); return; }
      const image = result.key;
      update(current => current.map(item => item.id === page.id
        ? { ...item, blocks: item.blocks.map(block => block.id === selected.id ? { ...block, image } : block) } : item));
      setUploadMessage("Đã tải ảnh. Ảnh sẽ xuất hiện trên website sau khi phát hành và áp dụng phiên bản.");
    } catch {
      setUploadMessage("Chưa tải được ảnh. Kiểm tra kết nối và thử lại.");
    } finally {
      setUploading(false);
    }
  }
  const pageLayoutControls = studio && !readOnly && page && <>
    {page.kind !== "cart" && <label>Bố cục trang
      <select value={columns ?? ""} onChange={event => {
        const meta = { ...page.meta };
        const layout = event.target.value as keyof typeof pageColumnLayouts;
        if (Object.hasOwn(pageColumnLayouts, layout)) meta.columns = layout;
        else delete meta.columns;
        edit({ meta });
      }}>
        <option value="">Một cột</option>
        {Object.entries(pageColumnLayouts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>}
    {page.kind === "cart" && !showingCheckout && <details open>
      <summary>Bố cục giỏ hàng bán lẻ</summary>
      <label>Tỷ lệ danh sách / tóm tắt · {cartPercent === undefined ? "Mặc định" : `${cartPercent}% / ${100 - cartPercent}%`}
        <input type="range" min={cartColumnRange.min} max={cartColumnRange.max}
          value={cartPercent ?? cartColumnRange.initial}
          aria-valuetext={cartPercent === undefined ? "Mặc định" : `${cartPercent}% danh sách, ${100 - cartPercent}% tóm tắt`}
          onChange={event => edit({ meta: { ...page.meta, cart: { ...page.meta?.cart, columns: Number(event.target.value) } } })} />
      </label>
      <button type="button" disabled={cartPercent === undefined} onClick={() => {
          const cart = { ...page.meta?.cart };
          delete cart.columns;
          edit({ meta: { ...page.meta, cart } });
      }}>Dùng tỷ lệ mặc định</button>
      <small>Hai cột xếp dọc khi vùng hiển thị hẹp hơn 720 px.</small>
    </details>}
  </>;
  const homeId = findThemeHome(pages)?.id;
  const pagesPanel = visualEditor && page && <div className="theme-editor-panel-body">
    <h3>Trang của giao diện</h3>
    <ul className="theme-editor-page-list">{pages.map(item => <li key={item.id}>
      <button type="button" aria-current={item.id === page.id ? "page" : undefined} onClick={() => selectPage(item.id)}>
        <SidebarIcon name={pageIcons[item.kind]} /><span>{item.title || themePageKinds[item.kind]}</span>
        {homeId === item.id && <small>Trang chủ</small>}{!item.visible && <small>Ẩn</small>}
      </button>
    </li>)}</ul>
    {!readOnly && <div className="theme-editor-add-pages">
      {(["home", "product", "cart"] as const).filter(kind => pages.length < 16 && !pages.some(item => item.kind === kind)).map(kind =>
        <button key={kind} type="button" onClick={() => add(kind)}><SidebarIcon name="plus" /> Thêm trang {themePageKinds[kind]}</button>)}
    </div>}
    {studio && <Link className="theme-editor-panel-link" href={studio.pages}>Quản lý trang, SEO và trang tùy chỉnh →</Link>}
    {pageLayoutControls && <div className="theme-editor-panel-section"><h4>Bố cục trang đang sửa</h4>{pageLayoutControls}</div>}
  </div>;
  const designPanel = visualEditor && <div className="theme-editor-panel-body">
    <h3>Thiết kế chung</h3>
    {themeSettings ?? <p>Không có thiết lập.</p>}
    <p className="theme-editor-hint">Thứ tự khối trang chủ, kiểu giao diện và số cột sản phẩm nằm ở mục <b>Bố cục chung</b> trên thanh công cụ.</p>
  </div>;
  const cartSteps = studio && page?.kind === "cart" && <div className="theme-studio-tools" role="group" aria-label="Bước mua hàng">
    <button type="button" aria-pressed={!showingCheckout} onClick={() => setCartScreen("cart")}>Giỏ hàng</button>
    <button type="button" aria-pressed={showingCheckout} onClick={() => { setBlockId(""); setCartScreen("checkout"); }}>Thanh toán</button>
  </div>;
  return <section className="theme-studio-panel theme-page-editor">
    <h3>Trang và thư viện component</h3>
    {visualEditor && toolbarSlot && createPortal(<>
      {pages.length > 0 && <label className="theme-editor-page-picker"><SidebarIcon name={page ? pageIcons[page.kind] : "pages"} />
        <span className="theme-editor-sr">Trang đang sửa</span>
        <select value={page?.id} onChange={event => selectPage(event.target.value)}>
          {pages.map(item => <option key={item.id} value={item.id}>{item.title || themePageKinds[item.kind]}</option>)}
        </select>
      </label>}
      {cartSteps}
      {page && <button type="button" className="theme-editor-preview-button" title="Xem trước toàn trang" onClick={() => previewDialog.current?.showModal()}>
        <SidebarIcon name="eye" /> Xem trước</button>}
    </>, toolbarSlot)}
    {studio && !visualEditor && <nav className="theme-studio-tools" aria-label="Điều hướng thiết kế">
      <Link href={studio.pages}>Quản lý và tạo trang</Link><Link href={studio.components}>Thư viện Component</Link>
      {!readOnly && pages.length < 16 && !pages.some(item => item.kind === "home") &&
        <button type="button" onClick={() => add("home")}>Thêm trang Trang chủ</button>}
      {!readOnly && pages.length < 16 && !pages.some(item => item.kind === "product") &&
        <button type="button" onClick={() => add("product")}>Thêm trang Chi tiết sản phẩm</button>}
      {!readOnly && pages.length < 16 && !pages.some(item => item.kind === "cart") &&
        <button type="button" onClick={() => add("cart")}>Thêm trang Giỏ hàng</button>}
      {page && <button type="button" onClick={() => previewDialog.current?.showModal()}>Xem trước toàn trang</button>}
    </nav>}
    {studio && page && <dialog ref={previewDialog} className="builder-preview-dialog" aria-label="Xem trước trang">
      <button type="button" onClick={() => previewDialog.current?.close()}>Thoát xem trước</button>
      <div className="appearance-preview builder-preview-page" data-theme={preset} style={{ maxWidth: width }}>
        {showingDetail ? <ProductDetailPreview appearance={page.meta?.detail} />
          : showingCheckout ? <CheckoutLayoutPreview appearance={page.meta?.cart?.checkout} />
          : page.kind === "cart" ? <CartLayoutPreview appearance={page.meta?.cart} />
          : <ThemeSections {...(storePreview ?? themeComponentPreviewData)} pages={pages} page={page} family={family} base="" preview
              retailBrand={showingRetailMenu ? <div className="retail-header-appearance-preview">
                <RetailThemeBrand name={brandName} appearance={page.meta?.retailBrand} home="/" preview />
                <RetailHeaderCart count={3} appearance={page.meta?.retailCartIcon} />
              </div> : undefined}
              retailNavigation={menuPreview ? <RetailThemeNavigation navigation={menuPreview} preview /> : undefined} />}
      </div>
    </dialog>}
    {!visualEditor && pages.length > 0 && <label>Trang<select value={page?.id} onChange={event => selectPage(event.target.value)}>
      {pages.map(item => <option key={item.id} value={item.id}>{item.title || themePageKinds[item.kind]}</option>)}
    </select></label>}
    {!visualEditor && cartSteps}
    {studio && !page && <p>Chưa có trang. Tạo trang trong Quản lý trang để bắt đầu.</p>}
    {!readOnly && !studio && <div className="theme-editor-switch" role="group" aria-label="Công cụ trang">{(["pages","components","layers"] as const).map((tab, index) =>
      <button type="button" key={tab} aria-pressed={tab === view} onClick={() => setView(tab)}>{["Trang", "Component", "Lớp"][index]}</button>)}</div>}
    {!readOnly && !studio && view === "pages" && <>
      <div className="theme-form-grid"><label>Tìm trang<input type="search" value={pageSearch} onChange={event=>setPageSearch(event.target.value)}/></label>
        <label>Loại trang<select value={kindFilter} onChange={event=>setKindFilter(event.target.value)}><option value="">Tất cả</option>{Object.entries(themePageKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
      {(pageSearch||kindFilter)&&<div className="theme-studio-tools">{matchingPages.length?matchingPages.map(p=><button key={p.id} type="button" onClick={()=>{setPageId(p.id);setBlockId("");}}>{p.title}</button>):<p>Chưa có trang phù hợp.</p>}</div>}
      <label>Thêm trang<select value="" onChange={event => { if (event.target.value) add(event.target.value as PageKind); }}>
        <option value="">Chọn loại trang</option>{Object.entries(themePageKinds).map(([kind,label]) =>
          <option key={kind} value={kind} disabled={pages.length >= 16 || (kind === "custom" ? !canAddCustom : pages.some(item => item.kind === kind))}>{label}</option>)}
      </select></label>
      {page && <>
        <label>Tên trang và tiêu đề SEO<input value={page.title} maxLength={100} onChange={event => edit({ title: event.target.value })} /></label>
        <label>Mô tả SEO<textarea value={page.description} maxLength={240} onChange={event => edit({ description: event.target.value })} /></label>
        {canBeThemeHome(page.kind)&&<button type="button" disabled={isHome||!page.visible} onClick={()=>update(pages.map(p=>({...p,meta:{...p.meta,homepage:p.id===page.id}})))}>{isHome?"Đang là trang chủ":"Đặt làm trang chủ"}</button>}
        <label><input type="checkbox" checked={page.meta?.navigation??["contact","about","custom","products","search","cart"].includes(page.kind)} onChange={event=>edit({meta:{...page.meta,navigation:event.target.checked}})}/> Hiển thị trong menu</label>
        {page.kind === "custom" && <>
          <label>Mẫu trang<select value={page.meta?.template??"content"} onChange={event=>edit({meta:{...page.meta,template:event.target.value as ContentPageTemplate}})}>{Object.entries(contentPageTemplates).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
          <label>Đường dẫn<input value={page.slug} maxLength={64} onChange={event => edit({ slug: event.target.value })} /></label>
          <label><input type="checkbox" checked={page.visible} disabled={isHome} onChange={event => edit({ visible: event.target.checked })} /> Công khai trang</label>
          <button type="button" disabled={isHome} onClick={() => { if (window.confirm("Xóa trang tùy chỉnh này khỏi bản nháp?")) update(pages.filter(item => item.id !== page.id)); }}>Xóa trang</button>
        </>}
        <button type="button" disabled={!canAddCustom || page.blocks.some(block => statusOf(block.kind) !== "active")} onClick={() => {
          const id = crypto.randomUUID();
          const duplicate = { ...page, kind: "custom" as const, id, slug: `trang-${id.slice(0,8)}`, blocks: page.blocks.map(block => ({ ...block, id: crypto.randomUUID() })) };
          if (page.meta) {
            duplicate.meta = { ...page.meta, homepage: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
            delete duplicate.meta.cart;
            delete duplicate.meta.detail;
            delete duplicate.meta.retailMenu;
            delete duplicate.meta.retailBrand;
            delete duplicate.meta.retailCartIcon;
          }
          update([...pages, duplicate]);
          setPageId(id);
        }}>Nhân bản thành trang tùy chỉnh</button>
        <div className="theme-studio-tools">{[-1,1].map(direction => <button key={direction} type="button" disabled={!pages[pages.indexOf(page)+direction]} onClick={() => {
          const index = pages.indexOf(page); const order = [...pages];
          order.splice(index + direction, 0, ...order.splice(index, 1)); update(order);
        }}>{direction < 0 ? "Đưa lên" : "Đưa xuống"}</button>)}</div>
      </>}
    </>}
    {!readOnly && page && view === "components" && <div className="theme-library-grid">
      {allowedKinds.map(kind =>
        <button key={kind} type="button" disabled={page.blocks.length >= 16} draggable={page.blocks.length < 16}
          onDragStart={event => event.dataTransfer.setData(componentType, kind)} onClick={() => addBlock(kind)}>+ {themeBlocks[kind].label}</button>)}
    </div>}
    {page && (studio || view === "layers" || view === "components" || readOnly) && <div className={visualEditor
      ? `theme-studio-grid theme-editor-grid${navigation ? "" : " is-panel-closed"}`
      : `theme-studio-grid${studio && !navigation ? " is-collapsed" : ""}`}>
      {visualEditor && <nav className="theme-editor-rail" aria-label="Bảng công cụ">
        {editorPanels.map(item => {
          const active = navigation && (paletteView === item.id || (item.id === "components" && paletteView === "templates"));
          return <button key={item.id} type="button" aria-pressed={active} title={active ? `Thu gọn ${item.label}` : item.label}
            onClick={() => openPanel(item.id)}><SidebarIcon name={item.icon} /><span>{item.label}</span></button>;
        })}
      </nav>}
      <div className="theme-studio-panel theme-layer-list" hidden={Boolean(studio && !navigation)}>
        {visualEditor && paletteView === "pages" ? pagesPanel : visualEditor && paletteView === "design" ? designPanel : showingDetail ? <>
          <h3>Các vùng chi tiết sản phẩm</h3>
          {(Object.keys(productDetailPanels) as ProductDetailPanel[]).map(panel => <button key={panel} type="button"
            disabled={readOnly} aria-pressed={detailPanel === panel} onClick={() => setDetailSelection(panel)}>{productDetailPanels[panel]}</button>)}
        </> : showingCheckout ? <>
          <h3>Các vùng thanh toán</h3>
          {(Object.keys(checkoutPanels) as CheckoutPanel[]).map(panel => <button key={panel} type="button"
            disabled={readOnly} aria-pressed={checkoutPanel === panel} onClick={() => setCheckoutSelection(panel)}>{checkoutPanels[panel]}</button>)}
        </> : <>
        {visualEditor && paletteView !== "layers" && <>
          <h3>Thêm phần tử</h3>
          <div className="theme-editor-tabs" role="group" aria-label="Thư viện phần tử">
            <button type="button" aria-pressed={paletteView === "components"} onClick={() => setPaletteView("components")}>Component</button>
            <button type="button" aria-pressed={paletteView === "templates"} onClick={() => setPaletteView("templates")}>Khối có sẵn</button>
          </div>
          <label className="theme-editor-search"><SidebarIcon name="search" />
            <input type="search" aria-label="Tìm phần tử" placeholder="Tìm phần tử…" value={paletteSearch} onChange={event => setPaletteSearch(event.target.value)} />
          </label>
          <p className="theme-editor-hint">Bấm để thêm vào cuối trang, hoặc kéo thả vào vị trí trên canvas.</p>
        </>}
        {(!visualEditor || paletteView === "layers") && <>
        <h3>Các lớp</h3>{page.blocks.length === 0 && <p>Chưa có component.</p>}
        {showingRetailMenu && !readOnly && <button type="button" aria-pressed={editingMenu}
          onClick={() => { setBlockId(""); setBrandSelection(undefined); setCartIconSelected(false); setMenuSelected(true); }}>Menu đầu trang</button>}
        {page.blocks.filter(block => !readOnly || !block.hidden).map((block, index) => <div className="theme-layer-row" key={block.id} draggable={!readOnly}
          onDragStart={event => event.dataTransfer.setData(rearrangeType, block.id)} onDragEnd={() => setDropPosition(undefined)} onDragOver={event => acceptDrop(event, block.id)}
          onDrop={event => acceptDrop(event, block.id)}>
          {readOnly ? <strong>{blockLabel(block)}</strong> :
            <button type="button" aria-pressed={selected?.id === block.id} onClick={() => {
              setPropertySelection(undefined);
              setBlockId(block.id);
            }}>
              {visualEditor && <SidebarIcon name={blockIcon(block)} />}
              {blockLabel(block)}{block.hidden ? " · Ẩn" : ""}
              {statusOf(block.kind) !== "active" && ` · ${componentStatuses[statusOf(block.kind)]}`}
            </button>}
          {!readOnly && <><button type="button" aria-label="Đưa component lên" title="Đưa lên" disabled={index === 0} onClick={() => move(block.id, page.blocks[index-1].id)}>{visualEditor ? <SidebarIcon name="arrowUp" /> : "↑"}</button><button type="button" aria-label="Đưa component xuống" title="Đưa xuống" disabled={index === page.blocks.length-1} onClick={() => move(block.id, page.blocks[index+1].id)}>{visualEditor ? <SidebarIcon name="arrowDown" /> : "↓"}</button></>}
          {!readOnly && visualEditor && <button type="button" aria-label={block.hidden ? `Hiện ${blockLabel(block)}` : `Ẩn ${blockLabel(block)}`}
            title={block.hidden ? "Hiện khối" : "Ẩn khối"} aria-pressed={block.hidden} onClick={() => toggleHidden(block)}>
            <SidebarIcon name={block.hidden ? "eyeOff" : "eye"} /></button>}
        </div>)}
        </>}
        {studio && (!visualEditor || paletteView === "components" || paletteView === "templates") && <details className="theme-editor-palette" open={visualEditor || undefined}><summary>Thêm component</summary>
          {(!visualEditor || paletteView === "components") && <>
          {allowedKinds.includes("announcement") && <fieldset><legend>Dựng trang</legend>
            {(Object.keys(pageBuilderRegistry) as BuilderType[]).filter(type => searchPalette(builderDefinition(type).label)).map(type => <button type="button" key={type}
              disabled={page.blocks.length >= 16} draggable={page.blocks.length < 16}
              onDragStart={event => event.dataTransfer.setData(builderType, type)} onDragEnd={() => setDropPosition(undefined)}
              onClick={() => insertBlock(placeInRegion(createBuilderBlock(type, crypto.randomUUID()), columns && type === "sidebar" ? "sidebar" : undefined))}>
              {visualEditor && <span className="theme-editor-tile-icon"><SidebarIcon name={builderIcons[type]} /></span>}
              {!visualEditor && "+ "}{builderDefinition(type).label}</button>)}
          </fieldset>}
          {!allowedKinds.length && <p>Không có component được phép thêm.</p>}
          {Object.entries(componentGroups).map(([group, label]) => {
            const kinds = allowedKinds.filter(kind => themeBlocks[kind].group === group && searchPalette(themeBlocks[kind].label));
            if (!kinds.length) return null;
            return <fieldset key={group}><legend>{label}</legend>{kinds.map(kind => {
              return <button type="button" key={kind} disabled={page.blocks.length >= 16} draggable={page.blocks.length < 16}
                onDragStart={event => event.dataTransfer.setData(componentType, kind)} title={themeBlocks[kind].description} onClick={() => addBlock(kind)}>
                {visualEditor && <span className="theme-editor-tile-icon"><SidebarIcon name={blockIcons[kind]} /></span>}
                {!visualEditor && "+ "}{themeBlocks[kind].label}
              </button>;
            })}</fieldset>;
          })}
          </>}
          {(!visualEditor || paletteView === "templates") && (visualEditor || Boolean(studio.templates?.length)) && allowedKinds.includes("announcement") && <fieldset><legend>Component tùy chỉnh</legend>
            {visualEditor && <Link href={studio.components} className="theme-editor-create-component">＋ Mở thư viện component</Link>}
            {studio.templates?.filter(template => searchPalette(template.name)).map(template => <button type="button" key={template.id}
              disabled={page.blocks.length >= 16} draggable={page.blocks.length < 16}
              onDragStart={event => event.dataTransfer.setData(templateType, template.id)} onDragEnd={() => setDropPosition(undefined)}
              onClick={() => insertTemplate(template)}>
              {visualEditor && <span className="theme-editor-tile-icon"><SidebarIcon name="components" /></span>}
              {!visualEditor && "+ "}{template.name}</button>)}
          </fieldset>}
        </details>}
        {!visualEditor && <>{themeSettings}{pageLayoutControls}</>}
        </>}
      </div>
      <div className="theme-studio-canvas" key={previewRevision} ref={canvasRef}>{visualEditor && <p className="theme-editor-notice" role="status" aria-live="polite" data-visible={Boolean(notice) || undefined}>{notice}</p>}{renderPreview && <p className="theme-studio-fixture">{storePreview ? storePreview.store.name : "Dữ liệu minh họa"} · {width} px</p>}
      <div className={renderPreview ? "theme-page-canvas appearance-preview" : "theme-page-canvas"} data-theme={preset}
        onDragOver={event => acceptDrop(event)} onDrop={event => acceptDrop(event)}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropPosition(undefined);
        }}
        data-page-template={themePageTemplate(page)} style={renderPreview ? { width, zoom: Math.max(0.2, fitZoom) } : { maxWidth: width }}>
        {!readOnly && !showingDetail && page.kind !== "cart" && !page.blocks.some(block => (visualEditor || !block.hidden) && blockCompatible(block.kind, family)) && <p>Kéo component vào đây để thêm vào trang.</p>}
        {renderPreview && !showingDetail && page.kind !== "home" && !(studio && page.kind === "cart") && <h1>{page.title}</h1>}
        {showingRetailMenu && <ThemeHeader settings={page.meta?.retailBrand} className="theme-header-preview"
          brand={<RetailThemeBrand name={brandName} appearance={page.meta?.retailBrand} home="/" preview selected={editingBrand}
            onSelect={readOnly ? undefined : part => { setBlockId(""); setMenuSelected(false); setCartIconSelected(false); setHeaderSelected(false); setBrandSelection(part); }} />}
          navigation={menuPreview ? <RetailThemeNavigation navigation={menuPreview} preview selected={editingMenu}
          onSelect={readOnly ? undefined : () => { setBlockId(""); setBrandSelection(undefined); setCartIconSelected(false); setHeaderSelected(false); setMenuSelected(true); }} /> : undefined}
          catalogLink={<span className="theme-header-preview-link">Xem tất cả sản phẩm</span>}
          cart={<RetailHeaderCart count={3} appearance={page.meta?.retailCartIcon} selected={readOnly ? undefined : editingCartIcon}
            onClick={readOnly ? undefined : () => { setBlockId(""); setMenuSelected(false); setBrandSelection(undefined); setHeaderSelected(false); setCartIconSelected(true); }} />}>
          {!readOnly && <button type="button" className="theme-header-settings" aria-pressed={editingHeader}
            onClick={() => { setBlockId(""); setMenuSelected(false); setBrandSelection(undefined); setCartIconSelected(false); setHeaderSelected(true); }}>
            <SidebarIcon name="settings" /> Bố cục header</button>}
        </ThemeHeader>}
        {showingDetail && <ProductDetailPreview appearance={page.meta?.detail} selection={readOnly ? undefined : {
          active: detailPanel, select: setDetailSelection,
        }} />}
        {studio && showingCheckout && <CheckoutLayoutPreview appearance={page.meta?.cart?.checkout} selection={readOnly ? undefined : {
          active: checkoutPanel, select: setCheckoutSelection,
        }} />}
        {studio && page.kind === "cart" && !showingCheckout && <CartLayoutPreview appearance={page.meta?.cart} selection={readOnly ? undefined : {
          active: cartPanel,
          select: panel => { setBlockId(""); setCartSelection({ pageId: page.id, panel }); },
        }} />}
        {/* The visual editor keeps hidden blocks on the canvas (dimmed) so they can be shown again in place. */}
        {!showingCheckout && !showingDetail && <ThemePageColumns columns={columns} blocks={page.blocks.filter(block => (visualEditor || !block.hidden) && (!renderPreview || blockCompatible(block.kind, family)))}
          sidebarPlaceholder={columns && !readOnly ? <div className="theme-sidebar-drop" data-active={dropPosition === "sidebar-end" || undefined}
            onDragOver={event => acceptDrop(event, undefined, true)} onDrop={event => acceptDrop(event, undefined, true)}>Thả component vào cột phụ</div> : undefined}
          renderBlock={block => renderPreview
        ? <section key={block.id} className="published-theme-block studio-preview-block" style={blockAppearanceStyle(block.appearance)} data-block-appearance={Boolean(block.appearance) || undefined} data-block-text={Boolean(block.appearance?.text) || undefined} data-builder-block={Boolean(block.builder) || undefined} data-selected={selected?.id === block.id} data-drop-before={dropPosition === block.id || undefined} data-hidden={(visualEditor && (block.hidden || block.appearance?.hideOn === bannerDevice)) || undefined} data-editor-block={block.id}
          draggable={Boolean((studio || storePreview) && !readOnly && !block.builder?.freeLayout && inlineEditing !== block.id)}
          onDragStart={event => event.dataTransfer.setData(rearrangeType, block.id)} onDragEnd={() => setDropPosition(undefined)}
          onDragOver={event => acceptDrop(event, block.id)}
          onDrop={event => acceptDrop(event, block.id)}
          onClick={!readOnly && (studio || storePreview) ? event => {
            if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
            setPropertySelection(undefined);
            setProductSelection(undefined);
            setBlockId(block.id);
          } : undefined}>
          {visualEditor && selected?.id === block.id && <span className="theme-editor-active-block">{blockLabel(block)}</span>}
          {visualEditor && (block.hidden || block.appearance?.hideOn === bannerDevice) && <span className="theme-editor-hidden-badge"><SidebarIcon name="eyeOff" />
            {block.hidden ? "Đang ẩn" : bannerDevice === "mobile" ? "Ẩn trên điện thoại" : "Ẩn trên máy tính"}</span>}
          {!readOnly && visualEditor && <div className="builder-block-tools theme-editor-block-tools" role="toolbar" aria-label={`Thao tác với ${blockLabel(block)}`}>
            {block.builder?.type === "hero" && <button type="button" className="is-text" title="Chỉnh vùng nội dung Banner"
              onClick={event => { event.stopPropagation(); selectBanner(block.id, ["content"]); }}>Nội dung</button>}
            {([-1, 1] as const).map(offset => {
              const neighbor = neighborOf(block, offset);
              const label = offset < 0 ? "Đưa khối lên" : "Đưa khối xuống";
              return <button key={offset} type="button" title={`${label} (Alt+${offset < 0 ? "↑" : "↓"})`} aria-label={label} disabled={!neighbor}
                onClick={() => neighbor && move(block.id, neighbor.id)}><SidebarIcon name={offset < 0 ? "arrowUp" : "arrowDown"} /></button>;
            })}
            <button type="button" title="Nhân bản (Ctrl+D)" aria-label="Nhân bản" disabled={page.blocks.length >= 16 || !allowedKinds.includes(block.kind)}
              onClick={() => duplicateBlock(block, page.blocks.indexOf(block))}><SidebarIcon name="copy" /></button>
            <button type="button" title={block.hidden ? "Hiện khối trên website" : "Ẩn khối khỏi website"} aria-label={block.hidden ? "Hiện khối" : "Ẩn khối"}
              aria-pressed={block.hidden} onClick={() => toggleHidden(block)}><SidebarIcon name={block.hidden ? "eyeOff" : "eye"} /></button>
            <button type="button" className="is-danger" title="Xóa khối (Delete)" aria-label="Xóa khối"
              onClick={event => { event.stopPropagation(); deleteBlock(block); }}><SidebarIcon name="trash" /></button>
          </div>}
          {!readOnly && !visualEditor && (studio || storePreview) && <div className="builder-block-tools" role="group" aria-label={`Thao tác với ${blockLabel(block)}`}>
            {studio && block.builder?.type === "hero" && <button type="button" title="Chỉnh vùng nội dung Banner"
              onClick={event => { event.stopPropagation(); selectBanner(block.id, ["content"]); }}>Nội dung</button>}
            {[-1, 1].map(offset => {
              const peers = columns ? page.blocks.filter(item => item.region === block.region) : page.blocks;
              const neighbor = peers[peers.indexOf(block) + offset];
              const label = offset < 0 ? "Đưa khối lên" : "Đưa khối xuống";
              return <button key={offset} type="button" title={label} aria-label={label} disabled={!neighbor}
                onClick={() => neighbor && move(block.id, neighbor.id)}>{offset < 0 ? "↑" : "↓"}</button>;
            })}
            <button type="button" title="Nhân đôi" aria-label="Nhân đôi" disabled={page.blocks.length >= 16 || !allowedKinds.includes(block.kind)} onClick={event => { event.stopPropagation(); duplicateBlock(block, page.blocks.indexOf(block)); }}>⧉</button>
            <button type="button" title="Xóa khối" aria-label="Xóa khối" onClick={() => deleteBlock(block)}>×</button>
          </div>}
          <ThemeBlockContent block={block} data={storePreview ?? themeComponentPreviewData} hideBrand={showingRetailMenu} bannerDevice={bannerDevice}
            editText={visualEditor && !readOnly && selected?.id === block.id ? inlineEditor(block) : undefined}
            decorateProduct={studio && !readOnly && block.builder?.type === "products" ? (part, content) => <>
              <div inert>{content || <span className="builder-banner-placeholder">{productCardLabels[part]}</span>}</div>
              <button type="button" className="builder-banner-select" aria-label={`Chỉnh ${productCardLabels[part]} trên thẻ mẫu`}
                aria-pressed={productPart === part && selected?.id === block.id} onClick={event => {
                  event.stopPropagation();
                  setBlockId(block.id);
                  setProductSelection({ id: block.id, part });
                }} />
            </> : undefined}
            decorateBanner={studio && !readOnly && block.builder?.type === "hero" ? (part, content) => <>
              <div inert>{content || <span className="builder-banner-placeholder">{bannerPartLabels[part]}</span>}</div>
              <BannerDragHandle part={part} selected={inspectorSelection?.node.id === bannerPartTrail[part].at(-1) && selected?.id === block.id}
                point={block.builder?.freeLayout ? bannerPosition(block.builder.freeLayout, part, bannerDevice) : undefined}
                onMove={point => moveBannerPart(block.id, part, point)}
                onSelect={() => selectBanner(block.id, bannerPartTrail[part])} />
            </> : undefined}
            navigation={menuPreview && block.builder?.type === "header" ? [] : pages.filter(item => item.visible && item.kind !== "product").map(item => ({ label: item.title, href: `#${item.slug}` }))} />
        </section>
        : <article key={block.id} className="theme-studio-panel">
        <strong>{block.title || themeBlocks[block.kind].label}</strong>{block.copy && <p>{block.copy}</p>}
        <ThemeBlockImage image={block.image} />
        {themeBlocks[block.kind].source !== "text" && <small>Nguồn dữ liệu · {themeBlocks[block.kind].label}</small>}
      </article>} />}
      {!readOnly && dropPosition === "end" && <div className="builder-drop-end" aria-hidden="true" />}
      </div></div>
      {studio && !readOnly && page.kind === "cart" && cartPanel && <aside className="theme-studio-panel">
        <h3>{cartPanel === "list" ? "Danh sách sản phẩm" : cartAppearanceLabels[cartPanel]}</h3>
        {(cartPanel === "title" ? ["title"] as const : cartPanel === "summary" ? ["summary", "checkout"] as const : []).map(key =>
          <label key={key}>{cartAppearanceLabels[key]}
            <input maxLength={60} value={page.meta?.cart?.labels?.[key] ?? ""} placeholder="Dùng nhãn mặc định" onChange={event => {
              const labels = { ...page.meta?.cart?.labels };
              if (event.target.value.trim()) labels[key] = event.target.value;
              else delete labels[key];
              edit({ meta: { ...page.meta, cart: { ...page.meta?.cart, labels } } });
            }} />
          </label>)}
        {cartPanel !== "title" && <BlockAppearanceFields value={page.meta?.cart?.[cartPanel]} onChange={appearance => {
          const cart = { ...page.meta?.cart };
          if (appearance) cart[cartPanel] = appearance;
          else delete cart[cartPanel];
          edit({ meta: { ...page.meta, cart } });
        }} />}
      </aside>}
      {studio && !readOnly && checkoutPanel && <aside className="theme-studio-panel">
        <h3>{checkoutPanels[checkoutPanel]}</h3>
        <label>Tiêu đề
          <input maxLength={60} value={page.meta?.cart?.checkout?.[checkoutPanel]?.title ?? ""}
            placeholder={checkoutPanels[checkoutPanel]} onChange={event => {
              const panel = { ...page.meta?.cart?.checkout?.[checkoutPanel] };
              if (event.target.value.trim()) panel.title = event.target.value;
              else delete panel.title;
              edit({ meta: { ...page.meta, cart: { ...page.meta?.cart, checkout: { ...page.meta?.cart?.checkout, [checkoutPanel]: panel } } } });
            }} />
        </label>
        <BlockAppearanceFields value={page.meta?.cart?.checkout?.[checkoutPanel]?.appearance} onChange={appearance => {
          const panel = { ...page.meta?.cart?.checkout?.[checkoutPanel] };
          if (appearance) panel.appearance = appearance;
          else delete panel.appearance;
          edit({ meta: { ...page.meta, cart: { ...page.meta?.cart, checkout: { ...page.meta?.cart?.checkout, [checkoutPanel]: panel } } } });
        }} />
      </aside>}
      {detailPanel && !readOnly && <aside className="theme-studio-panel">
        <h3>{productDetailPanels[detailPanel]}</h3>
        <ProductDetailFields panel={detailPanel} value={page.meta?.detail} onChange={detail => edit({ meta: { ...page.meta, detail } })} />
      </aside>}
      {editingMenu && <aside className="theme-studio-panel">
        <h3>Menu đầu trang</h3>
        {!page.meta?.retailMenu && <button type="button" onClick={() => edit({ meta: { ...page.meta, retailMenu: menu } })}>Áp dụng menu tự động</button>}
        {page.meta?.retailMenu && <button type="button" onClick={() => {
          const meta = { ...page.meta };
          delete meta.retailMenu;
          edit({ meta });
        }}>Dùng menu mặc định của cửa hàng</button>}
        <RetailMenuFields menu={menu} pages={pages} onChange={retailMenu => edit({ meta: { ...page.meta, retailMenu } })} />
      </aside>}
      {editingBrand && <aside className="theme-studio-panel">
        <h3>{editingBrand === "logo" ? "Logo cửa hàng" : "Tên cửa hàng"}</h3>
        <RetailBrandFields part={editingBrand} value={page.meta?.retailBrand} onChange={retailBrand => {
          const meta = { ...page.meta };
          if (retailBrand) meta.retailBrand = retailBrand;
          else delete meta.retailBrand;
          edit({ meta });
        }} />
      </aside>}
      {editingHeader && <aside className="theme-studio-panel theme-header-panel">
        <h3>Bố cục header</h3>
        <label>Bố cục<select value={page.meta?.retailBrand?.headerLayout ?? ""} onChange={event => updateHeader({
          headerLayout: Object.hasOwn(themeHeaderLayouts, event.target.value) ? event.target.value as keyof typeof themeHeaderLayouts : undefined })}>
          <option value="">Mặc định (menu dưới header, như hiện tại)</option>
          {Object.entries(themeHeaderLayouts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <HeaderColor label="Màu nền header" value={page.meta?.retailBrand?.headerBackground} onChange={headerBackground => updateHeader({ headerBackground })} />
        <HeaderColor label="Màu chữ header" value={page.meta?.retailBrand?.headerText} onChange={headerText => updateHeader({ headerText })} />
        <label><input type="checkbox" checked={page.meta?.retailBrand?.headerBorder !== false}
          onChange={event => updateHeader({ headerBorder: event.target.checked ? undefined : false })} /> Đường kẻ dưới header</label>
        <label><input type="checkbox" checked={page.meta?.retailBrand?.catalogLink !== false}
          onChange={event => updateHeader({ catalogLink: event.target.checked ? undefined : false })} /> Hiện liên kết “Xem tất cả sản phẩm”</label>
        <label><input type="checkbox" checked={page.meta?.retailBrand?.headerSticky === true}
          onChange={event => updateHeader({ headerSticky: event.target.checked || undefined })} /> Dính ở đầu màn hình khi cuộn</label>
        <p className="theme-editor-hint">Áp dụng cho mọi trang của website. Trên điện thoại (dưới 768px), mọi bố cục đều đưa menu xuống dưới và thu gọn vào nút “Mở menu”.</p>
      </aside>}
      {editingCartIcon && <aside className="theme-studio-panel">
        <h3>Biểu tượng Giỏ hàng</h3>
        <RetailCartIconFields value={page.meta?.retailCartIcon} onChange={retailCartIcon => {
          const meta = { ...page.meta };
          if (retailCartIcon) meta.retailCartIcon = retailCartIcon;
          else delete meta.retailCartIcon;
          edit({ meta });
        }} />
      </aside>}
      {studio && !editingMenu && !editingBrand && !editingCartIcon && !editingHeader && (!selected || showingDetail) && !cartPanel && !checkoutPanel && !detailPanel && <aside className="theme-studio-panel theme-editor-inspector-empty"><h3>Thuộc tính</h3>
        {visualEditor && <span className="theme-editor-empty-icon" aria-hidden="true"><SidebarIcon name="components" /></span>}
        <p>{showingDetail ? "Chọn vùng cần chỉnh trên canvas hoặc trong danh sách bên trái." : showingCheckout ? "Chọn một vùng thanh toán trên canvas." : page.kind === "cart" ? "Chọn tiêu đề, danh sách sản phẩm hoặc tóm tắt đơn hàng trên canvas." : "Chọn component trên canvas hoặc trong danh sách lớp."}</p>
        {visualEditor && !showingDetail && page.kind !== "cart" && <dl className="theme-editor-page-summary">
          <div><dt>Trang</dt><dd>{page.title || themePageKinds[page.kind]}</dd></div>
          <div><dt>Số khối</dt><dd>{page.blocks.length} / 16</dd></div>
          <div><dt>Đang ẩn</dt><dd>{page.blocks.filter(block => block.hidden).length}</dd></div>
        </dl>}
        {visualEditor && !readOnly && !showingDetail && page.kind !== "cart" && <>
          <button type="button" className="theme-editor-paste" onClick={pasteBlock}><SidebarIcon name="copy" /> Dán khối đã sao chép</button>
          <details className="theme-editor-shortcuts">
            <summary>Phím tắt</summary>
            <dl>{([
              ["↑ / ↓", "Chọn khối trước / sau"], ["Alt + ↑ / ↓", "Di chuyển khối"], ["Ctrl + D", "Nhân bản"],
              ["Ctrl + C / X / V", "Sao chép / cắt / dán khối"], ["Delete", "Xóa khối"], ["Esc", "Bỏ chọn"],
              ["Ctrl + Z / Y", "Hoàn tác / làm lại"], ["Ctrl + S", "Lưu nháp"],
            ] as const).map(([keys, action]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
          </details>
        </>}
      </aside>}
      {!readOnly && selected && inspectorSelection && inspectorPath && !showingCheckout && !showingDetail &&
        <ThemePropertiesInspector key={JSON.stringify(inspectorPath)} node={inspectorSelection.node}
          context={{ block: inspectorSelection.block, device: bannerDevice, canEdit: !inspectorSelection.readOnly }}
          change={(field, change) => editProperty(inspectorPath, field, change)} upload={studio?.upload}
          advancedActions={inspectorSelection.node.kind === "component" && <>
            <button type="button" onClick={() => editBlock({ ...(builder ? createBuilderBlock(builder.type, selected.id)
              : createThemeBlock(selected.kind, selected.id)), image: undefined, appearance: undefined })}>Đặt lại component</button>
            <button type="button" disabled={page.blocks.length >= 16 || !allowedKinds.includes(selected.kind)}
              onClick={() => duplicateBlock(selected, page.blocks.indexOf(selected))}>Nhân bản component</button>
            <button type="button" onClick={() => deleteBlock(selected)}>Xóa component</button>
          </>}>
          {inspectorSelection.block.builder?.type === "hero" && <nav className="theme-inspector-targets" aria-label="Các phần Banner">
            <button type="button" aria-pressed={inspectorSelection.node.id === "hero"} onClick={() => selectBanner(inspectorPath.blockId)}>Banner</button>
            <button type="button" aria-pressed={inspectorSelection.node.id === "content"} onClick={() => selectBanner(inspectorPath.blockId, ["content"])}>Nội dung Banner</button>
            {(Object.keys(bannerPartTrail) as BannerPart[]).map(part => <button key={part} type="button"
              aria-pressed={inspectorSelection.node.id === bannerPartTrail[part].at(-1)}
              onClick={() => selectBanner(inspectorPath.blockId, bannerPartTrail[part])}>{bannerPartLabels[part]}</button>)}
          </nav>}
          {inspectorSelection.node.kind === "component" && columns && <label>Vị trí component<select value={selected?.region ?? ""}
            onChange={event => editBlock({ region: event.target.value === "sidebar" ? "sidebar" : undefined })}>
            <option value="">Nội dung chính</option><option value="sidebar">Cột phụ</option>
          </select></label>}
        </ThemePropertiesInspector>}
      {!readOnly && selected && !inspectorSelection && !showingCheckout && !showingDetail && <div ref={productPart ? productInspector : undefined} className="theme-studio-panel"><h3>{productPart ? `Thẻ sản phẩm · ${productCardLabels[productPart]}` : "Thuộc tính component"}</h3>
        {visualEditor && !productPart && <div className="theme-editor-tabs" role="group" aria-label="Nhóm thuộc tính">
          {([["content", "Nội dung"], ["design", "Thiết kế"], ["advanced", "Nâng cao"]] as const).map(([mode, label]) =>
            <button key={mode} type="button" aria-pressed={inspectorView === mode} onClick={() => setInspectorView(mode)}>{label}</button>)}
        </div>}
        {productPart && builder ? <>
          <button type="button" onClick={() => setProductSelection(undefined)}>Chỉnh cả danh sách</button>
          <ProductCardPartFields part={productPart} builder={builder} onChange={next => editBlock({ builder: next })} />
        </> : <>
        {statusOf(selected.kind) !== "active" && <p>{componentStatuses[statusOf(selected.kind)]}. Instance đang có vẫn hoạt động. Chọn component Active nếu cần thay thế.</p>}
        {(!visualEditor || inspectorView === "content") && (builder ? <>
          <BuilderPropertyFields builder={builder} onChange={next => editBlock({ builder: next })} />
          {builder.type === "products" && <ProductGridFields value={builder.grid} onChange={grid => {
            const next = { ...builder };
            if (grid) next.grid = grid;
            else delete next.grid;
            editBlock({ builder: next });
          }} />}
        </> : <>
        <label>{componentFields.title.label}<input maxLength={componentFields.title.max} value={selected.title} onChange={event => editBlock({ title: event.target.value })} /></label>
        <label>{componentFields.copy.label}<textarea maxLength={componentFields.copy.max} value={selected.copy} onChange={event => editBlock({ copy: event.target.value })} /></label>
        {selectedFields.includes("limit") && <label>{componentFields.limit.label}<select value={selected.limit} onChange={event => editBlock({ limit: Number(event.target.value) })}>
          {Array.from({length:componentFields.limit.max}, (_, index) => <option key={index}>{index+1}</option>)}</select></label>}
        </>)}
        {(!visualEditor || inspectorView === "advanced") && <>
        <label><input type="checkbox" checked={selected.hidden} onChange={event => editBlock({ hidden: event.target.checked })} /> Ẩn</label>
        {studio && <label>{blockChoices.hideOn.label}<select value={selected.appearance?.hideOn ?? ""} onChange={event => {
          const appearance = { ...selected.appearance };
          if (event.target.value === "mobile" || event.target.value === "desktop") appearance.hideOn = event.target.value;
          else delete appearance.hideOn;
          editBlock({ appearance: Object.keys(appearance).length ? appearance : undefined });
        }}><option value="">Mọi thiết bị</option>
          {Object.entries(blockChoices.hideOn.options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>}
        {columns && <label>Vị trí component<select value={selected.region ?? ""} onChange={event =>
          editBlock({ region: event.target.value === "sidebar" ? "sidebar" : undefined })}>
          <option value="">Nội dung chính</option><option value="sidebar">Cột phụ</option>
        </select></label>}
        </>}
        {(!visualEditor || inspectorView === "design") && <BlockAppearanceFields value={selected.appearance} onChange={appearance => editBlock({ appearance })}
          extended={Boolean(studio)} upload={studio?.upload} />}
        </>}
        {studio?.upload && !productPart && selectedFields.includes("image") && (!visualEditor || inspectorView === "content") && <>
          <label>Ảnh nội dung <input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={event => {
            const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file);
          }} /></label>
          {selected.image && <ImagePreview src={themeImagePublicUrl(selected.image)} alt="Ảnh nội dung" />}
          {selected.image && <button type="button" disabled={uploading} onClick={() => editBlock({ image: undefined })}>Gỡ ảnh</button>}
          {uploadMessage && <p role="status">{uploadMessage}</p>}
        </>}
        {!productPart && (!visualEditor || inspectorView === "advanced") && <><button type="button" onClick={() => editBlock({ ...(builder ? createBuilderBlock(builder.type, selected.id) : createThemeBlock(selected.kind, selected.id)), image: undefined })}>Đặt lại component</button>
        <button type="button" disabled={page.blocks.length >= 16 || !allowedKinds.includes(selected.kind)} onClick={() => duplicateBlock(selected, page.blocks.indexOf(selected))}>Nhân bản component</button>
        <button type="button" onClick={() => deleteBlock(selected)}>Xóa component</button></>}
      </div>}
    </div>}
  </section>;
}
