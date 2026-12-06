"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext } from "../data";
import { requireExpectedStore } from "@/lib/active-store";
import { isShiftGatedPage, maxCountedCash, maxOpeningCash, maxSpentCash, parseMoney } from "@/lib/cash-shift";

const shiftPath = "/dashboard/cash-shift";
const back = (message: string): never => redirect(`${shiftPath}?message=${message}`);

/** Database errors of the shift functions (202612060006 and 202612060007), as page messages. */
function failure(error: { code?: string; message?: string }, migration: "base" | "handover") {
  if (error.code === "PGRST202" || error.code === "42P01") return migration === "base" ? "cash-shift-migration" : "cash-shift-migration-handover";
  if (error.code === "42501") return "cash-shift-not-allowed";
  if (error.code === "23505") return "cash-shift-already-open";
  if (error.message?.includes("already closed")) return "cash-shift-already-closed";
  if (error.message?.includes("needs a reason")) return "cash-shift-spent-reason";
  if (error.message?.includes("spending above")) return "cash-shift-spent-too-much";
  if (error.message?.includes("invalid amount")) return "cash-shift-amount-invalid";
  return "cash-shift-failed";
}

/** Opens a shift for the member with the float in the drawer. The database checks the permission. */
export async function openCashShift(form: FormData) {
  const { supabase, store } = await getMerchantContext();
  if (!store) redirect("/dashboard");
  requireExpectedStore(form, store.id);
  const opening = parseMoney(form.get("opening_cash"), maxOpeningCash);
  if (opening === null) back("cash-shift-amount-invalid");
  const { error } = await supabase.rpc("store_open_cash_shift", { p_store: store.id, p_opening_cash: opening });
  if (error) back(failure(error, "base"));
  revalidatePath(shiftPath);
  // Opened from the "Bạn cần mở ca trước" dialog of an order board: back to that board (known pages only).
  const next = String(form.get("next") ?? "");
  if (isShiftGatedPage(next)) redirect(`${next}?message=cash-shift-opened`);
  back("cash-shift-opened");
}

/**
 * Closes the member's own open shift: cash counted, cash spent with its reason, cash kept for the next
 * shift. The database computes the expected cash and refuses inconsistent amounts.
 */
export async function closeCashShift(form: FormData) {
  const { supabase, store } = await getMerchantContext();
  if (!store) redirect("/dashboard");
  requireExpectedStore(form, store.id);
  const shiftId = String(form.get("shift_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shiftId)) back("cash-shift-failed");
  const counted = parseMoney(form.get("counted_cash"), maxCountedCash);
  const spentText = String(form.get("spent_cash") ?? "").trim();
  const spent = spentText === "" ? 0 : parseMoney(spentText, maxSpentCash);
  // Every shift hands all its cash to the owner at closing (decided 2026-12-06): nothing is kept.
  const kept = 0;
  if (counted === null || spent === null) back("cash-shift-amount-invalid");
  const spentNote = String(form.get("spent_note") ?? "").trim().slice(0, 200);
  if (spent! > 0 && !spentNote) back("cash-shift-spent-reason");
  const note = String(form.get("note") ?? "").trim().slice(0, 500);
  // A count that does not match the expected cash needs a reason. The expected cash is read again from
  // the database (the closing function computes it once more and stores that value).
  const { data: summary, error: summaryError } = await supabase.rpc("store_cash_shift_summary", { p_shift: shiftId });
  if (summaryError || !summary) back(summaryError ? failure(summaryError, "base") : "cash-shift-failed");
  const expected = Number((summary as { expected_cash_vnd: number }).expected_cash_vnd) - spent!;
  if (counted !== expected && !note) back("cash-shift-gap-reason");
  const { error } = await supabase.rpc("store_close_cash_shift", {
    p_shift: shiftId, p_counted_cash: counted, p_spent_cash: spent, p_spent_note: spentNote, p_kept_cash: kept, p_note: note,
  });
  if (error) back(failure(error, "handover"));
  revalidatePath(shiftPath);
  redirect(`${shiftPath}?message=cash-shift-closed&shift=${shiftId}`);
}
