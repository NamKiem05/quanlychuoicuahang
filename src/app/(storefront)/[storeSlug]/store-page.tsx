import {designStyle} from '@/lib/store-theme-design';
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import StorefrontClient, {
  type StorefrontCategory,
  type StorefrontProductOptionGroup,
  type StorefrontProduct,
  type StorefrontReview,
} from "@/components/storefront/storefront-client";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/menu-order";
import { readPublicThemeManifest } from "@/lib/theme-studio";
import { resolveRetailMenu, resolveThemePage } from "@/lib/theme-pages";
import RetailThemeNavigation from "@/components/storefront/retail-theme-navigation";
import RetailThemeBrand from "@/components/storefront/retail-theme-brand";
import ThemeHeader, { themeHeaderProps, usesThemeHeaderLayout } from "@/components/storefront/theme-header";
import RetailHeaderCart from "@/components/storefront/retail-header-cart";
import ThemeSections from "@/components/storefront/theme-sections";
import type { OrderHours } from "@/lib/store-order-hours";
import { featureEnabled } from "@/lib/mvp-features";
import { loadSoldOutDishIds, stockForGuests } from "@/lib/dish-sold-out";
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
  const supabase = await createClient();
  const { data: store } = await supabase
    .from("stores")
    .select("id, name, description, logo_url")
    .eq("slug", storeSlug)
    .eq("status", "active")
    .maybeSingle();

  if (!store) return { title: "Không tìm thấy cửa hàng" };
  const { data } = await supabase.rpc("get_public_store_theme", { target_store: store.id });
  const manifest=readPublicThemeManifest(data);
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
  const supabase = await createClient();

  const { data: store, error: storeError } = await supabase
    .from("stores")
    .select("id, name, slug, description, phone, address, logo_url, banner_url, theme_preset, storefront_layout, storefront_section_order, storefront_hidden_sections, accepts_orders, delivery_enabled, delivery_radius_m, delivery_fee_vnd, latitude, longitude")
    .eq("slug", storeSlug)
    .eq("status", "active")
    .maybeSingle();

  if (storeError || !store) notFound();

  const [
    categoryResult,
    { data: productRows },
    { data: reviewRows },
    { data: paymentSettings },
    { data: schedule },
    { data: styleSettings },
    { data: planAllowsOrders },
    { data: bannerSettings },
    { data: merchandiseMode },
    { data: variantRows },
    { data: themeData },
    { data: themeFamily },
    { data: saleRows },
    { data: socialLinks },
    { data: brandColorRow },
    { data: deliveryMinimumRow },
    transferAvailable,
  ] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, image_url")
      .eq("store_id", store.id)
      .eq("is_active", true)
      .order("sort_order"),
    // The merchant arranges dishes in /dashboard/menu/order; newest first among equals and before that migration.
    inMenuOrder((sortOrderColumn) => {
      const query = supabase
        .from("products")
        .select("id, name, description, price_vnd, category_id, image_url, stock_quantity")
        .eq("store_id", store.id)
        .eq("status", "active");
      return (sortOrderColumn ? query.order("sort_order") : query).order("created_at", { ascending: false });
    }),
    supabase
      .from("reviews")
      .select("id, display_name, rating, body, created_at, owner_reply")
      .eq("store_id", store.id)
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("store_payment_methods")
      .select("bank_code, bank_name, account_number, account_name")
      .eq("store_id", store.id)
      .eq("is_enabled", true)
      .maybeSingle(),
    supabase.from("stores").select("order_hours").eq("id", store.id).maybeSingle(),
    supabase.from("stores").select("storefront_style").eq("id", store.id).maybeSingle(),
    supabase.rpc("merchant_plan_allows_orders", { target_store: store.id }),
    supabase.from("stores").select("banner_urls").eq("id", store.id).maybeSingle(),
    supabase.rpc("get_public_store_merchandise_mode", { target_store: store.id }),
    supabase.rpc("get_public_product_variants", { target_store: store.id }),
    supabase.rpc("get_public_store_theme", { target_store: store.id }),
    supabase.rpc("get_public_store_theme_family", { target_store: store.id }),
    // Separate query: before migration 202611300001 the column is missing, this fails alone and dishes show their base price.
    supabase.from("products").select("id, sale_price_vnd").eq("store_id", store.id).eq("status", "active").not("sale_price_vnd", "is", null),
    // Separate query: before migration 202611300011 the columns are missing and the links are simply not shown.
    supabase.from("stores").select("zalo_url, facebook_url").eq("id", store.id).maybeSingle(),
    // Separate query: before migration 202612090005 the column is missing and the preset colour is used.
    supabase.from("stores").select("brand_color").eq("id", store.id).maybeSingle(),
    supabase.from("stores").select("delivery_min_order_vnd, pickup_enabled").eq("id", store.id).maybeSingle(),
    // QR transfer is offered only once the store's SePay connection is live (migration 202612210002).
    // Before that migration the function is missing and the bank account alone decides, as before.
    supabase.rpc("store_bank_transfer_available", { target_store: store.id }),
  ]);
  const bankTransferAvailable = transferAvailable.error ? true : transferAvailable.data === true;
  const { data: categoryRows } = categoryResult.error?.code === "42703" || categoryResult.error?.code === "PGRST204"
    ? await supabase.from("categories").select("id, name").eq("store_id", store.id).eq("is_active", true).order("sort_order")
    : categoryResult;

  const productIds = (productRows ?? []).map((product) => product.id);
  const [{ data: optionGroupRows }, { data: bestsellerIds }, soldOutIds, { data: dishPurchaseRows }, { data: reviewDishRows }] = await Promise.all([
    productIds.length
      ? supabase.from("product_option_groups").select("id, product_id, name, selection_mode, min_selections, max_selections, sort_order").in("product_id", productIds).order("sort_order")
      : { data: [] },
    productIds.length && merchandiseMode !== "retail"
      ? supabase.rpc("get_public_store_bestsellers", { target_store: store.id })
      : { data: [] },
    // Dishes the kitchen marked sold out for today show as an empty stock.
    loadSoldOutDishIds(supabase, [store.id]),
    // "N lượt mua" on dish cards: paid or completed orders that included the dish.
    productIds.length && merchandiseMode !== "retail"
      ? supabase.rpc("get_public_dish_purchases", { target_store: store.id })
      : { data: [] },
    // Dish names of the order behind each review ("Đã gọi: …"), migration 202612090014.
    featureEnabled("reviews") && reviewRows?.length
      ? supabase.rpc("get_public_review_dishes", { target_store: store.id })
      : { data: [] },
  ]);
  const reviewDishes = new Map(((reviewDishRows ?? []) as { review_id: string; dishes: string[] }[]).map((row) => [row.review_id, row.dishes ?? []]));
  const dishPurchases: Record<string, number> = Object.fromEntries(
    ((dishPurchaseRows ?? []) as { product_id: string; purchases: number }[]).map((row) => [row.product_id, Number(row.purchases)]),
  );
  const optionGroupIds = (optionGroupRows ?? []).map((group) => group.id);
  const { data: optionRows } = optionGroupIds.length
    ? await supabase.from("product_options").select("id, group_id, name, price_adjustment_vnd, sort_order").in("group_id", optionGroupIds).order("sort_order")
    : { data: [] };
  const optionsByGroupId = new Map<string, StorefrontProductOptionGroup["options"]>();
  for (const option of optionRows ?? []) {
    const groupOptions = optionsByGroupId.get(option.group_id) ?? [];
    groupOptions.push({ id: option.id, name: option.name, price_adjustment_vnd: Number(option.price_adjustment_vnd) });
    optionsByGroupId.set(option.group_id, groupOptions);
  }
  const optionGroupsByProductId = new Map<string, StorefrontProductOptionGroup[]>();
  for (const group of optionGroupRows ?? []) {
    const productGroups = optionGroupsByProductId.get(group.product_id) ?? [];
    productGroups.push({
      id: group.id,
      name: group.name,
      selection_mode: group.selection_mode === "multiple" ? "multiple" : "single",
      min_selections: group.min_selections,
      max_selections: group.max_selections,
      options: optionsByGroupId.get(group.id) ?? [],
    });
    optionGroupsByProductId.set(group.product_id, productGroups);
  }

  const categories: StorefrontCategory[] = (categoryRows ?? []).map((category) => ({
    id: category.id,
    name: category.name,
    image: "image_url" in category && typeof category.image_url === "string" ? category.image_url : null,
  }));
  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));
  // Sale prices apply to products without variants, matching create_guest_order.
  const salePriceById = new Map((saleRows ?? []).map((row) => [row.id, Number(row.sale_price_vnd)]));
  const products: StorefrontProduct[] = (productRows ?? []).map((product) => {
    const hasVariants = (variantRows ?? []).some((variant: { product_id: string }) => variant.product_id === product.id);
    const salePrice = hasVariants ? undefined : salePriceById.get(product.id);
    return {
    id: product.id,
    name: product.name,
    description: product.description,
    price: hasVariants
      ? Math.min(...(variantRows ?? []).filter((variant: { product_id: string }) => variant.product_id === product.id).map((variant: { price_vnd: number }) => Number(variant.price_vnd)))
      : salePrice ?? Number(product.price_vnd),
    ...(salePrice === undefined ? {} : { originalPrice: Number(product.price_vnd) }),
    category: product.category_id
      ? categoryNameById.get(product.category_id) ?? "Chưa phân loại"
      : "Chưa phân loại",
    label: "",
    image: product.image_url ?? "",
    stock_quantity: stockForGuests(product.stock_quantity, soldOutIds.has(product.id)),
    optionGroups: optionGroupsByProductId.get(product.id) ?? [],
    variants: (variantRows ?? []).filter((variant: { product_id: string }) => variant.product_id === product.id).map((variant: { id: string; attributes: Record<string, string>; price_vnd: number; stock_quantity: number }) => ({ id: variant.id, attributes: variant.attributes, price: Number(variant.price_vnd), stock: variant.stock_quantity })),
    };
  });
  // Shown only while the reviews feature is on (src/lib/mvp-features.ts).
  const reviews: StorefrontReview[] = (featureEnabled("reviews") ? reviewRows ?? [] : []).map((review) => ({
    id: review.id,
    displayName: review.display_name,
    dishes: reviewDishes.get(review.id) ?? [],
    rating: review.rating,
    body: review.body,
    createdAt: review.created_at,
    ownerReply: review.owner_reply ?? null,
  }));
  // Published reviews per star (index 0 = 1 star) for the summary above the list. Only the newest
  // 100 are loaded, so a store with more gets each star counted on the server instead.
  const reviewCounts = [1, 2, 3, 4, 5].map((star) => reviews.filter((review) => review.rating === star).length);
  if (reviews.length >= 100) {
    const starCounts = await Promise.all([1, 2, 3, 4, 5].map((star) => supabase
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .eq("store_id", store.id)
      .eq("status", "published")
      .eq("rating", star)));
    starCounts.forEach(({ count, error }, index) => { if (!error && count !== null) reviewCounts[index] = count; });
  }

  // MVP: food stores deliver themselves for a flat fee, never through GHN.
  const { data: ghnCheckoutEnabled } = store.delivery_enabled && featureEnabled("ghn")
    ? await supabase.rpc("store_ghn_checkout_enabled", { target_store: store.id })
    : { data: false };

  const publishedTheme = readPublicThemeManifest(themeData);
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
    pages={pages} page={page} family={typeof themeFamily === "string" ? themeFamily : "general"} base={base}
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
        banner_urls: getStoreBannerUrls(bannerSettings?.banner_urls, store.banner_url),
        accepts_orders: store.accepts_orders && planAllowsOrders !== false,
        theme_preset: publishedTheme?.preset ?? (isStoreThemePreset(store.theme_preset) ? store.theme_preset : "blue"),
        storefront_layout: isStorefrontLayoutPreset(store.storefront_layout) ? store.storefront_layout : "classic",
        storefront_section_order: publishedTheme?.order ?? normalizeSectionOrder(store.storefront_section_order),
        storefront_hidden_sections: publishedTheme?.hidden ?? normalizeHiddenSections(store.storefront_hidden_sections),
        managedTheme: publishedTheme ? { headline: publishedTheme.headline, density: publishedTheme.density, settings: publishedTheme.settings } : undefined,
        delivery_radius_m: Number(store.delivery_radius_m),
        // Plain columns kept in sync with stores.location (migration 202612130001): no PostGIS on read.
        location: typeof store.latitude === "number" && typeof store.longitude === "number" ? { latitude: store.latitude, longitude: store.longitude } : null,
        delivery_fee_vnd: Number(store.delivery_fee_vnd),
        delivery_min_order_vnd: Number(deliveryMinimumRow?.delivery_min_order_vnd ?? 0),
        // A store that only delivers turns pickup off (only while delivery is on).
        pickup_enabled: deliveryMinimumRow?.pickup_enabled !== false || !store.delivery_enabled,
        ghnCheckoutEnabled: ghnCheckoutEnabled === true,
        bankTransfer: bankTransferAvailable ? paymentSettings ?? null : null,
        orderHours: (schedule?.order_hours ?? null) as OrderHours | null,
        zalo_url: socialLinks?.zalo_url ?? null,
        facebook_url: socialLinks?.facebook_url ?? null,
        // A published Theme Studio theme keeps its own colour.
        brand_color: publishedTheme ? null : brandColorRow?.brand_color ?? null,
        storefront_style: publishedTheme?.style ?? (isStorefrontStyle(styleSettings?.storefront_style) ? styleSettings.storefront_style : "original"),
      }}
      merchandiseMode={merchandiseMode === "retail" ? "retail" : "general"}
      categories={categories}
      products={products}
      bestsellerIds={bestsellerIds ?? []}
      reviews={reviews}
      reviewCounts={reviewCounts}
      dishPurchases={dishPurchases}
      themeSections={useThemeLayout ? sections : null}
      themeEntry={{ category, search, productId: product?.id, cart: page?.kind === "cart", fullMenu: Boolean(themePage || category || inputs?.catalog === "1") }}
      initialTimestamp={new Date().getTime()}
    />
  );
}
