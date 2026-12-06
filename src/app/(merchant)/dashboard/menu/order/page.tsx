import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dashboardMessages, requireDashboardPage } from "../../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import MenuOrderEditor from "./menu-order-editor";
import "./menu-order.css";

export const metadata: Metadata = { title: "Sắp xếp thực đơn | GrowDesk" };

/*
 * Menu order (202612060012): the merchant arranges categories, and the dishes inside each category, in the
 * order shoppers see them on the storefront and the dine-in menu. menu.manage only (page rule /dashboard/menu).
 */
export default async function MenuOrderPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/menu/order"), searchParams]);
  if (!store) redirect("/dashboard");

  const [mode, categories, products] = await Promise.all([
    supabase.rpc("get_store_merchandise_mode", { target_store: store.id }),
    supabase.from("categories").select("id, name, is_active").eq("store_id", store.id).order("sort_order").order("name"),
    supabase.from("products").select("id, name, category_id, status, image_url")
      .eq("store_id", store.id).order("sort_order").order("created_at", { ascending: false }),
  ]);
  const noun = mode.data === "food" ? "món" : "sản phẩm";
  const migrationMissing = products.error?.code === "42703";
  const message = query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content mo-page">
      <header className="mo-head">
        <Link className="mo-back" href="/dashboard/menu">← Thực đơn</Link>
        <h1>Sắp xếp thực đơn</h1>
        <p>Đổi thứ tự danh mục và thứ tự {noun} trong từng danh mục. Khách sẽ thấy đúng thứ tự này khi xem thực đơn và gọi món.</p>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {migrationMissing ? <p className="admin-error" role="alert">Cần chạy migration 202612060012_menu_sort_order.sql trước khi sắp xếp thực đơn.</p>
        : categories.error || products.error ? <p className="admin-error" role="alert">Chưa tải được thực đơn. Vui lòng tải lại trang.</p>
        : <MenuOrderEditor
            noun={noun}
            categories={(categories.data ?? []).map((category) => ({ id: category.id, name: category.name, hidden: category.is_active === false }))}
            products={(products.data ?? []).map((product) => ({
              id: product.id, name: product.name, categoryId: product.category_id, status: product.status, image: product.image_url,
            }))}
          />}
    </main>
  );
}
