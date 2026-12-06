import type { Metadata } from "next";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/menu-order";
import { loadSoldOutDishIds, stockForGuests } from "@/lib/dish-sold-out";
import DineInClient, { type DineInCategory, type DineInDish, type DineInOptionGroup } from "./dine-in-client";
import "./dine-in.css";

export const metadata: Metadata = { title: "Gọi món tại bàn", robots: { index: false, follow: false } };

type DineInTable = { store_slug: string; store_name: string; table_name: string; table_area: string; accepts_orders: boolean };

/*
 * The page a table QR code opens. The store and the table come only from the QR token
 * (get_dine_in_table); the menu is the store's public menu, read with the same public queries as the
 * storefront. Orders go through create_dine_in_order, which checks everything again.
 */
export default async function DineInPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const supabase = await createClient();
  const { data: tableData } = /^[0-9a-f]{32}$/.test(token)
    ? await supabase.rpc("get_dine_in_table", { p_token: token })
    : { data: null };
  const table = tableData as DineInTable | null;
  if (!table) return <Unavailable />;

  const { data: store } = await supabase.from("stores").select("id, name, logo_url, banner_url, address").eq("slug", table.store_slug).eq("status", "active").maybeSingle();
  if (!store) return <Unavailable />;

  const [categoryResult, { data: productRows }, { data: saleRows }, { data: planAllowsOrders }, soldOutIds] = await Promise.all([
    supabase.from("categories").select("id, name, image_url").eq("store_id", store.id).eq("is_active", true).order("sort_order"),
    // In the merchant's menu order (/dashboard/menu/order); newest first before migration 202612060012.
    inMenuOrder((sortOrderColumn) => {
      const query = supabase.from("products").select("id, name, description, price_vnd, category_id, image_url, stock_quantity")
        .eq("store_id", store.id).eq("status", "active");
      return (sortOrderColumn ? query.order("sort_order") : query).order("created_at", { ascending: false });
    }),
    supabase.from("products").select("id, sale_price_vnd").eq("store_id", store.id).eq("status", "active").not("sale_price_vnd", "is", null),
    supabase.rpc("merchant_plan_allows_orders", { target_store: store.id }),
    // Dishes the kitchen marked sold out for today show as an empty stock.
    loadSoldOutDishIds(supabase, [store.id]),
  ]);

  // Same fallback as the storefront: without the category image column, read the names only.
  const { data: categoryRows } = categoryResult.error?.code === "42703" || categoryResult.error?.code === "PGRST204"
    ? await supabase.from("categories").select("id, name").eq("store_id", store.id).eq("is_active", true).order("sort_order")
    : categoryResult;
  const productIds = (productRows ?? []).map((product) => product.id);
  const { data: groupRows } = productIds.length
    ? await supabase.from("product_option_groups").select("id, product_id, name, selection_mode, min_selections, max_selections, sort_order").in("product_id", productIds).order("sort_order")
    : { data: [] };
  const groupIds = (groupRows ?? []).map((group) => group.id);
  const { data: optionRows } = groupIds.length
    ? await supabase.from("product_options").select("id, group_id, name, price_adjustment_vnd, sort_order").in("group_id", groupIds).order("sort_order")
    : { data: [] };

  const groupsByProduct = new Map<string, DineInOptionGroup[]>();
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
  const dishes: DineInDish[] = (productRows ?? []).map((product) => {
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
  const categories: DineInCategory[] = (categoryRows ?? [])
    .filter((category) => dishes.some((dish) => dish.categoryId === category.id))
    .map((category) => ({ id: category.id, name: category.name, image: "image_url" in category && typeof category.image_url === "string" ? category.image_url : null }));
  if (dishes.some((dish) => !dish.categoryId)) categories.push({ id: "", name: "Món khác", image: null });

  return <DineInClient
    token={token}
    storeName={store.name}
    logoUrl={store.logo_url}
    bannerUrl={store.banner_url}
    address={store.address}
    tableName={table.table_name}
    tableArea={table.table_area}
    acceptsOrders={table.accepts_orders && planAllowsOrders !== false}
    categories={categories}
    dishes={dishes}
  />;
}

function Unavailable() {
  return (
    <main className="dine-in-page dine-in-unavailable">
      <div>
        <span aria-hidden="true">🍽</span>
        <h1>Mã QR này chưa dùng được</h1>
        <p>Quán có thể đang tạm dừng gọi món tại bàn, hoặc mã QR đã được thay mới. Bạn vui lòng gọi nhân viên để được hỗ trợ.</p>
      </div>
    </main>
  );
}
