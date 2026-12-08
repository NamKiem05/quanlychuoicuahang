import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { dashboardMessages, requireDashboardPage } from "../data";
import CategoryForm from "./category-form";
import CreateCatalogDialogs from "./create-catalog-dialogs";
import MenuSections from "./menu-sections";
import ProductAdminList from "./product-admin-list";
import Toast from "@/components/ui/toast";
import "./products-page.css";
import { isMerchandiseMode } from "@/lib/merchandise-mode";
import { toastVariantForMessage } from "@/lib/toast";
import { loadSoldOutDishIds } from "@/lib/dish-sold-out";
import Link from "next/link";

export const metadata: Metadata = { title: "Sản phẩm | Quản lý cửa hàng" };

const productFields = "id, name, slug, description, price_vnd, status, category_id, image_url, stock_quantity, created_at";
const categoryFields = "id, name, slug, sort_order";

export default async function MerchantMenuPage({ searchParams }: { searchParams: Promise<{ message?: string; edit?: string }> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/menu"), searchParams]);
  if (!store) redirect("/dashboard");

  const modeResult = await supabase.rpc("get_store_merchandise_mode", { target_store: store.id });
  const mode = isMerchandiseMode(modeResult.data) ? modeResult.data : "general";
  const brandsModule = await supabase.rpc("store_module_enabled", { target_store: store.id, target_module: "brands" });
  const brands = brandsModule.data === true && !brandsModule.error ? await supabase.from("store_brands").select("id,name").eq("store_id", store.id).order("name") : { data: [] };
  const [categoryResult, productResult] = await Promise.all([
    supabase.from("categories").select(`${categoryFields}, image_url`).eq("store_id", store.id).order("sort_order"),
    supabase.from("products").select(`${productFields}, sale_price_vnd, low_stock_threshold, shipping_dimensions, variants_enabled, product_variant_drafts(id)`).limit(1, { referencedTable: "product_variant_drafts" }).eq("store_id", store.id).order("created_at", { ascending: false }),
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
  // Dishes the kitchen marked sold out for today (empty before migration 202612060004).
  const soldOutTodayIds = mode === "food" ? await loadSoldOutDishIds(supabase, [store.id]) : new Set<string>();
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
    <main className="admin-content products-page">
      <header className="products-hero">
        <div>
          <div className="products-kicker">{mode === "food" ? "CỬA HÀNG / THỰC ĐƠN" : "CỬA HÀNG / QUẢN LÝ SẢN PHẨM"}</div>
          <h1>{mode === "food" ? "Quản lý thực đơn" : "Quản lý sản phẩm"}</h1>
        </div>
        <div className="products-hero-actions"><Link className="products-order-link" href="/dashboard/menu/order">Sắp xếp</Link>{mode === "food" && <Link className="products-import-link" href="/dashboard/menu/import">Nhập thực đơn</Link>}<CreateCatalogDialogs storeId={store.id} mode={mode} categories={categories ?? []} brands={brands.data ?? []} imagesAvailable={!categoryImagesUnavailable} showLowStockThreshold={!thresholdUnavailable} showSalePrice={!thresholdUnavailable} /></div>
      </header>
      <section className="products-stats" aria-label={mode === "food" ? "Thống kê thực đơn" : "Thống kê sản phẩm"}>
        {[
          { label: mode === "food" ? "Tổng số món" : "Tổng sản phẩm", value: products?.length ?? 0, note: "Trong thực đơn", tone: "", icon: "▦", failed: Boolean(productsError) },
          { label: "Đang bán", value: activeCount, note: "Khách đang thấy", tone: "is-green", icon: "✓", failed: Boolean(productsError) },
          { label: mode === "food" ? "Hết món" : "Hết hàng", value: soldOutCount, note: "Số phần còn 0", tone: "is-red", icon: "!", failed: Boolean(productsError) },
          { label: "Danh mục", value: categories?.length ?? 0, note: mode === "food" ? "Nhóm món" : "Nhóm sản phẩm", tone: "is-violet", icon: "◇", failed: Boolean(categoryResult.error && !categoryImagesUnavailable) },
        ].map((stat) => <div key={stat.label}>
          <span className={`products-stat-icon ${stat.tone}`} aria-hidden="true">{stat.icon}</span>
          <div><small>{stat.label}</small><strong>{stat.failed ? "—" : stat.value.toLocaleString("vi-VN")}</strong><p>{stat.note}</p></div>
        </div>)}
      </section>
      {modeResult.error && <p className="dashboard-help" role="alert">Chưa tải được loại nghiệp vụ; đang hiển thị giao diện dùng chung. Hãy kiểm tra migration 202611180040.</p>}
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {mode !== "food" && thresholdUnavailable && <p className="dashboard-help" role="status">Cài đặt ngưỡng cảnh báo tồn kho sẽ xuất hiện sau khi cập nhật cơ sở dữ liệu.</p>}

      <MenuSections itemsLabel={mode === "food" ? "Món ăn" : "Sản phẩm"} itemCount={products?.length ?? 0} categoryCount={categories?.length ?? 0} items={
      <section className="dashboard-card merchant-page-card" id="products-list" role="tabpanel" aria-labelledby="products-tab-items">
        <div className="products-card-heading">
          <h2>{mode === "food" ? "Danh sách món" : "Danh sách sản phẩm"}</h2>
          {!productsError && <p>{mode === "food" ? "Bấm vào món để sửa giá, ảnh, số phần và tùy chọn." : "Bấm vào sản phẩm để chỉnh sửa hoặc quản lý."}</p>}
        </div>
        {productsError ? <p className="admin-error" role="alert">Chưa tải được danh sách sản phẩm. Vui lòng tải lại trang.</p> : <ProductAdminList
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
      <section className="dashboard-card products-category-card" id="categories" role="tabpanel" aria-labelledby="products-tab-categories">
          <div className="products-card-heading">
            <h2>Danh mục</h2>
            <p>{mode === "food" ? "Nhóm món giúp khách tìm nhanh trên thực đơn." : "Nhóm sản phẩm để khách dễ tìm."}</p>
          </div>
          <ul className="category-admin-list">
            {categories?.map((category) => {
              const image = "image_url" in category && typeof category.image_url === "string" ? category.image_url : null;
              const count = productCountByCategory.get(category.id) ?? 0;
              return (
                <li className="category-admin-entry" key={category.id}>
                  <details>
                    <summary>
                      <span className="category-admin-identity">
                        {image ? <Image src={image} width={40} height={40} alt="" unoptimized /> : <span className="category-admin-initial" aria-hidden="true">{category.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>}
                        <span><b>{category.name}</b><small>{count} {mode === "food" ? "món" : "sản phẩm"}</small></span>
                      </span>
                      <span className="category-admin-edit">Sửa</span>
                    </summary>
                    <CategoryForm key={JSON.stringify([category.name, image])} storeId={store.id} imagesAvailable={!categoryImagesUnavailable} category={{ id: category.id, name: category.name, image }} />
                  </details>
                </li>
              );
            })}
            {!categories?.length && <li className="empty-row">Chưa có danh mục. Chọn “Thêm danh mục” ở đầu trang.</li>}
          </ul>
        </section>} />

    </main>
  );
}
