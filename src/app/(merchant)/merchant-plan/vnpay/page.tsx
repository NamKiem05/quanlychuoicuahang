import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getVnpayConfig, readVnpayResult, verifyVnpaySignature, vnpayParams, vnpayResponseMessages } from "@/lib/payments/vnpay";
import { planPaymentCodeFromTxnRef } from "@/lib/payments/vnpay-ipn";
import VnpayStatusCheck from "./status-check";
import "../merchant-plan.css";
import "./vnpay-result.css";

export const metadata: Metadata = { title: "Kết quả thanh toán VNPay", robots: { index: false } };

/*
 * Where VNPay sends the merchant back. It only shows the outcome: the plan is activated by the IPN
 * route, so the payment's status is read from the database and refreshed until the IPN has arrived.
 *
 * The page does not require a sign-in: the browser may come back without the session (another
 * browser, a banking app, an address on another host). Signed out, it shows what VNPay reported in
 * the signed return data and asks to sign in; nothing here changes the payment or the plan.
 */
export default async function VnpayReturnPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub ?? null;
  const params = vnpayParams(query);
  const config = getVnpayConfig();
  const signatureValid = Boolean(config && verifyVnpaySignature(params, config.hashSecret) && params.vnp_TmnCode === config.tmnCode);
  const result = readVnpayResult(params);
  const paymentCode = planPaymentCodeFromTxnRef(result.txnRef);
  // RLS limits merchant_plan_payments to the signed-in user's own rows; the user_id filter says the same.
  const payment = userId && signatureValid && paymentCode
    ? (await supabase.from("merchant_plan_payments").select("status").eq("user_id", userId).eq("transfer_code", paymentCode).maybeSingle()).data
    : null;
  // A payment under review may have been refunded by an admin (my_plan_payment_review: own payments only).
  const review = payment?.status === "needs_review" && paymentCode
    ? (await supabase.rpc("my_plan_payment_review", { payment_code: paymentCode })).data as { action: string; refunded_amount_vnd: number | null }[] | null
    : null;
  const refund = review?.find((row) => row.action === "refunded" && row.refunded_amount_vnd != null) as { refunded_amount_vnd: number } | undefined;

  let tone: "success" | "waiting" | "error";
  let title: string;
  let detail: string;
  if (!signatureValid || !paymentCode) {
    tone = "error";
    title = "Chưa xác minh được kết quả thanh toán";
    detail = "Thông tin VNPay gửi về không hợp lệ. Nếu tài khoản của bạn đã bị trừ tiền, gói sẽ tự kích hoạt khi hệ thống nhận được xác nhận từ VNPay. Hãy kiểm tra lại trang Gói dịch vụ sau ít phút.";
  } else if (payment?.status === "approved") {
    tone = "success";
    title = "Thanh toán thành công";
    detail = "Gói dịch vụ đã được kích hoạt. Cảm ơn bạn!";
  } else if (payment?.status === "needs_review" && refund) {
    tone = "error";
    title = "Khoản thanh toán đã được hoàn lại";
    detail = `Yêu cầu này đã được hủy trước khi thanh toán. GrowDesk đã hoàn lại ${refund.refunded_amount_vnd.toLocaleString("vi-VN")}₫ cho bạn. Bạn có thể chọn gói và thanh toán lại tại trang Gói dịch vụ.`;
  } else if (payment?.status === "needs_review") {
    tone = "waiting";
    title = "Đã nhận thanh toán, đang chờ kiểm tra";
    detail = "Yêu cầu này đã được hủy trước khi thanh toán, nên khoản tiền cần được quản trị viên kiểm tra. Chúng tôi sẽ liên hệ với bạn.";
  } else if (result.success && !userId) {
    tone = "waiting";
    title = "VNPay báo thanh toán thành công";
    detail = "Gói dịch vụ sẽ được kích hoạt tự động khi hệ thống nhận xác nhận từ VNPay, thường chỉ sau vài giây. Hãy đăng nhập để xem gói của bạn.";
  } else if (result.success) {
    tone = "waiting";
    title = "Đang xác nhận thanh toán";
    detail = "VNPay báo giao dịch thành công. Hệ thống đang xác nhận với VNPay; gói sẽ được kích hoạt ngay sau đó.";
  } else {
    tone = "error";
    title = "Thanh toán chưa thành công";
    detail = vnpayResponseMessages[result.responseCode] ?? vnpayResponseMessages["99"];
  }

  // Only data VNPay signed is shown; an unsigned query string shows no amount or details.
  const verified = signatureValid && Boolean(paymentCode);
  const statusLabel = tone === "success" ? "Đã kích hoạt" : tone === "waiting" ? (payment?.status === "needs_review" ? "Chờ kiểm tra" : "Đang xác nhận") : refund ? "Đã hoàn tiền" : "Chưa thành công";
  const paidAt = verified ? formatVnpayDate(result.payDate) : null;
  const method = [result.bankCode, result.cardType && result.cardType !== result.bankCode ? result.cardType : ""].filter(Boolean).join(" · ");

  return (
    <main className="vnpay-result-page" data-tone={tone}>
      <div className="vnpay-result">
        {tone === "success" && <div className="vnpay-result-confetti" aria-hidden="true">{Array.from({ length: 7 }, (_, index) => <i key={index} />)}</div>}
        <div className="vnpay-result-badge" aria-hidden="true"><span><ResultIcon tone={tone} /></span></div>
        <h1>{title}</h1>
        {verified && result.amountVnd !== null && <p className="vnpay-result-amount">{result.amountVnd.toLocaleString("vi-VN")} <u>đ</u></p>}
        <p className="vnpay-result-detail">{detail}</p>

        <section className="vnpay-result-ticket" aria-label="Chi tiết thanh toán" aria-live="polite">
          <dl>
            <div><dt>Mã thanh toán</dt><dd>{paymentCode ?? "—"}</dd></div>
            {paidAt && <div><dt>Thời gian</dt><dd>{paidAt}</dd></div>}
          </dl>
          <hr />
          <dl>
            <div><dt>Phương thức</dt><dd>VNPay{method ? ` · ${method}` : ""}</dd></div>
            {verified && result.transactionNo && result.transactionNo !== "0" && <div><dt>Mã giao dịch</dt><dd>{result.transactionNo}</dd></div>}
            <div><dt>Trạng thái</dt><dd><span className="vnpay-result-status">{statusLabel}</span></dd></div>
          </dl>
          {/* The status check runs server actions that need the session. */}
          {userId && tone === "waiting" && result.success && payment?.status !== "needs_review" && <VnpayStatusCheck txnRef={result.txnRef} />}
        </section>

        <div className="vnpay-result-actions">
          {!userId
            ? <Link className="vnpay-result-primary" href="/login">Đăng nhập để xem gói</Link>
            : tone === "success"
              ? <Link className="vnpay-result-primary" href="/dashboard">Mở quản lý cửa hàng</Link>
              : <Link className="vnpay-result-primary" href="/merchant-plan">{tone === "error" ? "Thử lại" : "Về trang gói dịch vụ"}</Link>}
          <Link className="vnpay-result-secondary" href="/">Về trang chủ</Link>
          {userId && tone === "success" && <Link className="vnpay-result-link" href="/merchant-plan#hoa-don">Xem hóa đơn dịch vụ</Link>}
        </div>
      </div>
    </main>
  );
}

/** vnp_PayDate is yyyyMMddHHmmss in Vietnam time; shown as dd/MM/yyyy, HH:mm. */
function formatVnpayDate(value: string) {
  const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}$/.exec(value);
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}, ${parts[4]}:${parts[5]}` : null;
}

function ResultIcon({ tone }: { tone: "success" | "waiting" | "error" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {tone === "success" ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : tone === "waiting" ? <><circle cx="12" cy="12" r="8" strokeWidth="2.4" /><path d="M12 7.5V12l3 2" strokeWidth="2.4" /></> : <path d="M7 7l10 10M17 7 7 17" />}
    </svg>
  );
}
