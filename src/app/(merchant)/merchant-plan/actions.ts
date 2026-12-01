"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { merchantPlanPaymentMethods } from "@/lib/merchant-billing";
import { isPlanCode } from "@/lib/merchant-plans";
import { randomUUID } from "node:crypto";
import {
  buildVnpayPaymentUrl, buildVnpayQueryBody, getVnpayConfig, readVnpayQueryResult, verifyVnpayQueryResponse, vnpayTxnRefCreatedAt,
} from "@/lib/payments/vnpay";
import { ipnDecision, ipnSettledAnswer, planPaymentCodeFromTxnRef, type IpnAnswer, type IpnPayment } from "@/lib/payments/vnpay-ipn";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMerchantContext } from "@/app/(merchant)/dashboard/data";

export async function requestMerchantPlan(formData: FormData) {
  const { supabase } = await getMerchantContext();
  // The database checks the plan is in the catalog and on sale, and sets the price itself.
  const plan = formData.get("plan");
  if (!isPlanCode(plan)) redirect("/merchant-plan?message=invalid-plan");
  const methods = await merchantPlanPaymentMethods(supabase);
  if (!methods.sepay && !methods.vnpay) redirect("/merchant-plan?message=unavailable");

  const { error } = await supabase.rpc("request_merchant_plan", { requested_plan: plan });
  if (error) redirect(error.message.includes("invalid_plan") ? "/merchant-plan?message=invalid-plan" : "/merchant-plan?message=request-failed");
  revalidatePath("/merchant-plan");
  redirect("/merchant-plan");
}

export async function cancelMerchantPlanPayment(paymentCode: string) {
  const { supabase } = await getMerchantContext();
  const { data, error } = await supabase.rpc("cancel_merchant_plan_payment", { payment_code: paymentCode });
  if (error) redirect("/merchant-plan?message=cancel-failed");
  revalidatePath("/merchant-plan");
  redirect(data ? "/merchant-plan?message=payment-cancelled" : "/merchant-plan?message=payment-changed");
}

/** Origin for the VNPay return URL: NEXT_PUBLIC_APP_URL, otherwise the host of this request. */
function appOrigin(requestHeaders: Headers) {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall back to the request host below.
    }
  }
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0].trim() || "https";
  return host ? `${protocol}://${host}` : null;
}

/**
 * Sends the merchant to VNPay for their own pending plan payment. The amount comes from the database;
 * each attempt gets its own vnp_TxnRef (payment code + "T" + time) because VNPay refuses a reference
 * reused on the same day. Only the IPN route marks the payment as paid.
 */
export async function payMerchantPlanWithVnpay(formData: FormData) {
  const { supabase, userId } = await getMerchantContext();
  const paymentCode = String(formData.get("payment_code") ?? "");
  if (!/^GGP[A-F0-9]{16}$/.test(paymentCode)) redirect("/merchant-plan?message=payment-changed");
  const config = getVnpayConfig();
  const methods = await merchantPlanPaymentMethods(supabase);
  if (!config || !methods.vnpay) redirect("/merchant-plan?message=vnpay-unavailable");

  const { data: payment, error } = await supabase.from("merchant_plan_payments")
    .select("transfer_code, amount_vnd, upgrade_amount_vnd, upgrade_expires_at")
    .eq("user_id", userId).eq("transfer_code", paymentCode).eq("status", "pending").maybeSingle();
  if (error) redirect("/merchant-plan?message=vnpay-failed");
  if (!payment) redirect("/merchant-plan?message=payment-changed");

  const now = new Date();
  // An upgrade quote is only valid until upgrade_expires_at; the VNPay session must end before it.
  const quoteEnds = payment.upgrade_expires_at ? new Date(payment.upgrade_expires_at) : null;
  if (quoteEnds && quoteEnds.getTime() - now.getTime() < 2 * 60_000) redirect("/merchant-plan?message=quote-expiring");
  const expiresAt = new Date(Math.min(now.getTime() + 15 * 60_000, quoteEnds?.getTime() ?? Number.POSITIVE_INFINITY));

  const requestHeaders = await headers();
  const origin = appOrigin(requestHeaders);
  if (!origin) redirect("/merchant-plan?message=vnpay-failed");
  let paymentUrl: string;
  try {
    paymentUrl = buildVnpayPaymentUrl(config, {
      txnRef: `${payment.transfer_code}T${now.getTime().toString(36).toUpperCase()}`,
      amountVnd: payment.upgrade_amount_vnd ?? payment.amount_vnd,
      orderInfo: `Thanh toan goi dich vu ${payment.transfer_code}`,
      ipAddr: (requestHeaders.get("x-forwarded-for") ?? requestHeaders.get("x-real-ip") ?? "").split(",")[0].trim(),
      returnUrl: `${origin}/merchant-plan/vnpay`,
      createdAt: now,
      expiresAt,
    });
  } catch {
    redirect("/merchant-plan?message=vnpay-failed");
  }
  redirect(paymentUrl);
}

export type VnpayCheckResult = { state: "approved" | "waiting" | "not_paid" | "error"; message: string };

/**
 * "Kiểm tra với VNPay": asks VNPay itself (querydr, server to server, signed answer) about one attempt
 * of the merchant's own plan payment, and settles it like the IPN would. For when the IPN has not
 * arrived — always the case on localhost, which VNPay cannot reach. The browser only sends the
 * reference; the outcome comes from VNPay's signed answer and the database.
 */
export async function checkVnpayPlanPayment(txnRef: string): Promise<VnpayCheckResult> {
  const { supabase, userId } = await getMerchantContext();
  const reference = String(txnRef ?? "");
  const paymentCode = planPaymentCodeFromTxnRef(reference);
  const attemptAt = vnpayTxnRefCreatedAt(reference);
  if (!paymentCode || !attemptAt) return { state: "error", message: "Mã giao dịch không hợp lệ." };

  const own = await supabase.from("merchant_plan_payments").select("status")
    .eq("user_id", userId).eq("transfer_code", paymentCode).maybeSingle();
  if (own.error || !own.data) return { state: "error", message: "Không tìm thấy khoản thanh toán của bạn." };
  if (own.data.status === "approved") return { state: "approved", message: "Gói đã được kích hoạt." };
  if (own.data.status === "needs_review") return { state: "approved", message: "Đã nhận thanh toán, đang chờ quản trị viên kiểm tra." };

  const config = getVnpayConfig();
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { state: "error", message: "Máy chủ chưa cấu hình để kiểm tra giao dịch." };
  }
  if (!config) return { state: "error", message: "VNPay chưa được cấu hình trên máy chủ." };

  const log = async (answer: IpnAnswer, signatureValid: boolean, body: Record<string, unknown>, amountVnd: number | null) => {
    const params = Object.fromEntries(Object.entries(body).filter(([key]) => key.startsWith("vnp_") && key !== "vnp_SecureHash")
      .map(([key, value]) => [key, String(value).slice(0, 255)]));
    await admin.from("vnpay_ipn_events").insert({
      txn_ref: reference.slice(0, 100), transaction_no: String(body.vnp_TransactionNo ?? "").slice(0, 20) || null,
      response_code: String(body.vnp_ResponseCode ?? "").slice(0, 4) || null,
      transaction_status: String(body.vnp_TransactionStatus ?? "").slice(0, 4) || null,
      amount_vnd: amountVnd, signature_valid: signatureValid, result: `querydr_${answer.result}`.slice(0, 60), rsp_code: answer.rsp, params,
    }).then(() => undefined, () => undefined);
  };

  let body: Record<string, unknown>;
  try {
    const response = await fetch(config.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildVnpayQueryBody(config, {
        txnRef: reference, transactionDate: attemptAt, orderInfo: `Kiem tra giao dich ${paymentCode}`,
        ipAddr: "127.0.0.1", requestId: randomUUID().replace(/-/g, ""), createdAt: new Date(),
      })),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    const decoded: unknown = await response.json();
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error("vnpay_query_invalid_body");
    body = decoded as Record<string, unknown>;
  } catch {
    return { state: "error", message: "Chưa kết nối được tới VNPay. Vui lòng thử lại sau ít phút." };
  }

  const result = readVnpayQueryResult(body);
  if (!("vnp_SecureHash" in body)) {
    // VNPay refused the query itself (unsigned error answer), e.g. the query API is not open for this merchant.
    await log({ rsp: "99", message: "Unknown error", result: `query_refused_${result.responseCode}` }, false, body, null);
    return { state: "error", message: `VNPay chưa trả lời tra cứu (mã ${result.responseCode || "?"}: ${result.message || "không rõ"}). Gói sẽ kích hoạt khi VNPay gửi xác nhận (IPN).` };
  }
  if (!verifyVnpayQueryResponse(body, config.hashSecret) || result.tmnCode !== config.tmnCode || result.txnRef !== reference) {
    await log({ rsp: "97", message: "Invalid signature", result: "invalid_signature" }, false, body, result.amountVnd);
    return { state: "error", message: "Chưa xác minh được phản hồi từ VNPay. Gói sẽ kích hoạt khi VNPay gửi xác nhận." };
  }
  if (!result.paid) {
    await log({ rsp: "00", message: "Confirm Success", result: `not_paid_${result.responseCode}_${result.transactionStatus}` }, true, body, result.amountVnd);
    // 01: still in progress at VNPay; anything else: not paid.
    return result.responseCode === "00" && result.transactionStatus === "01"
      ? { state: "waiting", message: "VNPay đang xử lý giao dịch. Vui lòng kiểm tra lại sau ít phút." }
      : { state: "not_paid", message: "VNPay chưa ghi nhận thanh toán cho giao dịch này." };
  }

  const lookup = await admin.rpc("vnpay_plan_payment_lookup", { payment_code: paymentCode });
  if (lookup.error) return { state: "error", message: "Chưa kiểm tra được khoản thanh toán. Vui lòng thử lại." };
  const input = {
    configured: true, signatureValid: true, tmnCodeMatches: true, txnRef: reference, amountVnd: result.amountVnd,
    success: true, responseCode: "00", transactionNo: result.transactionNo,
  };
  const decision = ipnDecision(input, ((lookup.data ?? []) as IpnPayment[])[0] ?? null);
  let answer: IpnAnswer;
  if ("answer" in decision) {
    answer = decision.answer;
  } else {
    const settled = await admin.rpc("confirm_merchant_plan_vnpay", {
      payment_code: paymentCode, received_amount: result.amountVnd, transaction_no: result.transactionNo,
      bank_code: result.bankCode.slice(0, 20) || null, card_type: null,
    });
    answer = ipnSettledAnswer(settled.error ? null : settled.data);
  }
  await log(answer, true, body, result.amountVnd);
  revalidatePath("/merchant-plan");
  if (answer.rsp === "00" || answer.rsp === "02") return { state: "approved", message: "Đã xác nhận thanh toán với VNPay." };
  return { state: "error", message: answer.rsp === "04" ? "Số tiền VNPay ghi nhận không khớp. Vui lòng liên hệ hỗ trợ." : "Chưa xác nhận được thanh toán. Vui lòng thử lại." };
}
