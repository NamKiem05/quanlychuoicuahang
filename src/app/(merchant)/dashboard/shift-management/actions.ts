"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext } from "../data";
import { requireExpectedStore } from "@/lib/active-store";
import { maxCountedCash, maxSpentCash, parseMoney } from "@/lib/cash-shift";

const pagePath = "/dashboard/shift-management";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Back to the page with a message, keeping the history filters the owner was looking at. */
function back(form: FormData, message: string): never {
  const params = new URLSearchParams({ message });
  for (const key of ["from", "to", "staff", "only"]) {
    const value = String(form.get(`filter_${key}`) ?? "");
    if (value) params.set(key, value);
  }
  redirect(`${pagePath}?${params}`);
}

/** Database errors of the owner functions (202612060009), as page messages. */
function failure(error: { code?: string; message?: string }) {
  if (error.code === "PGRST202" || error.code === "42703") return "shift-manage-migration";
  if (error.code === "P0002") return "shift-manage-not-found";
  if (error.message?.includes("already closed")) return "shift-manage-already-closed";
  if (error.message?.includes("already received")) return "shift-manage-already-received";
  if (error.message?.includes("needs a reason")) return "shift-manage-reason";
  if (error.message?.includes("spending above")) return "shift-manage-spent-too-much";
  if (error.message?.includes("invalid amount")) return "shift-manage-amount-invalid";
  return "shift-manage-failed";
}

/** The store of the session and its owner only; the database checks ownership again. */
async function ownerContext(form: FormData) {
  const { supabase, store, membership } = await getMerchantContext();
  if (!store) redirect("/dashboard");
  requireExpectedStore(form, store.id);
  if (membership?.role !== "owner") back(form, "shift-manage-owner-required");
  return { supabase };
}

/** Closes a member's open shift on their behalf: cash counted by the owner, spending, reason. */
export async function ownerCloseShift(form: FormData) {
  const { supabase } = await ownerContext(form);
  const shiftId = String(form.get("shift_id") ?? "");
  if (!uuidPattern.test(shiftId)) back(form, "shift-manage-failed");
  const counted = parseMoney(form.get("counted_cash"), maxCountedCash);
  const spentText = String(form.get("spent_cash") ?? "").trim();
  const spent = spentText === "" ? 0 : parseMoney(spentText, maxSpentCash);
  if (counted === null || spent === null) back(form, "shift-manage-amount-invalid");
  const spentNote = String(form.get("spent_note") ?? "").trim().slice(0, 200);
  const note = String(form.get("note") ?? "").trim().slice(0, 500);
  if (!note || (spent! > 0 && !spentNote)) back(form, "shift-manage-reason");
  const { error } = await supabase.rpc("store_owner_close_cash_shift", {
    p_shift: shiftId, p_counted_cash: counted, p_spent_cash: spent, p_spent_note: spentNote, p_note: note,
  });
  if (error) back(form, failure(error));
  revalidatePath(pagePath);
  back(form, "shift-manage-closed");
}

/** Confirms the owner received the cash a closed shift handed over. */
export async function receiveShiftCash(form: FormData) {
  const { supabase } = await ownerContext(form);
  const shiftId = String(form.get("shift_id") ?? "");
  if (!uuidPattern.test(shiftId)) back(form, "shift-manage-failed");
  const { error } = await supabase.rpc("store_receive_cash_shift", { p_shift: shiftId });
  if (error) back(form, failure(error));
  revalidatePath(pagePath);
  back(form, "shift-manage-received");
}
