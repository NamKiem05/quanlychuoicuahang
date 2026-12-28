import {designStyle} from '@/lib/store-theme-design';
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import StorefrontClient from "@/components/storefront/storefront-client";
import { readStorefront } from "@/lib/storefront-data";
import { resolveRetailMenu, resolveThemePage } from "@/lib/theme-pages";
import RetailThemeNavigation from "@/components/storefront/retail-theme-navigation";
import RetailThemeBrand from "@/components/storefront/retail-theme-brand";
import ThemeHeader, { themeHeaderProps, usesThemeHeaderLayout } from "@/components/storefront/theme-header";
import RetailHeaderCart from "@/components/storefront/retail-header-cart";
import ThemeSections from "@/components/storefront/theme-sections";
import type { OrderHours } from "@/lib/store-order-hours";
import {
  isStoreThemePreset,
  isStorefrontLayoutPreset,
  isStorefrontStyle,
  normalizeHiddenSections,
  normalizeSectionOrder,
  getStoreBannerUrls,
} from "@/lib/store-appearance";

type StorePageProps = { params: Promise<{ storeSlug: string; themePage?: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>>; hosted?: boolean;
  /** "orders": the store's "Đơn hàng" page (/<slug>/track-order), food stores only. */
  view?: "orders" };


export async function generateMetadata({ params }: Pick<StorePageProps, "params">): Promise<Metadata> {
  await connection();
  const { storeSlug, themePage } = await params;
  // While the database does not answer, the page itself shows the "try again" message.
  const data = await readStorefront(storeSlug).catch(() => undefined);
  if (data === undefined) return { title: "Cửa hàng đang tải chậm" };
  if (!data) return { title: "Không tìm thấy cửa hàng" };
  const { store, publishedTheme: manifest } = data;
  const page = resolveThemePage(manifest?.pages ?? [], themePage);
  if (themePage && !page) return { title: "Không tìm thấy trang", robots: { index: false, follow: false } };
  const title = page?.meta?.seoTitle || (page?.title ? `${page.title} | ${store.name}` : `${store.name} | Cửa hàng trực tuyến`);
  const description = page?.meta?.seoDescription || page?.description || store.description || `Xem sản phẩm và đặt hàng từ ${store.name}.`;
  return {
    ...(manifest?.settings.design?.favicon==="logo" && store.logo_url?{icons:{icon:store.logo_url}}:{}),
    title, description, openGraph: { title: page?.meta?.ogTitle || title, description: page?.meta?.ogDescription || description,
      ...(page?.meta?.ogImage ? { images: [page.meta.ogImage] } : {}) },
    ...(page?.meta?.noindex ? { robots: { index: false } } : {}),
  };
}

export default async function StorePage({ params, searchParams, hosted, view }: StorePageProps) {
  await connection();
  const { storeSlug, themePage } = await params;

  // Throws when the database does not answer: the error page beside this route offers to try again.
  const data = await readStorefront(storeSlug);
  if (!data) notFound();
  const { store, categories, products, reviews, reviewCounts, dishPurchases, bestsellerIds, merchandiseMode, publishedTheme } = data;

  const pages = publishedTheme?.pages ?? [];
  const page = resolveThemePage(pages, themePage);
  if (themePage && !page) notFound();
  const inputs = themePage || publishedTheme ? await searchParams : undefined;
  const category = page?.kind === "category" || !themePage ? categories.find(item => item.id === inputs?.category)?.name : undefined;
  if (page?.kind === "category" && inputs?.category && !category) notFound();
  const product = page?.kind === "product" || !themePage ? products.find(item => item.id === inputs?.product) : undefined;
  if (page?.kind === "product" && inputs?.product && !product) notFound();
  const search = page?.kind === "search" && typeof inputs?.search === "string" ? inputs.search.slice(0,120) : undefined;
  const base = hosted ? "" : `/${storeSlug}`;
  // Header settings (brand, menu, cart icon) live on the theme home page and apply to every store type.
  const headerSettings = pages.find(item => item.kind === "home")?.meta;
  const menu = headerSettings?.retailMenu;
  const retailBrand = headerSettings?.retailBrand;
  const retailCartIcon = headerSettings?.retailCartIcon;
  const standalonePage = Boolean(themePage && page && ["contact", "about", "custom"].includes(page.kind));
  // With a header layout the header renders the menu itself.
  const headerMenu = usesThemeHeaderLayout(retailBrand) && Boolean(menu);
  const retailNavigation = menu ? { align: menu.align, colors: menu.colors,
    links: resolveRetailMenu(menu, pages, categories, base, {
      pageId: page?.id, categoryId: category && typeof inputs?.category === "string" ? inputs.category : undefined,
      secondaryView: Boolean(product || search || inputs?.catalog === "1"),
    }),
  } : undefined;
  const sections = pages.length > 0 ? <ThemeSections store={store} products={products} categories={categories} reviews={reviews}
    pages={pages} page={page} family={data.themeFamily} base={base}
    retailNavigation={retailNavigation ? <RetailThemeNavigation navigation={retailNavigation} /> : undefined}
    brandInHeader={standalonePage || Boolean(retailBrand)} menuInHeader={headerMenu} /> : null;
  // Retail customers have accounts with their own order history.
  if (view === "orders" && merchandiseMode === "retail") redirect("/customer/orders");
  const useThemeLayout = !view && Boolean(page && (!themePage || page.kind === "home" || page.blocks.length > 0)
    && page.kind !== "cart" && !product && !category && !search && inputs?.catalog !== "1");
  if (standalonePage && !view) {
    return <main className="storefront-page storefront-home" style={designStyle(publishedTheme?.settings.design)} data-store-design={publishedTheme?.settings.design?"enabled":undefined} data-entrance={publishedTheme?.settings.design?.entrance} data-hover={publishedTheme?.settings.design?.hoverEffect} data-scroll={publishedTheme?.settings.design?.scrollEffect} data-theme={publishedTheme?.preset} data-style={publishedTheme?.style}>
      {usesThemeHeaderLayout(retailBrand)
        ? <ThemeHeader settings={retailBrand} className="retail-standalone-header"
            brand={<RetailThemeBrand name={store.name} logoUrl={store.logo_url} appearance={retailBrand} home={base || "/"} />}
            navigation={retailNavigation ? <RetailThemeNavigation navigation={retailNavigation} /> : undefined}
            catalogLink={<a href={`${base || "/"}?catalog=1`}>Xem tất cả sản phẩm</a>}
            cart={<RetailHeaderCart appearance={retailCartIcon} href={`${base || "/"}?cart=1`} storeId={store.id}
              unit={merchandiseMode === "retail" ? "sản phẩm" : "món"} />} />
        : <header className="retail-header-appearance-preview retail-standalone-header" {...themeHeaderProps(retailBrand)}>
          <RetailThemeBrand name={store.name} logoUrl={store.logo_url} appearance={retailBrand} home={base || "/"} />
          <RetailHeaderCart appearance={retailCartIcon} href={`${base || "/"}?cart=1`} storeId={store.id}
            unit={merchandiseMode === "retail" ? "sản phẩm" : "món"} />
        </header>}
      {sections}
    </main>;
  }
  return (
    <StorefrontClient
      key={JSON.stringify([store.id, themePage, category, search, product?.id, useThemeLayout])}
      cartAppearance={pages.find(item => item.kind === "cart")?.meta?.cart}
      detailAppearance={pages.find(item => item.kind === "product")?.meta?.detail}
      retailNavigation={retailNavigation}
      retailBrand={retailBrand}
      retailCartIcon={retailCartIcon}
      storefrontHomeHref={base || "/"}
      view={view}
      store={{
        ...store,
        banner_urls: getStoreBannerUrls(data.bannerUrls, store.banner_url),
        accepts_orders: store.accepts_orders && data.planAllowsOrders,
        theme_preset: publishedTheme?.preset ?? (isStoreThemePreset(store.theme_preset) ? store.theme_preset : "blue"),
        storefront_layout: isStorefrontLayoutPreset(store.storefront_layout) ? store.storefront_layout : "classic",
        storefront_section_order: publishedTheme?.order ?? normalizeSectionOrder(store.storefront_section_order),
        storefront_hidden_sections: publishedTheme?.hidden ?? normalizeHiddenSections(store.storefront_hidden_sections),
        managedTheme: publishedTheme ? { headline: publishedTheme.headline, density: publishedTheme.density, settings: publishedTheme.settings } : undefined,
        delivery_radius_m: Number(store.delivery_radius_m),
        // Plain columns kept in sync with stores.location (migration 202612130001): no PostGIS on read.
        location: typeof store.latitude === "number" && typeof store.longitude === "number" ? { latitude: store.latitude, longitude: store.longitude } : null,
        delivery_fee_vnd: Number(store.delivery_fee_vnd),
        delivery_min_order_vnd: data.deliveryMinimum,
        // A store that only delivers turns pickup off (only while delivery is on).
        pickup_enabled: data.pickupEnabled,
        ghnCheckoutEnabled: data.ghnCheckoutEnabled,
        bankTransfer: data.bankTransfer,
        orderHours: data.orderHours as OrderHours | null,
        zalo_url: data.zaloUrl,
        facebook_url: data.facebookUrl,
        // A published Theme Studio theme keeps its own colour.
        brand_color: publishedTheme ? null : data.brandColor,
        storefront_style: publishedTheme?.style ?? (isStorefrontStyle(data.storefrontStyle) ? data.storefrontStyle : "original"),
      }}
      merchandiseMode={merchandiseMode}
      categories={categories}
      products={products}
      bestsellerIds={bestsellerIds}
      reviews={reviews}
      reviewCounts={reviewCounts}
      dishPurchases={dishPurchases}
      themeSections={useThemeLayout ? sections : null}
      themeEntry={{ category, search, productId: product?.id, cart: page?.kind === "cart", fullMenu: Boolean(themePage || category || inputs?.catalog === "1") }}
      initialTimestamp={new Date().getTime()}
    />
  );
}
