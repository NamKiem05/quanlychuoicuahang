import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getVnpayConfig, readVnpayResult, verifyVnpaySignature, vnpayParams, vnpayResponseMessages } from "@/lib/payments/vnpay";
import { planPaymentCodeFromTxnRef } from "@/lib/payments/vnpay-ipn";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import PaymentResult from "../payment-result";
import VnpayStatusCheck from "./status-check";
import "../merchant-plan.css";
import "../payment-result.css";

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
    ? (await supabase.from("merchant_plan_payments").select("status, plan, valid_from, valid_until").eq("user_id", userId).eq("transfer_code", paymentCode).maybeSingle()).data
    : null;
  // A payment under review may have been refunded by an admin (my_plan_payment_review: own payments only).
  const review = payment?.status === "needs_review" && paymentCode
    ? (await supabase.rpc("my_plan_payment_review", { payment_code: paymentCode })).data as { action: string; refunded_amount_vnd: number | null }[] | null
    : null;
  // The plan name for the summary; retired plans are listed too.
  const plans = payment ? (await loadServicePlans(supabase)).plans : [];
  const boughtPlan = payment ? planByCode(plans, payment.plan) : undefined;
  // Invoices are issued by an admin, not by the payment: link to them only when this payment has one.
  const invoiced = payment?.status === "approved" && paymentCode
    ? ((await supabase.rpc("my_service_invoices")).data as { transfer_code: string }[] | null)?.some((invoice) => invoice.transfer_code === paymentCode) ?? false
    : false;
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
    <PaymentResult
      tone={tone}
      title={title}
      detail={detail}
      amountVnd={verified ? result.amountVnd : null}
      plan={boughtPlan && payment?.status !== "needs_review" ? {
        name: boughtPlan.name,
        validFrom: payment?.status === "approved" ? payment.valid_from : null,
        validUntil: payment?.status === "approved" ? payment.valid_until : null,
      } : null}
      statusLabel={statusLabel}
      rows={[
        { label: "Mã thanh toán", value: paymentCode ?? "—" },
        ...(paidAt ? [{ label: "Thời gian", value: paidAt }] : []),
        { label: "Phương thức", value: `VNPay${method ? ` · ${method}` : ""}` },
        ...(verified && result.transactionNo && result.transactionNo !== "0" ? [{ label: "Mã giao dịch", value: result.transactionNo }] : []),
      ]}
      // The status check runs server actions that need the session.
      extra={userId && tone === "waiting" && result.success && payment?.status !== "needs_review" ? <VnpayStatusCheck txnRef={result.txnRef} /> : undefined}
      actions={<>
        {!userId
          ? <Link className="vnpay-result-primary" href="/login">Đăng nhập để xem gói</Link>
          : tone === "success"
            ? <Link className="vnpay-result-primary" href="/dashboard">Mở quản lý cửa hàng</Link>
            : <Link className="vnpay-result-primary" href="/merchant-plan">{tone === "error" ? "Thử lại" : "Về trang gói dịch vụ"}</Link>}
        <Link className="vnpay-result-secondary" href="/">Về trang chủ</Link>
        {userId && tone === "success" && invoiced && <Link className="vnpay-result-link" href="/merchant-plan#hoa-don">Xem hóa đơn dịch vụ</Link>}
      </>}
    />
  );
}

/** vnp_PayDate is yyyyMMddHHmmss in Vietnam time; shown as dd/MM/yyyy, HH:mm. */
function formatVnpayDate(value: string) {
  const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}$/.exec(value);
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}, ${parts[4]}:${parts[5]}` : null;
}

