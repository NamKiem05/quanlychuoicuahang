import { redirect } from "next/navigation";
import { getBankByCode } from "@viet-qr/core";
import { createClient } from "@/lib/supabase/server";
import { allPlanFeatures, isPlanFeature, type PlanFeature } from "@/lib/merchant-plans";
import { getVnpayConfig } from "@/lib/payments/vnpay";

type BillingClient = Awaited<ReturnType<typeof createClient>>;

export function getPlatformBankAccount() {
  const bankCode = process.env.MERCHANT_PLAN_BANK_CODE?.trim().toUpperCase();
  const accountNumber = process.env.MERCHANT_PLAN_ACCOUNT_NUMBER?.trim();
  const accountName = process.env.MERCHANT_PLAN_ACCOUNT_NAME?.trim();
  if (!bankCode || !accountNumber || !/^\d{6,30}$/.test(accountNumber) || !accountName) return null;
  const bank = getBankByCode(bankCode);
  if (!bank) return null;
  return { bank_code: bank.code, bank_name: bank.fullName, account_number: accountNumber, account_name: accountName };
}

export function getMerchantPlanWebhookSecret() {
  const secret = process.env.MERCHANT_PLAN_SEPAY_API_KEY?.trim();
  return secret && secret.length >= 32 && /^\S+$/.test(secret) && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ? secret : null;
}

export async function getMerchantPlanPaymentAvailability(client: BillingClient) {
  const { data, error } = await client.from("platform_payment_settings").select("sepay_enabled").eq("id", true).maybeSingle();
  if (error) {
    // Keep existing installations working until the optional switch is installed.
    if (["42P01", "PGRST205"].includes(error.code)) return { enabled: true, migrationMissing: true, error: false };
    return { enabled: false, migrationMissing: false, error: true };
  }
  return { enabled: data?.sepay_enabled === true, migrationMissing: false, error: !data };
}

/**
 * Which payment methods can take a new plan payment: SePay bank transfer (switch, bank account and
 * webhook key) and VNPay (switch from migration 202612010009, merchant keys and the service role the
 * IPN route needs). Before that migration the VNPay switch does not exist and VNPay stays off.
 */
export async function merchantPlanPaymentMethods(client: BillingClient) {
  const [availability, vnpaySwitch] = await Promise.all([
    getMerchantPlanPaymentAvailability(client),
    client.from("platform_payment_settings").select("vnpay_enabled").eq("id", true).maybeSingle(),
  ]);
  const sepay = availability.enabled && Boolean(getPlatformBankAccount() && getMerchantPlanWebhookSecret());
  const vnpay = !vnpaySwitch.error && vnpaySwitch.data?.vnpay_enabled === true
    && Boolean(getVnpayConfig() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  return { sepay, vnpay, availability };
}

export type MerchantPlanStatus = {
  current_plan: string | null;
  /** End of the plan in force now. */
  current_until: string | null;
  /** End of all paid time, including a next period bought in advance. */
  access_until: string | null;
  /** A plan bought for the next period (e.g. a cheaper plan at renewal) and when it starts. */
  next_plan: string | null;
  next_from: string | null;
};

/** Plan status of the signed-in account (my_merchant_plan_status, migration 202611300007). */
export async function getMerchantPlanStatus(client: BillingClient) {
  const { data, error } = await client.rpc("my_merchant_plan_status");
  const row = (Array.isArray(data) ? data[0] : data) as MerchantPlanStatus | undefined;
  return { status: row ?? null, error };
}

/** Trial state of the signed-in account (migration 202611300008); null before that migration. */
export async function getMerchantTrial(client: BillingClient) {
  const { data, error } = await client.rpc("my_merchant_trial");
  const row = (Array.isArray(data) ? data[0] : data) as { available: boolean; trial_plan: string | null; trial_until: string | null } | undefined;
  return error ? null : row ?? null;
}

export type StorePlanUsage = {
  plan_code: string;
  product_limit: number | null; product_count: number;
  staff_limit: number | null; staff_count: number;
  monthly_order_limit: number | null; monthly_order_count: number;
};

/** Usage against the current plan's limits; null when the store has no limits (or before the migration). */
export async function getStorePlanUsage(client: BillingClient, storeId: string) {
  const { data, error } = await client.rpc("store_plan_usage", { target_store: storeId });
  const row = (Array.isArray(data) ? data[0] : data) as StorePlanUsage | undefined;
  return error || !row ? null : row;
}

/**
 * Paid features the store may use, from its current plan. Before migration 202611300007 the
 * function is missing: fall back to the old all-or-nothing premium check.
 */
export async function getStorePlanFeatures(client: BillingClient, storeId: string): Promise<PlanFeature[]> {
  const { data, error } = await client.rpc("store_plan_features", { target_store: storeId });
  if (!error) return ((data ?? []) as unknown[]).filter(isPlanFeature);
  if (error.code !== "PGRST202") return [];
  const premium = await client.rpc("has_merchant_premium", { target_store: storeId });
  // Older deployments have only legacy stores until the billing migration is installed.
  return premium.data === true || premium.error?.code === "PGRST202" ? [...allPlanFeatures] : [];
}

/** Server pages and actions: send the merchant to the plan page when the plan lacks the feature. */
export async function requireMerchantFeature(client: BillingClient, storeId: string, feature: PlanFeature) {
  if (!(await getStorePlanFeatures(client, storeId)).includes(feature)) {
    redirect(`/merchant-plan?message=feature-required&feature=${feature}`);
  }
}
