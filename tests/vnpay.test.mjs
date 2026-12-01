// Unit tests for src/lib/payments/vnpay.ts (Node strips the TS types). Run: npm run test:unit
// Expected signatures are built here by hand from the documented rules, not with the library itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  buildVnpayPaymentUrl, getVnpayConfig, readVnpayResult, verifyVnpaySignature, vnpayDate, vnpayEncode, vnpayOrderInfo, vnpayParams,
  vnpaySandboxApiUrl, vnpaySandboxPaymentUrl, buildVnpayQueryBody, readVnpayQueryResult, verifyVnpayQueryResponse, vnpayTxnRefCreatedAt,
} from "../src/lib/payments/vnpay.ts";

const config = { tmnCode: "DEMOV210", hashSecret: "TESTSECRETTESTSECRETTESTSECRET12", paymentUrl: vnpaySandboxPaymentUrl, apiUrl: vnpaySandboxApiUrl };
const hmac = (data) => createHmac("sha512", config.hashSecret).update(data, "utf8").digest("hex");

test("configuration needs a merchant code, a secret and an https payment URL", () => {
  assert.equal(getVnpayConfig({}), null);
  assert.equal(getVnpayConfig({ VNPAY_TMN_CODE: "SHORT", VNPAY_HASH_SECRET: config.hashSecret }), null);
  assert.equal(getVnpayConfig({ VNPAY_TMN_CODE: config.tmnCode, VNPAY_HASH_SECRET: "too-short" }), null);
  assert.equal(getVnpayConfig({ VNPAY_TMN_CODE: config.tmnCode, VNPAY_HASH_SECRET: config.hashSecret, VNPAY_PAYMENT_URL: "http://insecure.example" }), null);
  assert.equal(getVnpayConfig({ VNPAY_TMN_CODE: config.tmnCode, VNPAY_HASH_SECRET: config.hashSecret, VNPAY_API_URL: "http://insecure.example" }), null);
  assert.deepEqual(getVnpayConfig({ VNPAY_TMN_CODE: config.tmnCode, VNPAY_HASH_SECRET: config.hashSecret }), config);
  assert.equal(getVnpayConfig({ VNPAY_TMN_CODE: config.tmnCode, VNPAY_HASH_SECRET: config.hashSecret, VNPAY_PAYMENT_URL: "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html" }).apiUrl, "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction");
});

test("querydr: the request checksum joins the documented fields with |", () => {
  const body = buildVnpayQueryBody(config, {
    txnRef: "GGP0123456789ABCDEFTMIABC12", transactionDate: new Date("2026-12-01T03:00:00Z"),
    orderInfo: "Kiểm tra giao dịch", ipAddr: "127.0.0.1", requestId: "REQ123", createdAt: new Date("2026-12-01T03:05:00Z"),
  });
  const expected = hmac(["REQ123", "2.1.0", "querydr", "DEMOV210", "GGP0123456789ABCDEFTMIABC12", "20261201100000", "20261201100500", "127.0.0.1", "Kiem tra giao dich"].join("|"));
  assert.equal(body.vnp_SecureHash, expected);
  assert.equal(body.vnp_OrderInfo, "Kiem tra giao dich");
});

test("querydr: answers are trusted only with a valid checksum; paid means query 00, payment 01, status 00", () => {
  const answer = {
    vnp_ResponseId: "R1", vnp_Command: "querydr", vnp_ResponseCode: "00", vnp_Message: "QueryDR Success", vnp_TmnCode: "DEMOV210",
    vnp_TxnRef: "GGP0123456789ABCDEFTMIABC12", vnp_Amount: "4900000", vnp_BankCode: "NCB", vnp_PayDate: "20261201101000",
    vnp_TransactionNo: "14422574", vnp_TransactionType: "01", vnp_TransactionStatus: "00", vnp_OrderInfo: "Thanh toan goi",
  };
  const signed = { ...answer, vnp_SecureHash: hmac([...Object.values(answer), "", ""].join("|")) };
  assert.equal(verifyVnpayQueryResponse(signed, config.hashSecret), true);
  assert.equal(verifyVnpayQueryResponse({ ...signed, vnp_Amount: "9900000" }, config.hashSecret), false);
  assert.equal(verifyVnpayQueryResponse({ ...answer }, config.hashSecret), false);
  const result = readVnpayQueryResult(signed);
  assert.deepEqual([result.paid, result.amountVnd, result.transactionNo], [true, 49000, "14422574"]);
  assert.equal(readVnpayQueryResult({ ...signed, vnp_TransactionStatus: "01" }).paid, false);
  assert.equal(readVnpayQueryResult({ ...signed, vnp_TransactionType: "02" }).paid, false);
  assert.equal(readVnpayQueryResult({ ...signed, vnp_Amount: 4900000 }).amountVnd, 49000);
});

test("our vnp_TxnRef carries the attempt time needed by querydr", () => {
  const at = new Date("2026-12-01T03:00:00.123Z");
  assert.equal(vnpayTxnRefCreatedAt(`GGP0123456789ABCDEFT${at.getTime().toString(36).toUpperCase()}`)?.getTime(), at.getTime());
  assert.equal(vnpayTxnRefCreatedAt("GGP0123456789ABCDEF"), null);
  assert.equal(vnpayTxnRefCreatedAt("GGP0123456789ABCDEFT1"), null);
});

test("dates are yyyyMMddHHmmss in GMT+7", () => {
  assert.equal(vnpayDate(new Date("2026-12-01T17:30:05Z")), "20261202003005");
  assert.equal(vnpayDate(new Date("2026-12-31T16:59:59Z")), "20261231235959");
});

test("order info loses diacritics and special characters; encoding uses + for spaces", () => {
  assert.equal(vnpayOrderInfo("Thanh toán gói Nâng cao – GGP1A2B (12 tháng) Đà Lạt"), "Thanh toan goi Nang cao GGP1A2B 12 thang Da Lat");
  assert.equal(vnpayEncode("a b:/c"), "a+b%3A%2Fc");
});

test("payment URL: sorted, encoded, amount × 100, signed over every parameter but the hash", () => {
  const url = new URL(buildVnpayPaymentUrl(config, {
    txnRef: "GGP0123456789ABCDEF",
    amountVnd: 49000,
    orderInfo: "Thanh toán gói Cơ bản GGP0123456789ABCDEF",
    ipAddr: "203.0.113.7",
    returnUrl: "https://growdesk.example/merchant-plan/vnpay",
    createdAt: new Date("2026-12-01T03:00:00Z"),
    expiresAt: new Date("2026-12-01T03:15:00Z"),
  }));
  assert.equal(url.origin + url.pathname, vnpaySandboxPaymentUrl);
  const keys = [...url.searchParams.keys()];
  assert.deepEqual(keys.slice(0, -1), [...keys.slice(0, -1)].sort(), "parameters are sorted");
  assert.equal(keys.at(-1), "vnp_SecureHash");
  assert.equal(url.searchParams.get("vnp_Amount"), "4900000");
  assert.equal(url.searchParams.get("vnp_CreateDate"), "20261201100000");
  assert.equal(url.searchParams.get("vnp_ExpireDate"), "20261201101500");

  const expectedData = [
    "vnp_Amount=4900000", "vnp_Command=pay", "vnp_CreateDate=20261201100000", "vnp_CurrCode=VND",
    "vnp_ExpireDate=20261201101500", "vnp_IpAddr=203.0.113.7", "vnp_Locale=vn",
    "vnp_OrderInfo=Thanh+toan+goi+Co+ban+GGP0123456789ABCDEF", "vnp_OrderType=other",
    "vnp_ReturnUrl=https%3A%2F%2Fgrowdesk.example%2Fmerchant-plan%2Fvnpay", "vnp_TmnCode=DEMOV210",
    "vnp_TxnRef=GGP0123456789ABCDEF", "vnp_Version=2.1.0",
  ].join("&");
  assert.equal(url.search.slice(1).split("&vnp_SecureHash=")[0], expectedData);
  assert.equal(url.searchParams.get("vnp_SecureHash"), hmac(expectedData));
});

test("payment URL refuses input VNPay would reject", () => {
  const base = { txnRef: "GGP1", amountVnd: 1000, orderInfo: "Goi", ipAddr: "1.2.3.4", returnUrl: "https://x.example/r", createdAt: new Date(), expiresAt: new Date() };
  assert.throws(() => buildVnpayPaymentUrl(config, { ...base, txnRef: "GGP-1" }), /vnpay_invalid_txn_ref/);
  assert.throws(() => buildVnpayPaymentUrl(config, { ...base, amountVnd: 0 }), /vnpay_invalid_amount/);
  assert.throws(() => buildVnpayPaymentUrl(config, { ...base, amountVnd: 10.5 }), /vnpay_invalid_amount/);
  assert.throws(() => buildVnpayPaymentUrl(config, { ...base, orderInfo: "!!!" }), /vnpay_invalid_order_info/);
  assert.throws(() => buildVnpayPaymentUrl(config, { ...base, returnUrl: "javascript:alert(1)" }), /vnpay_invalid_return_url/);
  assert.match(buildVnpayPaymentUrl(config, { ...base, ipAddr: "not an ip" }), /vnp_IpAddr=127\.0\.0\.1/);
});

// A callback as VNPay sends it: the hash covers every vnp_ field except vnp_SecureHash/vnp_SecureHashType.
function callback(overrides = {}) {
  const fields = {
    vnp_Amount: "4900000", vnp_BankCode: "NCB", vnp_BankTranNo: "VNP14422574", vnp_CardType: "ATM",
    vnp_OrderInfo: "Thanh toan goi Co ban GGP0123456789ABCDEF", vnp_PayDate: "20261201101000", vnp_ResponseCode: "00",
    vnp_TmnCode: "DEMOV210", vnp_TransactionNo: "14422574", vnp_TransactionStatus: "00", vnp_TxnRef: "GGP0123456789ABCDEF",
    ...overrides,
  };
  const data = Object.keys(fields).sort().map((key) => `${key}=${encodeURIComponent(fields[key]).replace(/%20/g, "+")}`).join("&");
  return new URLSearchParams({ ...fields, vnp_SecureHashType: "HmacSHA512", vnp_SecureHash: hmac(data) });
}

test("callbacks: a genuine signature verifies, any change or a missing hash does not", () => {
  const genuine = vnpayParams(callback());
  assert.equal(verifyVnpaySignature(genuine, config.hashSecret), true);
  assert.equal(verifyVnpaySignature({ ...genuine, vnp_SecureHash: genuine.vnp_SecureHash.toUpperCase() }, config.hashSecret), true);
  assert.equal(verifyVnpaySignature({ ...genuine, vnp_Amount: "9900000" }, config.hashSecret), false);
  assert.equal(verifyVnpaySignature({ ...genuine, vnp_ResponseCode: "24" }, config.hashSecret), false);
  assert.equal(verifyVnpaySignature({ ...genuine, vnp_SecureHash: "" }, config.hashSecret), false);
  assert.equal(verifyVnpaySignature(genuine, "ANOTHERSECRETANOTHERSECRET123456"), false);
  // Non-vnp_ query parameters are ignored, not signed.
  const withExtra = new URLSearchParams(callback());
  withExtra.set("utm_source", "x");
  assert.equal(verifyVnpaySignature(vnpayParams(withExtra), config.hashSecret), true);
});

test("result: success needs both codes 00; amount must be whole VND", () => {
  const paid = readVnpayResult(vnpayParams(callback()));
  assert.equal(paid.success, true);
  assert.equal(paid.amountVnd, 49000);
  assert.equal(paid.transactionNo, "14422574");
  assert.equal(readVnpayResult(vnpayParams(callback({ vnp_ResponseCode: "24", vnp_TransactionStatus: "02" }))).success, false);
  assert.equal(readVnpayResult(vnpayParams(callback({ vnp_TransactionStatus: "01" }))).success, false);
  assert.equal(readVnpayResult(vnpayParams(callback({ vnp_Amount: "4900050" }))).amountVnd, null);
  assert.equal(readVnpayResult(vnpayParams(callback({ vnp_Amount: "-100" }))).amountVnd, null);
});

// IPN decisions (src/lib/payments/vnpay-ipn.ts): what VNPay is told in each case.
const { ipnDecision, ipnPrecheck, ipnSettledAnswer, planPaymentCodeFromTxnRef } = await import("../src/lib/payments/vnpay-ipn.ts");
const ipn = (overrides = {}) => ({
  configured: true, signatureValid: true, tmnCodeMatches: true, txnRef: "GGP0123456789ABCDEFTMIABC12", amountVnd: 49000,
  success: true, responseCode: "00", transactionNo: "14422574", ...overrides,
});
const pendingPayment = { status: "pending", amount_vnd: 49000, upgrade_amount_vnd: null, vnpay_transaction_no: null };

test("IPN precheck: configuration, signature, merchant code, reference and amount come first", () => {
  assert.equal(ipnPrecheck(ipn({ configured: false })).answer.rsp, "99");
  assert.equal(ipnPrecheck(ipn({ signatureValid: false })).answer.rsp, "97");
  assert.equal(ipnPrecheck(ipn({ tmnCodeMatches: false })).answer.rsp, "97");
  assert.equal(ipnPrecheck(ipn({ txnRef: "ORDER-1" })).answer.rsp, "01");
  assert.equal(ipnPrecheck(ipn({ amountVnd: null })).answer.rsp, "04");
  assert.deepEqual(ipnPrecheck(ipn()), { lookup: "GGP0123456789ABCDEF" });
  assert.equal(planPaymentCodeFromTxnRef("GGP0123456789ABCDEF"), "GGP0123456789ABCDEF");
  assert.equal(planPaymentCodeFromTxnRef("GGP0123456789ABCDEFX"), null);
});

test("IPN decision: settle only a paid, matching, open payment", () => {
  assert.equal(ipnDecision(ipn(), null).answer.rsp, "01");
  assert.deepEqual(ipnDecision(ipn(), pendingPayment), { settle: true });
  assert.equal(ipnDecision(ipn({ amountVnd: 48000 }), pendingPayment).answer.rsp, "04");
  assert.deepEqual(ipnDecision(ipn({ amountVnd: 20000 }), { ...pendingPayment, upgrade_amount_vnd: 20000 }), { settle: true });
  // Cancelled then paid: any amount goes to the database, which sends it to review.
  assert.deepEqual(ipnDecision(ipn({ amountVnd: 1 }), { ...pendingPayment, status: "cancelled" }), { settle: true });
  assert.equal(ipnDecision(ipn({ transactionNo: "ABC" }), pendingPayment).answer.rsp, "99");
});

test("IPN decision: failures change nothing; repeats and double payments are told apart", () => {
  const failed = ipnDecision(ipn({ success: false, responseCode: "24" }), pendingPayment).answer;
  assert.deepEqual([failed.rsp, failed.result], ["00", "failed_24"]);
  const paid = { ...pendingPayment, status: "approved", vnpay_transaction_no: "14422574" };
  assert.deepEqual([ipnDecision(ipn(), paid).answer.rsp, ipnDecision(ipn(), paid).answer.result], ["02", "already_paid"]);
  const twice = ipnDecision(ipn({ transactionNo: "99999999" }), paid).answer;
  assert.deepEqual([twice.rsp, twice.result], ["02", "paid_twice_needs_refund"]);
  assert.equal(ipnDecision(ipn({ success: false }), paid).answer.rsp, "02");
});

test("IPN answers for the database results", () => {
  assert.equal(ipnSettledAnswer("activated").rsp, "00");
  assert.equal(ipnSettledAnswer("cancelled_payment_needs_review").rsp, "00");
  assert.equal(ipnSettledAnswer("upgrade_paid_after_expiry").rsp, "00");
  assert.equal(ipnSettledAnswer("already_paid").rsp, "02");
  assert.equal(ipnSettledAnswer("duplicate_transaction").rsp, "02");
  assert.equal(ipnSettledAnswer("unknown_code").rsp, "01");
  assert.equal(ipnSettledAnswer("amount_mismatch").rsp, "04");
  assert.equal(ipnSettledAnswer(null).rsp, "99");
  assert.equal(ipnSettledAnswer("something new").rsp, "99");
});
