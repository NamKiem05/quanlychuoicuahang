import { createClient } from "@supabase/supabase-js";
import type {
  StorefrontCategory,
  StorefrontProduct,
  StorefrontProductOptionGroup,
  StorefrontReview,
} from "@/components/storefront/storefront-client";
import { loadSoldOutDishIds, stockForGuests } from "@/lib/dish-sold-out";
import { inMenuOrder } from "@/lib/menu-order";
import { featureEnabled } from "@/lib/mvp-features";
import { storefrontCache } from "@/lib/storefront-cache";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readPublicThemeManifest } from "@/lib/theme-studio";

/** Longest a guest waits for the store's data before the page offers to try again. */
const LOAD_TIMEOUT_MS = 6000;

export type StorefrontData = Awaited<ReturnType<typeof loadStorefront>>;

/**
 * Everything a store page shows, the same for every guest; null when no active store has this slug.
 * Read at most every 30 seconds per server instance (src/lib/storefront-cache.ts). Prices, stock and
 * opening hours are checked again by the database when the order is placed. Throws when the database
 * fails or is too slow and there is no recent copy. The result is shared: do not change it.
 */
export function readStorefront(slug: string): Promise<StorefrontData> {
  return storefrontCache().read(slug, async () => {
    const deadline = AbortSignal.timeout(LOAD_TIMEOUT_MS);
    // The race also ends the wait between the database client's own retries.
    return Promise.race([
      loadStorefront(slug, deadline),
      new Promise<never>((_, reject) => deadline.addEventListener("abort", () => reject(new Error("storefront load timed out")), { once: true })),
    ]);
  });
}

/** Anonymous and cookie-free: a shared copy must hold only what every guest may read. */
function guestClient(deadline: AbortSignal) {
  const { url, publishableKey } = getSupabaseEnv();
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline }) },
  });
}

/**
 * Stops the load on a temporary failure (no connection, timeout, overloaded), so an empty menu is never
 * kept or shown as if it were real. Other errors, such as a column that does not exist yet, keep their fallback.
 */
function requireAnswers(results: { error?: { code?: string; message?: string } | null; status?: number; data?: unknown }[]) {
  for (const { error, status } of results) {
    if (error && (!status || status >= 500 || status === 429)) throw new Error(`storefront data unavailable: ${status ?? 0} ${error.code ?? ""} ${error.message ?? ""}`);
  }
}

async function loadStorefront(storeSlug: string, deadline: AbortSignal) {
  const supabase = guestClient(deadline);
  const storeResult = await supabase
    .from("stores")
    .select("id, name, slug, description, phone, address, logo_url, banner_url, theme_preset, storefront_layout, storefront_section_order, storefront_hidden_sections, accepts_orders, delivery_enabled, delivery_radius_m, delivery_fee_vnd, latitude, longitude")
    .eq("slug", storeSlug)
    .eq("status", "active")
    .maybeSingle();
  requireAnswers([storeResult]);
  const store = storeResult.data;
  if (!store) return null;

  const [
    categoryResult,
    productResult,
    { data: reviewRows },
    paymentResult,
    scheduleResult,
    { data: styleSettings },
    planResult,
    { data: bannerSettings },
    modeResult,
    variantResult,
    themeResult,
    { data: themeFamily },
    saleResult,
    { data: socialLinks },
    { data: brandColorRow },
    deliveryResult,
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
  requireAnswers([categoryResult, productResult, paymentResult, scheduleResult, planResult, modeResult, variantResult, themeResult, saleResult, deliveryResult, transferAvailable]);
  const { data: productRows } = productResult;
  const { data: variantRows } = variantResult;
  const { data: merchandiseMode } = modeResult;
  const bankTransferAvailable = transferAvailable.error ? true : transferAvailable.data === true;
  const { data: categoryRows } = categoryResult.error?.code === "42703" || categoryResult.error?.code === "PGRST204"
    ? await supabase.from("categories").select("id, name").eq("store_id", store.id).eq("is_active", true).order("sort_order")
    : categoryResult;

  const productIds = (productRows ?? []).map((product) => product.id);
  const [groupResult, { data: bestsellerIds }, soldOutIds, { data: dishPurchaseRows }, { data: reviewDishRows }] = await Promise.all([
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
  requireAnswers([groupResult]);
  const { data: optionGroupRows } = groupResult;
  const reviewDishes = new Map(((reviewDishRows ?? []) as { review_id: string; dishes: string[] }[]).map((row) => [row.review_id, row.dishes ?? []]));
  const dishPurchases: Record<string, number> = Object.fromEntries(
    ((dishPurchaseRows ?? []) as { product_id: string; purchases: number }[]).map((row) => [row.product_id, Number(row.purchases)]),
  );
  const optionGroupIds = (optionGroupRows ?? []).map((group) => group.id);
  const optionResult = optionGroupIds.length
    ? await supabase.from("product_options").select("id, group_id, name, price_adjustment_vnd, sort_order").in("group_id", optionGroupIds).order("sort_order")
    : { data: [] };
  requireAnswers([optionResult]);
  const { data: optionRows } = optionResult;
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
  const salePriceById = new Map((saleResult.data ?? []).map((row) => [row.id, Number(row.sale_price_vnd)]));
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

  return {
    store,
    categories,
    products,
    reviews,
    reviewCounts,
    dishPurchases,
    bestsellerIds: (bestsellerIds ?? []) as string[],
    merchandiseMode: merchandiseMode === "retail" ? "retail" as const : "general" as const,
    publishedTheme: readPublicThemeManifest(themeResult.data),
    themeFamily: typeof themeFamily === "string" ? themeFamily : "general",
    planAllowsOrders: planResult.data !== false,
    ghnCheckoutEnabled: ghnCheckoutEnabled === true,
    bankTransfer: bankTransferAvailable ? paymentResult.data ?? null : null,
    orderHours: scheduleResult.data?.order_hours ?? null,
    bannerUrls: bannerSettings?.banner_urls,
    storefrontStyle: styleSettings?.storefront_style,
    zaloUrl: socialLinks?.zalo_url ?? null,
    facebookUrl: socialLinks?.facebook_url ?? null,
    brandColor: brandColorRow?.brand_color ?? null,
    deliveryMinimum: Number(deliveryResult.data?.delivery_min_order_vnd ?? 0),
    pickupEnabled: deliveryResult.data?.pickup_enabled !== false || !store.delivery_enabled,
  };
}
