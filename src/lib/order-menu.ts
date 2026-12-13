import type { SupabaseClient } from "@supabase/supabase-js";
import { inMenuOrder } from "@/lib/menu-order";
import { loadSoldOutDishIds, stockForGuests } from "@/lib/dish-sold-out";

export type OrderMenuCategory = { id: string; name: string; image: string | null };
export type OrderMenuOption = { id: string; name: string; price: number };
export type OrderMenuOptionGroup = { id: string; name: string; mode: "single" | "multiple"; min: number; max: number; options: OrderMenuOption[] };
export type OrderMenuDish = {
  id: string; name: string; description: string; price: number; originalPrice: number | null;
  /** "" groups dishes without an active category under "Món khác". */
  categoryId: string | null; image: string; stock: number | null; groups: OrderMenuOptionGroup[];
};

/*
 * The orderable menu of a store, as guests see it: active dishes in the merchant's menu order, the
 * sale price while it is set, option groups, and today's sold-out dishes as an empty stock. Used by
 * the table QR page and by staff taking an order; the order RPCs check everything again.
 */
export async function loadOrderMenu(supabase: SupabaseClient, storeId: string) {
  const [categoryResult, { data: productRows }, { data: saleRows }, { data: planAllowsOrders }, soldOutIds] = await Promise.all([
    supabase.from("categories").select("id, name, image_url").eq("store_id", storeId).eq("is_active", true).order("sort_order"),
    // In the merchant's menu order (/dashboard/menu/order); newest first before migration 202612060012.
    inMenuOrder((sortOrderColumn) => {
      const query = supabase.from("products").select("id, name, description, price_vnd, category_id, image_url, stock_quantity")
        .eq("store_id", storeId).eq("status", "active");
      return (sortOrderColumn ? query.order("sort_order") : query).order("created_at", { ascending: false });
    }),
    supabase.from("products").select("id, sale_price_vnd").eq("store_id", storeId).eq("status", "active").not("sale_price_vnd", "is", null),
    supabase.rpc("merchant_plan_allows_orders", { target_store: storeId }),
    loadSoldOutDishIds(supabase, [storeId]),
  ]);

  // Same fallback as the storefront: without the category image column, read the names only.
  const { data: categoryRows } = categoryResult.error?.code === "42703" || categoryResult.error?.code === "PGRST204"
    ? await supabase.from("categories").select("id, name").eq("store_id", storeId).eq("is_active", true).order("sort_order")
    : categoryResult;
  const productIds = (productRows ?? []).map((product) => product.id);
  const { data: groupRows } = productIds.length
    ? await supabase.from("product_option_groups").select("id, product_id, name, selection_mode, min_selections, max_selections, sort_order").in("product_id", productIds).order("sort_order")
    : { data: [] };
  const groupIds = (groupRows ?? []).map((group) => group.id);
  const { data: optionRows } = groupIds.length
    ? await supabase.from("product_options").select("id, group_id, name, price_adjustment_vnd, sort_order").in("group_id", groupIds).order("sort_order")
    : { data: [] };

  const groupsByProduct = new Map<string, OrderMenuOptionGroup[]>();
  for (const group of groupRows ?? []) {
    const list = groupsByProduct.get(group.product_id) ?? [];
    list.push({
      id: group.id,
      name: group.name,
      mode: group.selection_mode === "multiple" ? "multiple" : "single",
      min: group.min_selections,
      max: group.max_selections,
      options: (optionRows ?? []).filter((option) => option.group_id === group.id)
        .map((option) => ({ id: option.id, name: option.name, price: Number(option.price_adjustment_vnd) })),
    });
    groupsByProduct.set(group.product_id, list);
  }
  // Sale prices match create_guest_order: the sale price is charged while it is set.
  const saleById = new Map((saleRows ?? []).map((row) => [row.id, Number(row.sale_price_vnd)]));
  const categoryIds = new Set((categoryRows ?? []).map((category) => category.id));
  const dishes: OrderMenuDish[] = (productRows ?? []).map((product) => {
    const sale = saleById.get(product.id);
    return {
      id: product.id,
      name: product.name,
      description: product.description ?? "",
      price: sale ?? Number(product.price_vnd),
      originalPrice: sale === undefined ? null : Number(product.price_vnd),
      categoryId: product.category_id && categoryIds.has(product.category_id) ? product.category_id : null,
      image: product.image_url ?? "",
      stock: stockForGuests(product.stock_quantity, soldOutIds.has(product.id)),
      groups: groupsByProduct.get(product.id) ?? [],
    };
  });
  const categories: OrderMenuCategory[] = (categoryRows ?? [])
    .filter((category) => dishes.some((dish) => dish.categoryId === category.id))
    .map((category) => ({ id: category.id, name: category.name, image: "image_url" in category && typeof category.image_url === "string" ? category.image_url : null }));
  if (dishes.some((dish) => !dish.categoryId)) categories.push({ id: "", name: "Món khác", image: null });

  return { categories, dishes, planAllowsOrders: planAllowsOrders !== false };
}
