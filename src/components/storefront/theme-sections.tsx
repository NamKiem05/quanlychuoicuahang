import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { BannerDevice, BannerPart, InlineTextTag, ProductCardPart } from "@/lib/theme-pages";
import { blockAppearanceStyle, blockCompatible, builderDefinition, findThemeHome, themeBlocks, themeImagePublicUrl, themePageInNavigation, themePageTemplate, type ThemeBlock, type ThemePage } from "@/lib/theme-pages";
import type { StorefrontData } from "./storefront-client";

export function ThemePageColumns({ columns, blocks, renderBlock, sidebarPlaceholder }: {
  columns?: NonNullable<ThemePage["meta"]>["columns"];
  blocks: ThemeBlock[];
  renderBlock: (block: ThemeBlock) => ReactNode;
  sidebarPlaceholder?: ReactNode;
}) {
  const sidebar = columns ? blocks.filter(block => block.region === "sidebar") : [];
  if (!columns || (!sidebar.length && !sidebarPlaceholder)) return blocks.map(renderBlock);
  const main = blocks.filter(block => block.region !== "sidebar");
  return <div className="theme-page-columns">
    <div className="theme-page-column-grid" data-columns={columns}>
      <div className="theme-page-column-main">{main.map(renderBlock)}</div>
      <aside className="theme-page-column-sidebar" aria-label="Cột phụ">{sidebar.map(renderBlock)}{sidebarPlaceholder}</aside>
    </div>
  </div>;
}

export type BlockData = {
  store: Pick<StorefrontData["store"], "name" | "description" | "phone" | "address">;
  products: (Pick<StorefrontData["products"][number], "id" | "name" | "price" | "originalPrice" | "image"> & { label?: string })[];
  categories: Pick<StorefrontData["categories"][number], "id" | "name">[];
  reviews: Pick<StorefrontData["reviews"][number], "id" | "displayName" | "rating" | "body">[];
};
type Props = BlockData & { pages: ThemePage[]; page?: ThemePage; family?: string; base: string; preview?: boolean; retailNavigation?: ReactNode; retailBrand?: ReactNode; brandInHeader?: boolean;
  /** The header layout already renders the menu, so the page must not repeat it. */
  menuInHeader?: boolean };

export function ThemeBlockImage({ image }: { image?: string }) {
  const url = themeImagePublicUrl(image);
  return url ? <Image className="theme-content-image" src={url} alt="" width={1200} height={720} unoptimized /> : null;
}

export function ThemeBlockContent({ block, data, productHref, categoryHref, navigation = [], decorateBanner, decorateProduct, hideBrand, bannerDevice, editText }: {
  block: ThemeBlock;
  data: BlockData;
  productHref?: (id: string) => string;
  categoryHref?: (id: string) => string;
  navigation?: { label: string; href: string }[];
  hideBrand?: boolean;
  bannerDevice?: BannerDevice;
  decorateBanner?: (part: BannerPart, content: ReactNode) => ReactNode;
  decorateProduct?: (part: ProductCardPart, content: ReactNode) => ReactNode;
  /** Theme Studio only: inline editor for builder text props. */
  editText?: (key: string, value: string, tag: InlineTextTag) => ReactNode;
}) {
  const { store, products, categories, reviews } = data;
  const source = themeBlocks[block.kind].source;
  function productList(limit: number) {
    if (!products.length) return <p>Chưa có sản phẩm để hiển thị.</p>;
    const grid = block.builder?.type === "products" ? block.builder.grid : undefined;
    const gridStyle = grid ? {
      "--product-grid-desktop": grid.desktop === undefined ? undefined : `repeat(${grid.desktop},minmax(0,1fr))`,
      "--product-grid-mobile": grid.mobile,
      "--product-grid-gap": grid.gap === undefined ? undefined : `${grid.gap}px`,
    } as CSSProperties : undefined;
    const list = <ul className="published-theme-grid theme-product-grid" data-product-grid={grid ? true : undefined} style={gridStyle}>{products.slice(0, limit).map((product, index) => {
      if (block.builder?.type === "products") {
        const card = block.builder.card;
        function part(key: ProductCardPart, content: ReactNode) {
          const settings = card?.[key];
          const decorate = index === 0 ? decorateProduct : undefined;
          if (!decorate && (!content || settings?.hidden)) return null;
          const style = { ...blockAppearanceStyle(settings?.appearance), textAlign: settings?.align,
            "--product-image-ratio": settings?.ratio,
            "--product-part-font": settings?.fontSize ? `${settings.fontSize}px` : undefined,
            "--product-button-text": settings?.appearance?.text,
          } as CSSProperties;
          return <div className="builder-product-part builder-banner-part" data-banner-part={key}
            data-product-font={settings?.fontSize ? true : undefined} data-banner-ratio={settings?.ratio} style={style}>
            {decorate ? decorate(key, settings?.hidden ? null : content) : content}
          </div>;
        }
        const target = productHref?.(product.id);
        return <li key={product.id} className="builder-product-card">
          {part("image", <span className="theme-product-media">{product.image ? <Image src={product.image} alt="" width={400} height={400} unoptimized /> : "Chưa có ảnh"}</span>)}
          {part("badge", product.label ? <span className="builder-product-badge">{product.label}</span> : null)}
          {part("name", target ? <Link href={target}>{product.name}</Link> : <strong>{product.name}</strong>)}
          {part("price", <span>{product.price.toLocaleString("vi-VN")} ₫{product.originalPrice !== undefined && <> <s className="product-original-price">{product.originalPrice.toLocaleString("vi-VN")} ₫</s></>}</span>)}
          {part("button", target ? <Link className="builder-block-button" href={target}>Xem sản phẩm</Link> : <span className="builder-block-button">Xem sản phẩm</span>)}
        </li>;
      }
      const item = <><span className="theme-product-media">{product.image ? <Image src={product.image} alt="" width={400} height={400} unoptimized /> : "Chưa có ảnh"}</span><strong>{product.name}</strong><span>{product.price.toLocaleString("vi-VN")} ₫{product.originalPrice !== undefined && <> <s className="product-original-price">{product.originalPrice.toLocaleString("vi-VN")} ₫</s></>}</span></>;
      return <li key={product.id}>{productHref ? <Link href={productHref(product.id)}>{item}</Link> : <div className="theme-preview-product">{item}</div>}</li>;
    })}</ul>;
    return grid ? <div className="builder-product-grid-container">{list}</div> : list;
  }
  if (block.builder) return builderDefinition(block.builder.type).render(block.builder.props, {
    editText,
    brand: store.name,
    hideBrand,
    navigation,
    products: productList,
    image: block.image ? <ThemeBlockImage image={block.image} /> : undefined,
    bannerParts: block.builder.parts,
    bannerFreeLayout: block.builder.freeLayout,
    bannerDevice,
    decorateBanner,
  });
  return <>
    <h2>{block.title || themeBlocks[block.kind].label}</h2>
    {block.copy && <p>{block.copy}</p>}
    <ThemeBlockImage image={block.image} />
    {source === "store" && (block.kind === "contact" ? <address>{store.address && <p>{store.address}</p>}{store.phone && (productHref ? <a href={`tel:${store.phone}`}>{store.phone}</a> : <span>{store.phone}</span>)}{!store.address && !store.phone && <p>Chưa có thông tin liên hệ.</p>}</address> : store.description && <p>{store.description}</p>)}
    {source === "catalog" && productList(block.limit)}
    {source === "categories" && (categories.length ? <ul className="published-theme-grid">{categories.slice(0,block.limit).map(category =>
      <li key={category.id}>{categoryHref ? <Link href={categoryHref(category.id)}>{category.name}</Link> : category.name}</li>)}</ul> : <p>Chưa có danh mục để hiển thị.</p>)}
    {source === "reviews" && (reviews.length ? <ul>{reviews.slice(0,block.limit).map(review =>
      <li key={review.id}><strong>{review.displayName} · {review.rating}/5</strong><p>{review.body}</p></li>)}</ul> : <p>Chưa có đánh giá.</p>)}
  </>;
}

export default function ThemeSections({ store, products, categories, reviews, pages, page, family, base, preview, retailNavigation, retailBrand, brandInHeader, menuInHeader }: Props) {
  const home = base || "/";
  const href = (kind: string, query: string) =>
    pages.some(value => value.kind === kind && value.visible) ? `${base}/pages/${kind}?${query}` : `${home}?${query}`;
  const homeId = findThemeHome(pages)?.id;
  const nav = pages.filter(item => item.id !== homeId && item.kind !== "product" && themePageInNavigation(item));
  const navigation = [{ label: "Trang chủ", href: preview ? "#trang-chu" : home },
    ...nav.map(item => ({ label: item.title, href: preview ? `#${item.slug}` : `${base}/pages/${item.slug}` }))];
  const visibleBlocks = page?.blocks.filter(block => {
    if (block.hidden || !blockCompatible(block.kind, family)) return false;
    if ((retailBrand || brandInHeader) && (retailNavigation || menuInHeader) && block.builder?.type === "header") return false;
    if (block.builder) return true;
    if (block.copy.trim() || block.image) return true;
    if (block.kind === "announcement") return Boolean(block.title.trim() && block.title.trim() !== themeBlocks.announcement.label);
    if (themeBlocks[block.kind].source === "categories") return categories.length > 0;
    return true;
  });
  return <div className="published-theme-sections" data-page-template={page ? themePageTemplate(page) : undefined}>
    {retailBrand}
    {menuInHeader ? null : retailNavigation ?? (nav.length > 0 && !visibleBlocks?.some(block => block.builder?.type === "header" || block.builder?.type === "sidebar") && <nav aria-label="Trang cửa hàng">{navigation.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}</nav>)}
    {page && page.kind !== "home" && <h1>{page.title}</h1>}
    <ThemePageColumns columns={page?.meta?.columns} blocks={visibleBlocks ?? []} renderBlock={block =>
      <section key={block.id} className="published-theme-block" data-builder-block={Boolean(block.builder) || undefined} data-block-appearance={Boolean(block.appearance) || undefined} data-block-text={Boolean(block.appearance?.text) || undefined} data-hide-on={block.appearance?.hideOn} style={blockAppearanceStyle(block.appearance)}>
        <ThemeBlockContent block={block} data={{ store, products, categories, reviews }} hideBrand={Boolean(retailBrand || brandInHeader)}
          navigation={retailNavigation && block.builder?.type === "header" ? [] : navigation}
          productHref={preview ? undefined : id => href("product", new URLSearchParams({ product: id }).toString())}
          categoryHref={preview ? undefined : id => href("category", new URLSearchParams({ category: id }).toString())} />
      </section>} />
  </div>;
}
