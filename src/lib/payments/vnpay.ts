import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * VNPay payment gateway, API 2.1.0 (sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html).
 *
 * - Payment URL: GET to the payment page with vnp_* parameters and vnp_SecureHash.
 * - vnp_SecureHash: HMAC-SHA512 with the merchant's hash secret over the vnp_* parameters (without
 *   vnp_SecureHash and vnp_SecureHashType), sorted by name, each value URL-encoded with spaces as "+",
 *   joined as key=value with "&". Hex output.
 * - Amounts are VND × 100. Dates are yyyyMMddHHmmss in GMT+7.
 * - Only the IPN (server to server) may change a payment; the return URL only shows the result.
 *
 * Server only: reads the hash secret from the environment (never NEXT_PUBLIC_). No other imports so
 * node:test can load the file directly (tests/vnpay.test.mjs).
 */

export const vnpaySandboxPaymentUrl = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
export const vnpaySandboxApiUrl = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction";

export type VnpayConfig = { tmnCode: string; hashSecret: string; paymentUrl: string; apiUrl: string };

/**
 * VNPAY_TMN_CODE, VNPAY_HASH_SECRET, and optionally VNPAY_PAYMENT_URL and VNPAY_API_URL (both default
 * to the sandbox). Null when incomplete.
 */
export function getVnpayConfig(env: Record<string, string | undefined> = process.env): VnpayConfig | null {
  const tmnCode = env.VNPAY_TMN_CODE?.trim() ?? "";
  const hashSecret = env.VNPAY_HASH_SECRET?.trim() ?? "";
  const paymentUrl = env.VNPAY_PAYMENT_URL?.trim() || vnpaySandboxPaymentUrl;
  if (!/^[A-Za-z0-9]{8}$/.test(tmnCode) || hashSecret.length < 16 || /\s/.test(hashSecret)) return null;
  let apiUrl: string;
  try {
    // The query API lives on the same host as the payment page (sandbox.vnpayment.vn, sandbox.vnpaytest.vn, …).
    apiUrl = env.VNPAY_API_URL?.trim() || new URL("/merchant_webapi/api/transaction", paymentUrl).toString();
    if (new URL(paymentUrl).protocol !== "https:" || new URL(apiUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { tmnCode, hashSecret, paymentUrl, apiUrl };
}

/** URL-encoding used for the signature and the query string: encodeURIComponent with spaces as "+". */
export function vnpayEncode(value: string) {
  return encodeURIComponent(value).replace(/%20/g, "+");
}

/** yyyyMMddHHmmss in Vietnam time (GMT+7, no daylight saving). */
export function vnpayDate(date: Date) {
  const vietnam = new Date(date.getTime() + 7 * 3600 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${vietnam.getUTCFullYear()}${pad(vietnam.getUTCMonth() + 1)}${pad(vietnam.getUTCDate())}`
    + `${pad(vietnam.getUTCHours())}${pad(vietnam.getUTCMinutes())}${pad(vietnam.getUTCSeconds())}`;
}

/** vnp_OrderInfo must be Vietnamese without diacritics and without special characters. */
export function vnpayOrderInfo(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, (letter) => (letter === "đ" ? "d" : "D"))
    .replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 255);
}

function signedData(params: Record<string, string>) {
  return Object.keys(params)
    .filter((key) => key.startsWith("vnp_") && key !== "vnp_SecureHash" && key !== "vnp_SecureHashType" && params[key] !== "")
    .sort()
    .map((key) => `${key}=${vnpayEncode(params[key])}`)
    .join("&");
}

export function vnpaySignature(params: Record<string, string>, hashSecret: string) {
  return createHmac("sha512", hashSecret).update(signedData(params), "utf8").digest("hex");
}

export type VnpayPaymentRequest = {
  txnRef: string;
  amountVnd: number;
  orderInfo: string;
  ipAddr: string;
  returnUrl: string;
  createdAt: Date;
  expiresAt: Date;
  locale?: "vn" | "en";
  bankCode?: string;
};

/** The URL to send the payer to. Throws on input that VNPay would reject, so a bad URL is never built. */
export function buildVnpayPaymentUrl(config: VnpayConfig, request: VnpayPaymentRequest) {
  if (!/^[A-Za-z0-9]{1,100}$/.test(request.txnRef)) throw new Error("vnpay_invalid_txn_ref");
  if (!Number.isSafeInteger(request.amountVnd) || request.amountVnd <= 0 || request.amountVnd > 9_999_999_999) {
    throw new Error("vnpay_invalid_amount");
  }
  const orderInfo = vnpayOrderInfo(request.orderInfo);
  if (!orderInfo) throw new Error("vnpay_invalid_order_info");
  if (!/^https?:\/\//.test(request.returnUrl) || request.returnUrl.length > 255) throw new Error("vnpay_invalid_return_url");
  if (request.bankCode !== undefined && !/^[A-Za-z0-9]{3,20}$/.test(request.bankCode)) throw new Error("vnpay_invalid_bank_code");
  const ipAddr = /^[0-9A-Fa-f.:]{7,45}$/.test(request.ipAddr) ? request.ipAddr : "127.0.0.1";

  const params: Record<string, string> = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: config.tmnCode,
    vnp_Amount: String(request.amountVnd * 100),
    vnp_CurrCode: "VND",
    vnp_TxnRef: request.txnRef,
    vnp_OrderInfo: orderInfo,
    vnp_OrderType: "other",
    vnp_Locale: request.locale ?? "vn",
    vnp_ReturnUrl: request.returnUrl,
    vnp_IpAddr: ipAddr,
    vnp_CreateDate: vnpayDate(request.createdAt),
    vnp_ExpireDate: vnpayDate(request.expiresAt),
  };
  if (request.bankCode) params.vnp_BankCode = request.bankCode;
  const query = signedData(params);
  return `${config.paymentUrl}?${query}&vnp_SecureHash=${vnpaySignature(params, config.hashSecret)}`;
}

/** The vnp_* fields of a return or IPN call, as plain strings. */
export function vnpayParams(source: URLSearchParams | Record<string, string | string[] | undefined>) {
  const params: Record<string, string> = {};
  const entries = source instanceof URLSearchParams ? [...source.entries()] : Object.entries(source);
  for (const [key, value] of entries) {
    if (!key.startsWith("vnp_") || key.length > 40) continue;
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === "string" && text.length <= 512) params[key] = text;
  }
  return params;
}

/** True when vnp_SecureHash matches the other vnp_* fields (case-insensitive hex, constant-time compare). */
export function verifyVnpaySignature(params: Record<string, string>, hashSecret: string) {
  const received = (params.vnp_SecureHash ?? "").toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(received)) return false;
  const expected = vnpaySignature(params, hashSecret);
  return timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"));
}

export type VnpayResult = {
  tmnCode: string;
  txnRef: string;
  /** Whole VND, or null when vnp_Amount is not a whole number of VND × 100. */
  amountVnd: number | null;
  transactionNo: string;
  responseCode: string;
  transactionStatus: string;
  bankCode: string;
  cardType: string;
  payDate: string;
  /** Paid: both vnp_ResponseCode and vnp_TransactionStatus are "00". */
  success: boolean;
};

export function readVnpayResult(params: Record<string, string>): VnpayResult {
  const rawAmount = params.vnp_Amount ?? "";
  const amount = /^\d{1,12}$/.test(rawAmount) ? Number(rawAmount) : NaN;
  return {
    tmnCode: params.vnp_TmnCode ?? "",
    txnRef: params.vnp_TxnRef ?? "",
    amountVnd: Number.isSafeInteger(amount) && amount % 100 === 0 ? amount / 100 : null,
    transactionNo: params.vnp_TransactionNo ?? "",
    responseCode: params.vnp_ResponseCode ?? "",
    transactionStatus: params.vnp_TransactionStatus ?? "",
    bankCode: params.vnp_BankCode ?? "",
    cardType: params.vnp_CardType ?? "",
    payDate: params.vnp_PayDate ?? "",
    success: params.vnp_ResponseCode === "00" && params.vnp_TransactionStatus === "00",
  };
}

// Transaction query (querydr, sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr&refund.html):
// a JSON POST whose checksum is HMAC-SHA512 over fixed fields joined with "|"; the answer is signed
// the same way. Used when the IPN has not arrived (for instance while testing on localhost).

const hmacHex = (data: string, hashSecret: string) => createHmac("sha512", hashSecret).update(data, "utf8").digest("hex");

/** When the attempt was created, from the "T<base36 ms>" suffix our vnp_TxnRef carries; null otherwise. */
export function vnpayTxnRefCreatedAt(txnRef: string) {
  const suffix = /^GGP[A-F0-9]{16}T([A-Z0-9]{1,12})$/.exec(txnRef)?.[1];
  if (!suffix) return null;
  const time = parseInt(suffix.toLowerCase(), 36);
  return Number.isSafeInteger(time) && time > Date.UTC(2024, 0, 1) && time < Date.UTC(2100, 0, 1) ? new Date(time) : null;
}

export type VnpayQueryRequest = { txnRef: string; transactionDate: Date; orderInfo: string; ipAddr: string; requestId: string; createdAt: Date };

export function buildVnpayQueryBody(config: VnpayConfig, request: VnpayQueryRequest) {
  const body = {
    vnp_RequestId: request.requestId,
    vnp_Version: "2.1.0",
    vnp_Command: "querydr",
    vnp_TmnCode: config.tmnCode,
    vnp_TxnRef: request.txnRef,
    vnp_OrderInfo: vnpayOrderInfo(request.orderInfo),
    vnp_TransactionDate: vnpayDate(request.transactionDate),
    vnp_CreateDate: vnpayDate(request.createdAt),
    vnp_IpAddr: request.ipAddr,
  };
  const data = [body.vnp_RequestId, body.vnp_Version, body.vnp_Command, body.vnp_TmnCode, body.vnp_TxnRef,
    body.vnp_TransactionDate, body.vnp_CreateDate, body.vnp_IpAddr, body.vnp_OrderInfo].join("|");
  return { ...body, vnp_SecureHash: hmacHex(data, config.hashSecret) };
}

const queryResponseFields = ["vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef",
  "vnp_Amount", "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType", "vnp_TransactionStatus",
  "vnp_OrderInfo", "vnp_PromotionCode", "vnp_PromotionAmount"] as const;

function bodyField(body: Record<string, unknown>, key: string) {
  const value = body[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** True when the querydr answer carries a valid vnp_SecureHash (documented field order, missing fields empty). */
export function verifyVnpayQueryResponse(body: Record<string, unknown>, hashSecret: string) {
  const received = bodyField(body, "vnp_SecureHash").toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(received)) return false;
  const expected = hmacHex(queryResponseFields.map((key) => bodyField(body, key)).join("|"), hashSecret);
  return timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"));
}

export function readVnpayQueryResult(body: Record<string, unknown>) {
  const rawAmount = bodyField(body, "vnp_Amount");
  const amount = /^\d{1,12}$/.test(rawAmount) ? Number(rawAmount) : NaN;
  const responseCode = bodyField(body, "vnp_ResponseCode");
  const transactionType = bodyField(body, "vnp_TransactionType");
  const transactionStatus = bodyField(body, "vnp_TransactionStatus");
  return {
    responseCode,
    message: bodyField(body, "vnp_Message"),
    tmnCode: bodyField(body, "vnp_TmnCode"),
    txnRef: bodyField(body, "vnp_TxnRef"),
    amountVnd: Number.isSafeInteger(amount) && amount % 100 === 0 ? amount / 100 : null,
    transactionNo: bodyField(body, "vnp_TransactionNo"),
    transactionType,
    transactionStatus,
    bankCode: bodyField(body, "vnp_BankCode"),
    // Query answered ("00"), a payment ("01"), completed at VNPay ("00").
    paid: responseCode === "00" && transactionType === "01" && transactionStatus === "00",
  };
}

/** Vietnamese text for vnp_ResponseCode, for the payer's result page. */
export const vnpayResponseMessages: Record<string, string> = {
  "00": "Giao dịch thành công.",
  "07": "Đã trừ tiền nhưng giao dịch bị nghi ngờ. Chúng tôi sẽ kiểm tra và liên hệ với bạn.",
  "09": "Thẻ hoặc tài khoản chưa đăng ký dịch vụ Internet Banking.",
  "10": "Xác thực thông tin thẻ hoặc tài khoản sai quá 3 lần.",
  "11": "Đã hết thời gian chờ thanh toán. Bạn hãy thực hiện lại.",
  "12": "Thẻ hoặc tài khoản đang bị khóa.",
  "13": "Mật khẩu xác thực giao dịch (OTP) không đúng.",
  "24": "Bạn đã hủy giao dịch.",
  "51": "Tài khoản không đủ số dư.",
  "65": "Tài khoản đã vượt hạn mức giao dịch trong ngày.",
  "75": "Ngân hàng thanh toán đang bảo trì.",
  "79": "Nhập sai mật khẩu thanh toán quá số lần quy định.",
  "99": "Giao dịch chưa thành công. Bạn hãy thử lại sau.",
};
