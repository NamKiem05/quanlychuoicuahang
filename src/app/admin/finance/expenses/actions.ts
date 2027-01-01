"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { platformReceiptBucket, validatePlatformExpense } from "@/lib/platform-finance";

/*
 * Expenses of the platform. The database functions check the permission, the live session and every
 * rule again. Amounts are left out of the staff activity log, which more roles can read.
 */
const listPath = "/admin/finance/expenses";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export type ExpenseState = { error: string | null; saved?: boolean };

export async function savePlatformExpense(_previous: ExpenseState, form: FormData): Promise<ExpenseState> {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "finance.manage");
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const id = text("id"), recurring = text("recurring_id"), month = text("recurring_month"), request = text("request_id");
  if ((id && !uuid.test(id)) || (!id && !uuid.test(request)) || (recurring && (!uuid.test(recurring) || !monthPattern.test(month)))) return { error: "Biểu mẫu không hợp lệ. Hãy tải lại trang." };
  const checked = validatePlatformExpense({ title: form.get("title"), amount: form.get("amount"), category: form.get("category"), spentOn: form.get("spent_on"), note: form.get("note") }, new Date());
  if ("error" in checked) return { error: checked.error };
  const receipt = text("receipt_path") || null;
  const { expense } = checked;

  const { data, error } = await supabase.rpc("platform_finance_save_expense", {
    p_id: id || null, p_request: id ? null : request, p_title: expense.title, p_category: expense.category, p_amount: expense.amount,
    p_spent_on: expense.spentOn, p_note: expense.note, p_receipt: receipt,
    p_repeat: !id && !recurring && form.get("repeat") === "1", p_recurring: recurring || null, p_month: recurring ? month : null,
  });
  if (error) {
    // The file uploaded for this attempt is no longer needed.
    if (receipt && form.get("receipt_uploaded") === "1") await supabase.storage.from(platformReceiptBucket).remove([receipt]);
    if (error.code === "23505") return { error: "Tháng này của khoản chi đã được ghi rồi." };
    if (error.code === "P0002") return { error: "Khoản chi này không còn nữa. Hãy tải lại trang." };
    if (error.message.includes("voided")) return { error: "Khoản chi đã hủy nên không sửa được." };
    if (error.message.includes("receipt")) return { error: "Hóa đơn chưa tải lên được. Hãy chọn lại tệp." };
    return { error: "Chưa lưu được khoản chi. Hãy thử lại." };
  }
  await recordAdminActivity(supabase, id ? "finance.expense_update" : "finance.expense_create", { type: "expense", id: String(data), label: expense.title });
  revalidatePath("/admin/finance", "layout");
  return { error: null, saved: true };
}

export async function voidPlatformExpense(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "finance.manage");
  const id = String(form.get("id") ?? ""), reason = String(form.get("reason") ?? "").trim();
  if (!uuid.test(id) || reason.length < 3 || reason.length > 300) redirect(backTo(form, "void-invalid"));
  const { error } = await supabase.rpc("platform_finance_void_expense", { p_id: id, p_reason: reason });
  if (error) redirect(backTo(form, "failed"));
  await recordAdminActivity(supabase, "finance.expense_void", { type: "expense", id, label: String(form.get("title") ?? "") }, { reason });
  revalidatePath("/admin/finance", "layout");
  redirect(backTo(form, "voided"));
}

/** Skips one waiting month, or stops the monthly item (no month sent). */
export async function changeRecurringExpense(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "finance.manage");
  const id = String(form.get("id") ?? ""), month = String(form.get("month") ?? "");
  if (!uuid.test(id) || (month && !monthPattern.test(month))) redirect(backTo(form, "failed"));
  const { error } = month
    ? await supabase.rpc("platform_finance_skip_recurring", { p_id: id, p_month: month })
    : await supabase.rpc("platform_finance_stop_recurring", { p_id: id });
  if (error) redirect(backTo(form, "failed"));
  await recordAdminActivity(supabase, month ? "finance.recurring_skip" : "finance.recurring_stop", { type: "expense", id, label: String(form.get("title") ?? "") }, month ? { month: month.slice(0, 7) } : undefined);
  revalidatePath("/admin/finance", "layout");
  redirect(backTo(form, month ? "skipped" : "stopped"));
}

/** The list with the filters it was on (only that page), and a message. */
function backTo(form: FormData, message: string) {
  const url = new URL(String(form.get("back") ?? ""), "https://growdesk.invalid");
  const params = url.origin === "https://growdesk.invalid" && url.pathname === listPath ? url.searchParams : new URLSearchParams();
  params.set("message", message);
  return `${listPath}?${params}`;
}
