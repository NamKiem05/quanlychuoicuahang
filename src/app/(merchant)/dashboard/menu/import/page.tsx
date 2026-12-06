import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireDashboardPage } from "../../data";
import { monthlyMenuImportLimit } from "@/lib/menu-import";
import { menuReaderConfigured } from "@/lib/ai/menu-reader";
import MenuImporter from "./menu-importer";
import "./menu-import.css";

export const metadata: Metadata = { title: "Nhập thực đơn | GrowDesk" };

/*
 * Menu import (202612060011): from an Excel/CSV file (read in the browser, always offered) or from photos
 * of a printed menu (read by Gemini, when the server has a key). Either way the merchant corrects the draft
 * and the dishes are added as drafts. Food stores, menu.manage only.
 */
export default async function MenuImportPage() {
  const { supabase, store } = await requireDashboardPage("/dashboard/menu/import");
  if (!store) redirect("/dashboard");
  const mode = await supabase.rpc("get_store_merchandise_mode", { target_store: store.id });
  if (mode.data !== "food") redirect("/dashboard/menu");

  const photosConfigured = menuReaderConfigured();
  const [usage, categories] = await Promise.all([
    photosConfigured ? supabase.rpc("ai_menu_import_usage", { p_store: store.id }) : null,
    supabase.from("categories").select("name").eq("store_id", store.id).order("sort_order"),
  ]);
  const photos = photosConfigured && usage && !usage.error
    ? { used: Number(usage.data ?? 0), limit: monthlyMenuImportLimit(process.env.AI_MENU_IMPORT_MONTHLY_LIMIT) }
    : null;

  return (
    <main className="admin-content mi-page">
      <header className="mi-head">
        <Link className="mi-back" href="/dashboard/menu">← Thực đơn</Link>
        <h1>Nhập thực đơn</h1>
        <p>Thêm nhiều món một lúc từ file Excel{photosConfigured ? " hoặc ảnh chụp thực đơn" : ""}. Bạn được xem và sửa lại trước khi thêm.</p>
      </header>
      {usage?.error && <p className="admin-error" role="alert">{usage.error.code === "PGRST202"
        ? "Cần chạy migration 202612060011_ai_menu_import.sql trước khi nhập thực đơn."
        : "Chưa tải được số lượt đọc ảnh, tạm thời chỉ nhập được từ file Excel."}</p>}
      <MenuImporter storeId={store.id} photos={photos} existingCategories={(categories.data ?? []).map((category) => category.name)} />
    </main>
  );
}
