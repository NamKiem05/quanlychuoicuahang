"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { parseMoney, periodQuery, readPeriod } from "@/lib/finance";
import { getFinanceAccess } from "../finance-data";
import { isRefundReceiptPath, refundReceiptBucket } from "@/lib/refund-receipt";

const reportsPath = "/dashboard/finance/reports";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(form: FormData, params: Record<string, string>): never {
  const period = readPeriod({ period: form.get("period"), from: form.get("from"), to: form.get("to") }, new Date());
  redirect(`${reportsPath}?${periodQuery(period)}&${new URLSearchParams(params).toString()}`);
}

/**
 * Records a refund on a completed, paid order (full or partial). Bookkeeping only: the money is
 * returned to the customer outside GrowDesk, and the photo of that transfer is required (202612270002).
 * The request key of the form makes a double submit count once.
 */
export async function recordRefund(form: FormData) {
  const access = await getFinanceAccess();
  if (access.status !== "ok") back(form, { message: "forbidden" });
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const code = String(form.get("order_code") ?? "").trim().toUpperCase().slice(0, 40);
  const amount = parseMoney(String(form.get("amount") ?? ""));
  const reason = String(form.get("reason") ?? "").trim().replace(/\s+/g, " ");
  const key = String(form.get("key") ?? "");
  if (!code) back(form, { message: "refund-code" });
  if (amount === null || amount < 1) back(form, { message: "refund-amount" });
  if (reason.length < 3 || reason.length > 250) back(form, { message: "refund-reason" });
  if (!uuidPattern.test(key)) back(form, { message: "refund-failed" });
  const receipt = String(form.get("refund_receipt") ?? "").trim();
  if (!isRefundReceiptPath(store.id, receipt)) back(form, { message: "refund-receipt" });

  const { data, error } = await supabase.rpc("finance_record_refund", { p_store: store.id, p_order_code: code, p_amount: amount, p_reason: reason, p_key: key, p_receipt: receipt });
  // Refused, or the same request again: the photo uploaded for this attempt is not kept.
  if (error || (data as { duplicate?: boolean } | null)?.duplicate) await supabase.storage.from(refundReceiptBucket).remove([receipt]);
  if (error) {
    const message = error.code === "P0002" ? "refund-not-found"
      : error.message.includes("receipt") ? "refund-receipt"
      : error.message.includes("exceeds") ? "refund-too-much"
      : error.message.includes("not completed") ? "refund-not-completed"
      : error.code === "42501" ? "forbidden" : "refund-failed";
    back(form, { message });
  }
  revalidatePath("/dashboard/finance", "layout");
  back(form, { message: (data as { duplicate?: boolean } | null)?.duplicate ? "refund-duplicate" : "refund-saved", code });
}

/** Posts again the orders of the period whose ledger does not match them. */
export async function repairLedger(form: FormData) {
  const access = await getFinanceAccess();
  if (access.status !== "ok") back(form, { message: "forbidden" });
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const period = readPeriod({ period: form.get("period"), from: form.get("from"), to: form.get("to") }, new Date());
  const { data, error } = await supabase.rpc("finance_reconcile", { p_store: store.id, p_from: period.from, p_to: period.to, p_fix: true });
  if (error) back(form, { message: error.message.includes("range") ? "reconcile-range" : "reconcile-failed" });
  revalidatePath("/dashboard/finance", "layout");
  back(form, { message: "repaired", count: String((data as { fixed?: number } | null)?.fixed ?? 0), check: "1" });
}
