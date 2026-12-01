/*
 * Decisions of the VNPay IPN for plan payments, without I/O so every case can be unit tested
 * (tests/vnpay.test.mjs). The route reads the payment, calls ipnDecision(), and only when the answer
 * is "settle" calls confirm_merchant_plan_vnpay; ipnSettledAnswer() maps that function's result.
 *
 * RspCode: 00 handled and 02 already confirmed stop VNPay; 01, 04, 97 and 99 make it retry.
 */

export type IpnAnswer = { rsp: "00" | "01" | "02" | "04" | "97" | "99"; message: string; result: string };

const answers = {
  handled: (result: string): IpnAnswer => ({ rsp: "00", message: "Confirm Success", result }),
  confirmed: (result: string): IpnAnswer => ({ rsp: "02", message: "Order already confirmed", result }),
  notFound: (result = "unknown_code"): IpnAnswer => ({ rsp: "01", message: "Order not found", result }),
  amount: (result = "amount_mismatch"): IpnAnswer => ({ rsp: "04", message: "Invalid amount", result }),
  signature: (): IpnAnswer => ({ rsp: "97", message: "Invalid signature", result: "invalid_signature" }),
  error: (result: string): IpnAnswer => ({ rsp: "99", message: "Unknown error", result }),
};

/** The plan payment code inside vnp_TxnRef: "GGP…" plus an optional "T…" attempt suffix. */
export function planPaymentCodeFromTxnRef(txnRef: string) {
  return /^(GGP[A-F0-9]{16})(?:T[A-Z0-9]{1,12})?$/.exec(txnRef)?.[1] ?? null;
}

export type IpnInput = {
  configured: boolean;
  signatureValid: boolean;
  tmnCodeMatches: boolean;
  txnRef: string;
  amountVnd: number | null;
  success: boolean;
  responseCode: string;
  transactionNo: string;
};

export type IpnPayment = {
  status: string;
  amount_vnd: number;
  upgrade_amount_vnd: number | null;
  vnpay_transaction_no: string | null;
};

/**
 * Before looking up the payment: "lookup" with the payment code, or a final answer.
 * After the lookup (payment given, or null when not found): "settle" or a final answer.
 */
export function ipnPrecheck(input: IpnInput): { answer: IpnAnswer } | { lookup: string } {
  if (!input.configured) return { answer: answers.error("not_configured") };
  if (!input.signatureValid || !input.tmnCodeMatches) return { answer: answers.signature() };
  const code = planPaymentCodeFromTxnRef(input.txnRef);
  if (!code) return { answer: answers.notFound() };
  if (input.amountVnd === null || input.amountVnd <= 0 || input.amountVnd > 2_147_483_647) return { answer: answers.amount() };
  return { lookup: code };
}

export function ipnDecision(input: IpnInput, payment: IpnPayment | null): { answer: IpnAnswer } | { settle: true } {
  if (!payment) return { answer: answers.notFound() };
  const confirmed = payment.status === "approved" || payment.status === "needs_review";
  if (!input.success) {
    // Failed or cancelled at VNPay: nothing changes, the payment stays open for another try.
    return { answer: confirmed ? answers.confirmed("already_paid") : answers.handled(`failed_${input.responseCode || "unknown"}`) };
  }
  if (confirmed) {
    // A second successful payment for one already settled means money taken twice: refund by hand.
    return { answer: answers.confirmed(payment.vnpay_transaction_no === input.transactionNo ? "already_paid" : "paid_twice_needs_refund") };
  }
  // A cancelled payment accepts any amount and goes to review; otherwise the amount must match.
  if (payment.status !== "cancelled" && input.amountVnd !== (payment.upgrade_amount_vnd ?? payment.amount_vnd)) {
    return { answer: answers.amount() };
  }
  if (!/^\d{1,15}$/.test(input.transactionNo)) return { answer: answers.error("invalid_transaction_no") };
  return { settle: true };
}

/** Answer for the result of confirm_merchant_plan_vnpay. */
export function ipnSettledAnswer(outcome: unknown): IpnAnswer {
  switch (outcome) {
    case "activated":
    case "upgrade_paid_after_expiry":
    case "cancelled_payment_needs_review":
      return answers.handled(outcome);
    case "already_paid":
    case "duplicate_transaction":
      return answers.confirmed(outcome);
    case "unknown_code":
      return answers.notFound();
    case "amount_mismatch":
      return answers.amount();
    default:
      return answers.error("settle_failed");
  }
}
