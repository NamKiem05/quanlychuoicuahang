"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { refreshAllStorefronts } from "@/lib/storefront-cache";

/*
 * Reconciliation of plan payments (money received without a plan in force). The database functions
 * check the admin session, the item's state and the amounts again; these actions only read the form.
 */
const path = "/admin/plan-payments";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readNote(formData: FormData) {
  const note = String(formData.get("note") ?? "").trim();
  return note.length >= 3 && note.length <= 1000 ? note : null;
}

function done(message: string): never {
  revalidatePath(path);
  revalidatePath("/admin/subscriptions");
  redirect(`${path}?message=${message}#doi-soat`);
}

/** Paid after the code was cancelled, exact amount: start the plan like a normal payment. */
export async function activatePlanPayment(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "billing.manage");
  refreshAllStorefronts();
  const paymentId = String(formData.get("payment_id") ?? "");
  const note = readNote(formData);
  if (!uuid.test(paymentId) || !note) redirect(`${path}?message=review-invalid#doi-soat`);
  const { error } = await supabase.rpc("admin_activate_plan_payment", { p_payment: paymentId, p_note: note });
  if (error) {
    redirect(`${path}?message=${error.message.includes("amount differs") ? "review-amount-differs-failed"
      : error.message.includes("upgrade quote expired") ? "review-upgrade-expired-failed"
        : error.message.includes("not awaiting review") ? "review-already-done-failed" : "review-failed"}#doi-soat`);
  }
  await recordAdminActivity(supabase, "payment.activate", { type: "payment", id: paymentId }, { note });
  done("review-activated");
}

/** Records that the money was sent back (outside GrowDesk), or that the item needs no action. */
export async function resolvePlanMoney(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "billing.manage");
  refreshAllStorefronts();
  const kind = String(formData.get("kind") ?? "");
  const ref = String(formData.get("ref") ?? "").trim();
  const action = String(formData.get("action") ?? "");
  const note = readNote(formData);
  const rawAmount = String(formData.get("amount") ?? "").replace(/[.\s]/g, "");
  const validRef = kind === "payment" ? uuid.test(ref) : kind === "sepay" ? /^[^\s]{1,120}$/.test(ref) : kind === "vnpay" ? /^\d{1,15}$/.test(ref) : false;
  const amount = action === "refunded" && /^[1-9]\d{0,9}$/.test(rawAmount) && Number(rawAmount) <= 2_147_483_647 ? Number(rawAmount) : null;
  if (!validRef || !note || !["refunded", "dismissed"].includes(action) || (action === "refunded" && amount === null)) {
    redirect(`${path}?message=review-invalid#doi-soat`);
  }
  const { error } = await supabase.rpc("admin_resolve_plan_money", {
    p_kind: kind, p_ref: ref, p_action: action, p_amount: action === "refunded" ? amount : null, p_note: note,
  });
  if (error) {
    redirect(`${path}?message=${error.code === "23505" || error.message.includes("not awaiting review") ? "review-already-done-failed"
      : error.message.includes("exceeds") ? "review-refund-too-large-failed" : "review-failed"}#doi-soat`);
  }
  await recordAdminActivity(supabase, `payment.${action === "refunded" ? "refund" : "dismiss"}`, { type: "payment", id: ref }, { kind, amount_vnd: amount, note });
  done(action === "refunded" ? "review-refunded" : "review-dismissed");
}
