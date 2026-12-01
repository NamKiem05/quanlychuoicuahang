import type { Metadata } from "next";
import Link from "next/link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/server";
import { getVnpayConfig, readVnpayResult, verifyVnpaySignature, vnpayParams, vnpayResponseMessages } from "@/lib/payments/vnpay";
import { planPaymentCodeFromTxnRef } from "@/lib/payments/vnpay-ipn";
import VnpayStatusCheck from "./status-check";
import "../merchant-plan.css";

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

  return (
    <main className="merchant-plan-page">
      <header className="merchant-plan-header">
        <Link className="merchant-plan-back" href="/merchant-plan"><span aria-hidden="true">←</span> Về trang gói dịch vụ</Link>
      </header>
      <div className="merchant-plan-heading">
        <span className="merchant-plan-symbol"><SidebarIcon name="payment" /></span>
        <h1>Kết quả thanh toán VNPay</h1>
      </div>
      <section className="merchant-plan-payment merchant-plan-vnpay-result" data-tone={tone} aria-live="polite">
        <header className="merchant-plan-payment-header">
          <h2>{title}</h2>
          {paymentCode && <span className="merchant-plan-pending">{paymentCode}</span>}
        </header>
        <p>{detail}</p>
        {signatureValid && result.amountVnd !== null && (
          <p>Số tiền: <strong>{result.amountVnd.toLocaleString("vi-VN")}₫</strong>{result.transactionNo && result.transactionNo !== "0" ? ` · Mã giao dịch VNPay ${result.transactionNo}` : ""}</p>
        )}
        <div className="merchant-plan-payment-actions">
          <div>
            {/* The status check runs server actions that need the session. */}
            {userId && tone === "waiting" && result.success && payment?.status !== "needs_review" && <VnpayStatusCheck txnRef={result.txnRef} />}
            {!userId
              ? <Link className="merchant-plan-button" href="/login">Đăng nhập để xem gói <span aria-hidden="true">→</span></Link>
              : tone === "success"
                ? <Link className="merchant-plan-button" href="/dashboard">Mở quản lý cửa hàng <span aria-hidden="true">→</span></Link>
                : <Link className="merchant-plan-button" href="/merchant-plan">{tone === "error" ? "Thử lại" : "Về trang gói dịch vụ"}</Link>}
          </div>
        </div>
      </section>
    </main>
  );
}
