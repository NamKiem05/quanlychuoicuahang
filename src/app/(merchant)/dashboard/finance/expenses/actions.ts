"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { financeReceiptBucket as receiptBucket, validateExpense } from "@/lib/finance";
import { getFinanceAccess } from "../finance-data";


const listPath = "/dashboard/finance/expenses";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ExpenseFormState = { error: string | null; saved?: boolean };

/**
 * Adds or edits an expense of the active store (owner, finance plan). Returns an error to show; on
 * success it redirects to the list, or (the add dialog, stay=1) refreshes the list and returns saved.
 */
export async function saveExpense(_previous: ExpenseFormState, form: FormData): Promise<ExpenseFormState> {
  const access = await getFinanceAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý lợi nhuận." : "Chỉ chủ quán được ghi chi phí." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const id = String(form.get("id") ?? "");
  if (id && !uuidPattern.test(id)) return { error: "Không tìm thấy khoản chi." };
  const checked = validateExpense({
    title: form.get("title"), amount: form.get("amount"), category: form.get("category"),
    spentOn: form.get("spent_on"), note: form.get("note"),
  }, new Date());
  if ("error" in checked) return { error: checked.error };
  const receipt = String(form.get("receipt_path") ?? "").trim() || null;
  const uploaded = form.get("receipt_uploaded") === "1" ? receipt : null;

  const { data, error } = await supabase.rpc("finance_save_expense", {
    p_store: store.id, p_id: id || null, p_title: checked.expense.title, p_amount: checked.expense.amount,
    p_category: checked.expense.category, p_spent_on: checked.expense.spentOn, p_note: checked.expense.note, p_receipt_path: receipt,
  });
  if (error) {
    // The file uploaded for this attempt is no longer needed.
    if (uploaded) await supabase.storage.from(receiptBucket).remove([uploaded]);
    if (error.code === "P0002") return { error: "Khoản chi này không còn nữa." };
    if (error.code === "42501") return { error: "Bạn không có quyền ghi chi phí của quán này." };
    if (error.code === "PGRST202") return { error: "Cần chạy migration 202612230001_finance_ledger.sql trước." };
    return { error: error.message.includes("receipt") ? "Ảnh hóa đơn chưa tải lên được. Hãy chọn lại ảnh." : "Chưa lưu được khoản chi. Hãy thử lại." };
  }
  const oldReceipt = (data as { old_receipt?: string | null } | null)?.old_receipt;
  if (oldReceipt) await supabase.storage.from(receiptBucket).remove([oldReceipt]);
  revalidatePath(listPath);
  if (form.get("stay") === "1") return { error: null, saved: true };
  redirect(`${listPath}?message=${id ? "updated" : "saved"}`);
}

export async function deleteExpense(form: FormData) {
  const access = await getFinanceAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  const done = (message: string): never => redirect(backTo(form.get("back"), message));
  if (!uuidPattern.test(id)) done("delete-failed");
  const { data, error } = await supabase.rpc("finance_delete_expense", { p_store: store.id, p_id: id });
  if (error) done("delete-failed");
  if (typeof data === "string" && data) await supabase.storage.from(receiptBucket).remove([data]);
  revalidatePath(listPath);
  done("deleted");
}

/** The expense list with the filters the owner was on (only that page), and a message. */
function backTo(back: FormDataEntryValue | null, message: string) {
  const url = new URL(String(back ?? ""), "https://growdesk.invalid");
  const params = url.origin === "https://growdesk.invalid" && url.pathname === listPath ? url.searchParams : new URLSearchParams();
  params.set("message", message);
  return `${listPath}?${params.toString()}`;
}
