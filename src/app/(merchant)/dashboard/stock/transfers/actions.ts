"use server";
import { revalidatePath } from "next/cache";
import { requireExpectedStore } from "@/lib/active-store";
import { readDocumentLines, stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

/** A refusal to show in the form, or the posted transfer (the dialog then opens its page). */
export type TransferFormState = { error: string | null; saved?: StockSaved };

/**
 * Moves stock between two warehouses of the store at once (migration 202612240003), at the moving average
 * cost of the source. Every line or none: when the source holds less of one ingredient the database refuses
 * the whole transfer. The request key of the page makes a repeated submit return the same transfer.
 */
export async function createTransfer(_previous: TransferFormState, form: FormData): Promise<TransferFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền điều chuyển kho của quán này." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const key = String(form.get("request_key") ?? "");
  if (!uuidPattern.test(key)) return { error: "Phiếu không hợp lệ. Hãy tải lại trang." };
  const from = String(form.get("from_warehouse_id") ?? "");
  const to = String(form.get("to_warehouse_id") ?? "");
  if (!uuidPattern.test(from) || !uuidPattern.test(to)) return { error: "Hãy chọn kho chuyển đi và kho nhận." };
  if (from === to) return { error: "Kho chuyển đi và kho nhận phải khác nhau." };
  const transferredOn = String(form.get("transferred_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transferredOn)) return { error: "Hãy chọn ngày điều chuyển." };
  const note = String(form.get("note") ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
  const lines = readDocumentLines(form.get("lines"), false);
  if ("error" in lines) return { error: lines.error };

  const { data, error } = await supabase.rpc("inventory_create_transfer", {
    p_store: store.id, p_key: key, p_header: { from_warehouse_id: from, to_warehouse_id: to, transferred_on: transferredOn, note }, p_lines: lines.lines,
  });
  if (error || typeof data !== "string") return { error: stockErrorMessage(error, "Chưa ghi được phiếu điều chuyển. Hãy thử lại.") };
  revalidatePath("/dashboard/stock", "layout");
  return { error: null, saved: { id: data, created: true } };
}
