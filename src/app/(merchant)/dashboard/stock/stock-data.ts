import { redirect } from "next/navigation";
import { getMerchantContext, getPlanFeatures, getStoreMode, requireDashboardPage } from "../data";

/*
 * Ingredient stock (/dashboard/stock/*, migration 202612230003): food stores on a plan with the
 * "inventory" feature, for members with inventory.manage (owner, manager, kitchen). The store is the one
 * of the session, never an id from the URL; every inventory_* function checks the member and the plan
 * again, and leaves money (prices, average cost, stock value) out for staff.
 */

type Context = Awaited<ReturnType<typeof getMerchantContext>>;
export type StockAccess =
  | { status: "ok"; context: Context; store: NonNullable<Context["store"]>; isOwner: boolean }
  | { status: "forbidden" } | { status: "plan" } | { status: "retail" };

export async function getStockAccess(): Promise<StockAccess> {
  const context = await getMerchantContext();
  const { store, permissions, membership } = context;
  if (!store) redirect("/dashboard");
  if (!permissions.includes("inventory.manage")) return { status: "forbidden" };
  // Both checks at once (one database round trip instead of two); the order of the outcomes is kept.
  const [mode, features] = await Promise.all([getStoreMode(store.id), getPlanFeatures(store.id)]);
  if (mode !== "food") return { status: "retail" };
  if (!features.includes("inventory")) return { status: "plan" };
  return { status: "ok", context, store, isOwner: membership?.role === "owner" };
}

/** For pages: members without the permission go to their home page; an owner without the plan to the plan page. */
export async function requireStockPage(path: string): Promise<Exclude<StockAccess, { status: "plan" }>> {
  await requireDashboardPage(path);
  const access = await getStockAccess();
  if (access.status === "plan") redirect("/merchant-plan?message=feature-required&feature=inventory");
  return access;
}

export type Supabase = Context["supabase"];

/** Database errors as a status the pages understand. */
export function stockFailure(error: { code?: string } | null) {
  if (error && (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01")) return "migration" as const;
  if (error?.code === "42501") return "forbidden" as const;
  if (error?.code === "P0002") return "missing" as const;
  return "error" as const;
}

export const stockErrorText: Record<ReturnType<typeof stockFailure>, string> = {
  migration: "Cần chạy migration 202612230003_inventory_foundation.sql trước khi dùng kho nguyên liệu.",
  forbidden: "Bạn không có quyền xem kho nguyên liệu của quán này.",
  missing: "Không tìm thấy dữ liệu này. Có thể nó đã bị xóa hoặc thuộc quán khác.",
  error: "Chưa tải được dữ liệu kho. Vui lòng tải lại trang.",
};

export const stockNotices = {
  forbidden: { title: "Bạn chưa có quyền dùng kho nguyên liệu", text: "Kho nguyên liệu dành cho chủ quán, quản lý và bếp. Hãy liên hệ chủ quán nếu bạn cần dùng." },
  retail: { title: "Kho nguyên liệu dành cho quán ăn", text: "Cửa hàng bán lẻ quản lý tồn kho sản phẩm ở trang Kho hàng." },
} as const;

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Signed links (10 minutes) for ingredient pictures of the private bucket, by path. */
export async function signedImages(supabase: Supabase, bucket: string, paths: readonly (string | null | undefined)[]) {
  const list = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (!list.length) return new Map<string, string>();
  const { data } = await supabase.storage.from(bucket).createSignedUrls(list, 600);
  return new Map((data ?? []).filter((item) => item.signedUrl && item.path).map((item) => [item.path!, item.signedUrl]));
}

/** Active ingredients for the line pickers (with stock; reference price for the owner only). */
export async function loadIngredientOptions(supabase: Supabase, storeId: string) {
  const { data, error } = await supabase.rpc("inventory_ingredient_options", { p_store: storeId });
  return { error, options: (Array.isArray(data) ? data : []) as import("./line-editor").IngredientOption[] };
}

/** Active suppliers for the receipt form. */
export async function loadSupplierOptions(supabase: Supabase, storeId: string) {
  const { data } = await supabase.rpc("inventory_suppliers_list", { p_store: storeId, p_search: null, p_include_inactive: false });
  return ((Array.isArray(data) ? data : []) as { id: string; name: string }[]).map(({ id, name }) => ({ id, name }));
}

/** A warehouse as the stock pages list it (value for the owner only). */
export type Warehouse = {
  id: string; name: string; is_default: boolean; active: boolean; sales: boolean; sales_since: string | null; created_at: string;
  in_stock: number; negative: number; value: number | null; drafts: number;
};

/**
 * The store's warehouses (migration 202612240003). `active` are the ones documents can name; a store
 * with one warehouse never sees a warehouse choice. The default comes first.
 */
export async function loadWarehouses(supabase: Supabase, storeId: string) {
  const { data, error } = await supabase.rpc("inventory_warehouses_list", { p_store: storeId });
  const list = (data ?? {}) as { rows?: Warehouse[]; can_manage?: boolean; limit?: number };
  const rows = Array.isArray(list.rows) ? list.rows : [];
  return { error, rows, active: rows.filter((row) => row.active), canManage: Boolean(list.can_manage), limit: Number(list.limit ?? 5) };
}

/** The name of a warehouse for pickers: "Kho chính · Đang trừ khi bán". */
export const warehouseChoices = (rows: Warehouse[]) => rows.map(({ id, name, is_default, sales }) => ({ id, name, is_default, sales }));
