"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { refundReceiptUrls } from "@/lib/refund-receipt";

export type GuestRefund = { kind: "cancelled" | "partial"; amount: number; recordedAt: string; receiptUrl: string | null; hasReceipt: boolean };

/**
 * The refunds of one order for its customer, with a short link (10 minutes) to each transfer photo
 * (202612270002). guest_refund_receipts() checks the order code and phone, then the server signs the files
 * that function named. Called with the service key: the per-network limit on wrong pairs (202612290004) must
 * not count the hosting provider's addresses; the proxy limits this action by the visitor's address.
 */
export async function loadGuestRefunds(code: string, phone: string): Promise<GuestRefund[]> {
  const cleanCode = String(code ?? "").trim().slice(0, 40);
  const cleanPhone = String(phone ?? "").replace(/[^0-9]/g, "").slice(0, 15);
  if (!cleanCode || cleanPhone.length < 9) return [];
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("guest_refund_receipts", { requested_public_code: cleanCode, requested_customer_phone: cleanPhone });
  if (error || !Array.isArray(data)) return [];
  const rows = data as { kind: "cancelled" | "partial"; amount_vnd: number; recorded_at: string; receipt_path: string | null }[];
  let urls = new Map<string, string>();
  try {
    urls = await refundReceiptUrls(admin, rows.map((row) => row.receipt_path));
  } catch {
    // The refunds still show, without the photo.
  }
  return rows.map((row) => ({
    kind: row.kind, amount: Number(row.amount_vnd), recordedAt: row.recorded_at,
    receiptUrl: row.receipt_path ? urls.get(row.receipt_path) ?? null : null, hasReceipt: Boolean(row.receipt_path),
  }));
}
