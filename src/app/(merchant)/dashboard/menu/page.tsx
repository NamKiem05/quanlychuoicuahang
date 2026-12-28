import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { dashboardMessages, getStoreMode, getStoreModuleEnabled, requireDashboardPage } from "../data";
import CategoryDialog from "./category-dialog";
import CreateProductDialog from "./create-product-dialog";
import MenuImportDialog from "./import/menu-import-dialog";
import { loadMenuImportSetup } from "./import/setup";
import MenuSections from "./menu-sections";
import ProductAdminList from "./product-admin-list";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import "./menu.css";
import { toastVariantForMessage } from "@/lib/toast";
import { loadSoldOutDishIds } from "@/lib/dish-sold-out";
import Link from "next/link";

export const metadata: Metadata = { title: "Sản phẩm | Quản lý cửa hàng" };

const productFields = "id, name, slug, description, price_vnd, status, category_id, image_url, stock_quantity, created_at";
const categoryFields = "id, name, slug, sort_order";
/** A count, or a dash when its query failed. */
const figure = (value: number, failed: unknown) => failed ? "—" : value.toLocaleString("vi-VN");

export default async function MerchantMenuPage({ searchParams }: { searchParams: Promise<{ message?: string; edit?: string; import?: string }> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/menu"), searchParams]);
  if (!store) redirect("/dashboard");

  const [mode, brandsModule] = await Promise.all([getStoreMode(store.id), getStoreModuleEnabled(store.id, "brands")]);
  // One round: brands, categories, dishes and today's sold-out marks do not depend on each other.
  const [brands, categoryResult, productResult, soldOutTodayIds, importSetup] = await Promise.all([
    brandsModule.enabled ? supabase.from("store_brands").select("id,name").eq("store_id", store.id).order("name") : { data: [] },
    supabase.from("categories").select(`${categoryFields}, image_url`).eq("store_id", store.id).order("sort_order"),
    supabase.from("products").select(`${productFields}, sale_price_vnd, low_stock_threshold, shipping_dimensions, variants_enabled, product_variant_drafts(id)`).limit(1, { referencedTable: "product_variant_drafts" }).eq("store_id", store.id).order("created_at", { ascending: false }),
    // Dishes the kitchen marked sold out for today (empty before migration 202612060004).
    mode === "food" ? loadSoldOutDishIds(supabase, [store.id]) : new Set<string>(),
    mode === "food" ? loadMenuImportSetup(supabase, store.id) : null,
  ]);
  const categoryImagesUnavailable = categoryResult.error?.code === "42703" || categoryResult.error?.code === "PGRST204";
  const { data: categories } = categoryImagesUnavailable
    ? await supabase.from("categories").select(categoryFields).eq("store_id", store.id).order("sort_order")
    : categoryResult;
  const thresholdUnavailable = productResult.error?.code === "42703" || productResult.error?.code === "PGRST204";
  const { data: products, error: productsError } = thresholdUnavailable
    ? await supabase.from("products").select(productFields).eq("store_id", store.id).order("created_at", { ascending: false })
    : productResult;
  const productIds = (products ?? []).map((product) => product.id);
  const { data: optionGroupRows } = productIds.length
    ? await supabase.from("product_option_groups").select("id, product_id, name, selection_mode, min_selections, max_selections, sort_order").in("product_id", productIds).order("sort_order")
    : { data: [] };
  const optionGroupIds = (optionGroupRows ?? []).map((group) => group.id);
  const { data: optionRows } = optionGroupIds.length
    ? await supabase.from("product_options").select("id, group_id, name, price_adjustment_vnd, sort_order").in("group_id", optionGroupIds).order("sort_order")
    : { data: [] };
  const optionsByGroupId = new Map<string, { id: string; name: string; price_adjustment_vnd: number }[]>();
  for (const option of optionRows ?? []) {
    const groupOptions = optionsByGroupId.get(option.group_id) ?? [];
    groupOptions.push({ id: option.id, name: option.name, price_adjustment_vnd: Number(option.price_adjustment_vnd) });
    optionsByGroupId.set(option.group_id, groupOptions);
  }
  const optionGroupsByProductId = new Map<string, {
    id: string;
    name: string;
    selection_mode: "single" | "multiple";
    min_selections: number;
    max_selections: number;
    options: { id: string; name: string; price_adjustment_vnd: number }[];
  }[]>();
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
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const activeCount = (products ?? []).filter((item) => item.status === "active").length;
  const soldOutCount = (products ?? []).filter((item) => item.stock_quantity === 0 || soldOutTodayIds.has(item.id)).length;
  const productCountByCategory = new Map<string, number>();
  for (const product of products ?? []) if (product.category_id) productCountByCategory.set(product.category_id, (productCountByCategory.get(product.category_id) ?? 0) + 1);

  return (
    <main className="admin-content dm-page">
      <header className="ui-page-head">
        <h1>{mode === "food" ? "Quản lý thực đơn" : "Quản lý sản phẩm"}</h1>
        <div className="ui-page-actions dm-head-actions">
          <Link className="ui-btn" href="/dashboard/menu/order">Sắp xếp</Link>
          {importSetup && <MenuImportDialog storeId={store.id} setup={importSetup} openAtStart={query.import === "1"} existingCategories={(categories ?? []).map((category) => category.name)} />}
          <CategoryDialog storeId={store.id} imagesAvailable={!categoryImagesUnavailable} className="ui-btn">Thêm danh mục</CategoryDialog>
          <CreateProductDialog storeId={store.id} mode={mode} categories={categories ?? []} brands={brands.data ?? []} showLowStockThreshold={!thresholdUnavailable} showSalePrice={!thresholdUnavailable} />
        </div>
      </header>
      <section className="ui-stats" aria-label={mode === "food" ? "Thống kê thực đơn" : "Thống kê sản phẩm"}>
        <StatCard label={mode === "food" ? "Tổng số món" : "Tổng sản phẩm"} value={figure(products?.length ?? 0, productsError)} note="Kể cả đang ẩn, bản nháp" />
        <StatCard label="Đang bán" value={figure(activeCount, productsError)} note="Khách đang thấy" />
        <StatCard label={mode === "food" ? "Hết món" : "Hết hàng"} value={figure(soldOutCount, productsError)} note={mode === "food" ? "Hết phần hoặc bếp báo hết" : "Tồn kho bằng 0"} tone={soldOutCount ? "warning" : undefined} />
        <StatCard label="Danh mục" value={figure(categories?.length ?? 0, !categoryImagesUnavailable && categoryResult.error)} note={mode === "food" ? "Nhóm món trên thực đơn" : "Nhóm sản phẩm"} />
      </section>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {mode !== "food" && thresholdUnavailable && <p className="ui-alert ui-alert-info" role="status">Cài đặt ngưỡng cảnh báo tồn kho sẽ xuất hiện sau khi cập nhật cơ sở dữ liệu.</p>}

      <MenuSections itemsLabel={mode === "food" ? "Món ăn" : "Sản phẩm"} itemCount={products?.length ?? 0} categoryCount={categories?.length ?? 0} items={
      <section className="ui-card dm-items" id="products-list" role="tabpanel" aria-labelledby="products-tab-items">
        {productsError ? <p className="ui-empty" role="alert">Chưa tải được danh sách sản phẩm. Vui lòng tải lại trang.</p> : <ProductAdminList
          key={query.edit ?? ""}
          mode={mode}
          initialProductId={query.edit}
          showLowStockThreshold={!thresholdUnavailable}
          showSalePrice={!thresholdUnavailable}
          storeId={store.id}
          categories={(categories ?? []).map((category) => ({ id: category.id, name: category.name }))}
          products={(products ?? []).map((product) => ({
            id: product.id,
            name: product.name,
            price_vnd: product.price_vnd,
            sale_price_vnd: "sale_price_vnd" in product && product.sale_price_vnd != null ? Number(product.sale_price_vnd) : null,
            category_id: product.category_id,
            status: product.status,
            image_url: product.image_url,
            description: product.description,
            stock_quantity: product.stock_quantity,
            hasVariants: ("variants_enabled" in product && product.variants_enabled === true) || ("product_variant_drafts" in product && Array.isArray(product.product_variant_drafts) && product.product_variant_drafts.length > 0),
            shipping_dimensions: "shipping_dimensions" in product ? product.shipping_dimensions as import("@/lib/shipping/packaging").Dimensions | null : undefined,
            low_stock_threshold: "low_stock_threshold" in product ? Number(product.low_stock_threshold) : 5,
            optionGroups: optionGroupsByProductId.get(product.id) ?? [],
            soldOutToday: soldOutTodayIds.has(product.id),
          }))}
        />}
      </section>} categories={
      <section className="ui-card dm-categories" id="categories" role="tabpanel" aria-labelledby="products-tab-categories">
          <div className="ui-card-head"><h2>Danh mục</h2></div>
          {categories?.length ? <ul>
            {categories.map((category) => {
              const image = "image_url" in category && typeof category.image_url === "string" ? category.image_url : null;
              const count = productCountByCategory.get(category.id) ?? 0;
              return (
                <li key={category.id}>
                  {image ? <Image src={image} width={40} height={40} alt="" unoptimized /> : <span className="dm-initial" aria-hidden="true">{category.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>}
                  <span className="dm-category-name"><b>{category.name}</b><small>{count} {mode === "food" ? "món" : "sản phẩm"}</small></span>
                  <CategoryDialog storeId={store.id} imagesAvailable={!categoryImagesUnavailable} category={{ id: category.id, name: category.name, image }} className="ui-btn ui-btn-sm" label={`Sửa danh mục ${category.name}`}>Sửa</CategoryDialog>
                </li>
              );
            })}
          </ul> : <p className="ui-empty"><b>Chưa có danh mục</b>Chọn “Thêm danh mục” ở đầu trang để nhóm các món.</p>}
        </section>} />
    </main>
  );
}
