"use server";
import { revalidatePath } from "next/cache";
import { requireExpectedStore } from "@/lib/active-store";
import { isIssueKind, readDocumentLines, stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

/** A refusal to show in the form, or the posted issue (the dialog then opens its page). */
export type IssueFormState = { error: string | null; saved?: StockSaved };

/**
 * Creates and posts an issue at once, at the moving average cost. Every line or none: when one
 * ingredient is short the database refuses the whole issue. The request key of the page makes a
 * repeated submit return the same issue.
 */
export async function createIssue(_previous: IssueFormState, form: FormData): Promise<IssueFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền xuất kho của quán này." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const key = String(form.get("request_key") ?? "");
  if (!uuidPattern.test(key)) return { error: "Phiếu không hợp lệ. Hãy tải lại trang." };
  const kind = form.get("kind");
  if (!isIssueKind(kind)) return { error: "Hãy chọn loại xuất kho." };
  const reason = String(form.get("reason") ?? "").trim().replace(/\s+/g, " ");
  if (reason.length < 3 || reason.length > 250) return { error: "Hãy ghi lý do xuất kho (3–250 ký tự)." };
  const issuedOn = String(form.get("issued_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) return { error: "Hãy chọn ngày xuất." };
  const warehouse = String(form.get("warehouse_id") ?? "");
  if (warehouse && !uuidPattern.test(warehouse)) return { error: "Kho không hợp lệ. Hãy tải lại trang." };
  const lines = readDocumentLines(form.get("lines"), false);
  if ("error" in lines) return { error: lines.error };

  const { data, error } = await supabase.rpc("inventory_create_issue", {
    p_store: store.id, p_key: key, p_header: { kind, reason, issued_on: issuedOn, warehouse_id: warehouse || null }, p_lines: lines.lines,
  });
  if (error || typeof data !== "string") return { error: stockErrorMessage(error, "Chưa ghi được phiếu xuất. Hãy thử lại.") };
  revalidatePath("/dashboard/stock", "layout");
  return { error: null, saved: { id: data, created: true } };
}
