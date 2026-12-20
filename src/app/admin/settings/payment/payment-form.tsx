"use client";
import { useActionState } from "react";
import { checkPaymentConfiguration, savePaymentSettings } from "./actions";
import { ResultToast } from "@/components/ui/toast";

export default function PaymentForm({ enabled, bankLabel, webhookUrl, webhookReady, vnpayEnabled, vnpayConfigured, vnpayIpnUrl }: {
  enabled: boolean;
  bankLabel: string;
  webhookUrl: string | null;
  webhookReady: boolean;
  /** null until migration 202612010009 adds the VNPay switch. */
  vnpayEnabled: boolean | null;
  vnpayConfigured: boolean;
  vnpayIpnUrl: string | null;
}) {
  const [result, action, pending] = useActionState(savePaymentSettings, null);
  const [test, testAction, testing] = useActionState(checkPaymentConfiguration, null);
  return <section className="platform-settings-card platform-settings-payment"><div className="platform-settings-card-title"><span>03</span><div><h2>Cấu hình thanh toán</h2><p>Thanh toán gói dịch vụ của GrowDesk qua chuyển khoản ngân hàng (SePay) và cổng VNPay.</p></div></div>
    <form className="platform-settings-form" action={action}><label className="payment-setting-switch"><input type="checkbox" name="sepay_enabled" defaultChecked={enabled} /><span><b>Chuyển khoản QR · SePay</b><small>Bật hoặc tắt tạo yêu cầu thanh toán mới. Các giao dịch đang chờ vẫn được đối soát.</small></span></label>
      <div className="payment-setting-details"><div><span>Tài khoản nhận</span><b>{bankLabel}</b></div><div><span>Khóa webhook</span><b>{webhookReady ? "Đã cấu hình" : "Chưa cấu hình"}</b></div><div><span>Webhook SePay</span><code>{webhookUrl ?? "Chưa cấu hình NEXT_PUBLIC_APP_URL"}</code></div></div>
      <p className="platform-settings-note">Cấu hình ngân hàng bằng MERCHANT_PLAN_BANK_CODE, MERCHANT_PLAN_ACCOUNT_NUMBER và MERCHANT_PLAN_ACCOUNT_NAME; cấu hình khóa webhook bằng MERCHANT_PLAN_SEPAY_API_KEY trên máy chủ. Sao chép URL webhook vào SePay và dùng cùng khóa. Thay đổi biến môi trường cần khởi động lại ứng dụng.</p>
      {vnpayEnabled === null ? (
        <p className="platform-settings-note">VNPay chưa sẵn sàng: cần chạy migration 202612010009_vnpay_merchant_plan.sql.</p>
      ) : <>
        <input type="hidden" name="vnpay_available" value="1" />
        <label className="payment-setting-switch"><input type="checkbox" name="vnpay_enabled" defaultChecked={vnpayEnabled} /><span><b>Cổng thanh toán VNPay</b><small>Cho phép chủ cửa hàng thanh toán gói bằng thẻ, Internet Banking hoặc QR qua VNPay. Gói chỉ kích hoạt khi VNPay gửi xác nhận (IPN).</small></span></label>
        <div className="payment-setting-details"><div><span>Mã merchant và khóa bí mật</span><b>{vnpayConfigured ? "Đã cấu hình" : "Chưa cấu hình"}</b></div><div><span>IPN URL (đăng ký với VNPay)</span><code>{vnpayIpnUrl ?? "Chưa cấu hình NEXT_PUBLIC_APP_URL"}</code></div></div>
        <p className="platform-settings-note">Cấu hình bằng VNPAY_TMN_CODE, VNPAY_HASH_SECRET và VNPAY_PAYMENT_URL (bỏ trống để dùng sandbox) trên máy chủ. IPN URL phải là HTTPS công khai; đăng ký URL này trong trang quản trị merchant của VNPay.</p>
      </>}
      <ResultToast result={result} message={result?.error ?? result?.success} error={!!result?.error} /><div className="platform-settings-footer"><button type="submit" disabled={pending}>{pending ? "Đang lưu…" : "Lưu cấu hình thanh toán"}</button></div></form>
    <form className="platform-settings-subsection" action={testAction}><h3>Kiểm tra cấu hình</h3><p className="smtp-test-description">Kiểm tra cấu hình nội bộ; thao tác này không tạo giao dịch hoặc kiểm tra kết nối thực tế tới SePay hay VNPay.</p><ResultToast result={test} message={test?.error ?? test?.success} error={!!test?.error} /><div className="platform-settings-footer"><button type="submit" disabled={testing}>{testing ? "Đang kiểm tra…" : "Kiểm tra cấu hình"}</button></div></form>
  </section>;
}
