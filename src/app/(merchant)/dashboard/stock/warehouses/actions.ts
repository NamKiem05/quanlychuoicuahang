"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

const listPath = "/dashboard/stock/warehouses";

/** A refusal to show in the form, or the saved warehouse (the dialog then closes on the refreshed list). */
export type WarehouseFormState = { error: string | null; saved?: StockSaved };

/*
 * Warehouses (migration 202612230003, managed since 202612240003): the owner adds and renames them; the
 * database checks the owner, the limit of 5 in use and the unique name again.
 */
export async function saveWarehouse(_previous: WarehouseFormState, form: FormData): Promise<WarehouseFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok" || !access.isOwner) return { error: "Chỉ chủ quán thêm hoặc đổi tên kho được." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (id && !uuidPattern.test(id)) return { error: "Kho không hợp lệ. Hãy tải lại trang." };
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return { error: "Tên kho cần từ 2 đến 80 ký tự." };

  const { data, error } = await supabase.rpc("inventory_save_warehouse", { p_store: store.id, p_id: id || null, p_name: name });
  if (error?.code === "23505") return { error: "Quán đã có kho tên này. Hãy đặt tên khác." };
  if (error || typeof data !== "string") return { error: stockErrorMessage(error, "Chưa lưu được kho. Hãy thử lại.") };
  revalidatePath("/dashboard/stock", "layout");
  return { error: null, saved: { id: data, created: false } };
}

/** Why a warehouse could not stop or resume, as the message key of the list page. */
function activeRefusal(message: string | undefined) {
  if (message?.includes("warehouse has stock")) return "has-stock";
  if (message?.includes("warehouse has drafts")) return "has-drafts";
  if (message?.includes("default warehouse stays")) return "default";
  if (message?.includes("sales warehouse stays")) return "sales";
  if (message?.includes("warehouse limit")) return "limit";
  return "failed";
}

/** Stops or resumes using a warehouse (owner). */
export async function setWarehouseActive(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok" || !access.isOwner) redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const active = form.get("active") === "true";
  const { error } = await supabase.rpc("inventory_set_warehouse_active", { p_store: store.id, p_id: id, p_active: active });
  if (error) redirect(`${listPath}?message=${error.code === "42501" ? "forbidden" : activeRefusal(error.message)}`);
  revalidatePath("/dashboard/stock", "layout");
  redirect(`${listPath}?message=${active ? "activated" : "deactivated"}`);
}
