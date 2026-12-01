import { monitorRoute } from "@/lib/monitoring/collector";
import { getVnpayConfig, readVnpayResult, verifyVnpaySignature, vnpayParams } from "@/lib/payments/vnpay";
import { ipnDecision, ipnPrecheck, ipnSettledAnswer, type IpnAnswer, type IpnPayment } from "@/lib/payments/vnpay-ipn";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * VNPay IPN for service plan payments (GET, server to server): the only place a VNPay payment changes
 * a plan payment. The decisions live in src/lib/payments/vnpay-ipn.ts (unit tested); this route reads
 * the payment, settles it through confirm_merchant_plan_vnpay and logs every call in vnpay_ipn_events.
 */

function adminClient() {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

async function handle(request: Request) {
  const params = vnpayParams(new URL(request.url).searchParams);
  const vnpay = readVnpayResult(params);
  const config = getVnpayConfig();
  const admin = adminClient();
  const signatureValid = Boolean(config && verifyVnpaySignature(params, config.hashSecret));

  const reply = async (answer: IpnAnswer) => {
    if (admin) {
      const logged = Object.fromEntries(Object.entries(params).filter(([key]) => key !== "vnp_SecureHash"));
      // Logging never blocks the reply: VNPay must get an answer even if the insert fails.
      await admin.from("vnpay_ipn_events").insert({
        txn_ref: vnpay.txnRef.slice(0, 100) || null,
        transaction_no: vnpay.transactionNo.slice(0, 20) || null,
        response_code: vnpay.responseCode.slice(0, 4) || null,
        transaction_status: vnpay.transactionStatus.slice(0, 4) || null,
        amount_vnd: vnpay.amountVnd,
        signature_valid: signatureValid,
        result: answer.result,
        rsp_code: answer.rsp,
        params: logged,
      }).then(() => undefined, () => undefined);
    }
    return Response.json({ RspCode: answer.rsp, Message: answer.message }, { headers: { "Cache-Control": "no-store" } });
  };

  const input = {
    configured: Boolean(config && admin),
    signatureValid,
    tmnCodeMatches: Boolean(config && vnpay.tmnCode === config.tmnCode),
    txnRef: vnpay.txnRef,
    amountVnd: vnpay.amountVnd,
    success: vnpay.success,
    responseCode: vnpay.responseCode,
    transactionNo: vnpay.transactionNo,
  };
  const precheck = ipnPrecheck(input);
  if ("answer" in precheck) return reply(precheck.answer);

  // Through a function: the service role has no table grant on merchant_plan_payments (migration 202612010010).
  const { data: rows, error } = await admin!.rpc("vnpay_plan_payment_lookup", { payment_code: precheck.lookup });
  if (error) return reply({ rsp: "99", message: "Unknown error", result: "lookup_failed" });
  const payment = ((rows ?? []) as IpnPayment[])[0] ?? null;
  const decision = ipnDecision(input, payment);
  if ("answer" in decision) return reply(decision.answer);

  const { data: outcome, error: settleError } = await admin!.rpc("confirm_merchant_plan_vnpay", {
    payment_code: precheck.lookup,
    received_amount: vnpay.amountVnd,
    transaction_no: vnpay.transactionNo,
    bank_code: vnpay.bankCode.slice(0, 20) || null,
    card_type: vnpay.cardType.slice(0, 20) || null,
  });
  return reply(settleError ? ipnSettledAnswer(null) : ipnSettledAnswer(outcome));
}

export const GET = monitorRoute("/api/webhooks/vnpay-merchant-plan", "GET", handle);
