"use server";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { stockErrorMessage } from "@/lib/inventory";
import type { StockSaved } from "../stock-dialog";
import { getStockAccess, uuidPattern } from "../stock-data";

const listPath = "/dashboard/stock/suppliers";
export type SupplierFormState = { error: string | null; saved?: StockSaved };

/** Adds or edits a supplier of the active store. */
export async function saveSupplier(_previous: SupplierFormState, form: FormData): Promise<SupplierFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền sửa nhà cung cấp của quán này." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (id && !uuidPattern.test(id)) return { error: "Không tìm thấy nhà cung cấp." };
  const text = (key: string, max: number) => String(form.get(key) ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const name = text("name", 120);
  if (name.length < 2) return { error: "Tên nhà cung cấp cần ít nhất 2 ký tự." };
  const phone = text("phone", 20);
  if (phone && !/^[0-9+() .-]{6,20}$/.test(phone)) return { error: "Số điện thoại không hợp lệ." };
  const { data, error } = await supabase.rpc("inventory_save_supplier", {
    p_store: store.id, p_id: id || null,
    p_data: { name, phone, address: text("address", 250), contact_name: text("contact_name", 80), note: String(form.get("note") ?? "").trim().slice(0, 500) },
  });
  if (error || typeof data !== "string") return { error: error?.code === "23505" ? "Đã có nhà cung cấp cùng tên." : stockErrorMessage(error, "Chưa lưu được nhà cung cấp. Hãy thử lại.") };
  revalidatePath(listPath, "layout");
  // The page the dialog sits on comes back with this response, so the closed dialog shows saved values.
  refresh();
  return { error: null, saved: { id: data, created: !id } };
}

export async function setSupplierActive(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const active = form.get("active") === "1";
  const { error } = await supabase.rpc("inventory_set_supplier_active", { p_store: store.id, p_id: id, p_active: active });
  revalidatePath(listPath);
  redirect(`${listPath}/${id}?message=${error ? "failed" : active ? "activated" : "deactivated"}`);
}
