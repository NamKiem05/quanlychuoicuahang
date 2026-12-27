"use server";

import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { refundReceiptUrls } from "@/lib/refund-receipt";

export type GuestRefund = { kind: "cancelled" | "partial"; amount: number; recordedAt: string; receiptUrl: string | null; hasReceipt: boolean };

/**
 * The refunds of one order for its customer, with a short link (10 minutes) to each transfer photo
 * (202612270002). guest_refund_receipts() checks the order code and phone as the guest (no session);
 * only then the server, with the service key, signs the files that function named.
 */
export async function loadGuestRefunds(code: string, phone: string): Promise<GuestRefund[]> {
  const cleanCode = String(code ?? "").trim().slice(0, 40);
  const cleanPhone = String(phone ?? "").replace(/[^0-9]/g, "").slice(0, 15);
  if (!cleanCode || cleanPhone.length < 9) return [];
  const { url, publishableKey } = getSupabaseEnv();
  const guest = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await guest.rpc("guest_refund_receipts", { requested_public_code: cleanCode, requested_customer_phone: cleanPhone });
  if (error || !Array.isArray(data)) return [];
  const rows = data as { kind: "cancelled" | "partial"; amount_vnd: number; recorded_at: string; receipt_path: string | null }[];
  let urls = new Map<string, string>();
  try {
    urls = await refundReceiptUrls(createAdminClient(), rows.map((row) => row.receipt_path));
  } catch {
    // Without the service key the refunds still show, without the photo.
  }
  return rows.map((row) => ({
    kind: row.kind, amount: Number(row.amount_vnd), recordedAt: row.recorded_at,
    receiptUrl: row.receipt_path ? urls.get(row.receipt_path) ?? null : null, hasReceipt: Boolean(row.receipt_path),
  }));
}
