"use client";

import { checkPaymentConfiguration, savePaymentSettings } from "./actions";
import SettingForm from "../setting-form";
import { SettingCard, SettingSwitch, SettingUrl } from "../setting-parts";

const Ready = ({ ok }: { ok: boolean }) => <span className={`ui-badge ${ok ? "ui-badge-success" : "ui-badge-warning"}`}>{ok ? "Đã cấu hình" : "Chưa cấu hình"}</span>;

export default function PaymentForm({ enabled, bankLabel, webhookUrl, webhookReady, vnpayEnabled, vnpayConfigured, vnpayIpnUrl }: {
  enabled: boolean;
  bankLabel: string | null;
  webhookUrl: string | null;
  webhookReady: boolean;
  /** null until migration 202612010009 adds the VNPay switch. */
  vnpayEnabled: boolean | null;
  vnpayConfigured: boolean;
  vnpayIpnUrl: string | null;
}) {
  return <div className="al-columns">
    <div>
      <SettingCard title="Cách chủ cửa hàng trả tiền gói" note="Bật hoặc tắt từng cách thanh toán gói dịch vụ GrowDesk.">
        <SettingForm action={savePaymentSettings} submit="Lưu cấu hình thanh toán">
          <SettingSwitch name="sepay_enabled" checked={enabled} title="Chuyển khoản QR qua SePay" note="Khi tắt, chủ cửa hàng không tạo được yêu cầu chuyển khoản mới. Giao dịch đang chờ vẫn được đối soát." />
          {vnpayEnabled === null ? <p className="ui-note">VNPay chưa sẵn sàng: cần chạy migration 202612010009_vnpay_merchant_plan.sql.</p> : <>
            <input type="hidden" name="vnpay_available" value="1" />
            <SettingSwitch name="vnpay_enabled" checked={vnpayEnabled} title="Cổng thanh toán VNPay" note="Trả bằng thẻ, Internet Banking hoặc QR. Gói chỉ kích hoạt khi VNPay gửi xác nhận (IPN)." />
          </>}
        </SettingForm>
      </SettingCard>
      <SettingCard title="Kiểm tra cấu hình" note="Chỉ kiểm tra máy chủ đã đủ khóa chưa. Không tạo giao dịch và không gọi tới SePay hay VNPay.">
        <SettingForm action={checkPaymentConfiguration} submit="Kiểm tra cấu hình" pendingLabel="Đang kiểm tra…" quiet />
      </SettingCard>
    </div>
    <div>
      <SettingCard title="SePay">
        <dl className="al-fields ps-stack">
          <div><dt>Tài khoản nhận tiền</dt><dd>{bankLabel ?? "Chưa cấu hình"}</dd></div>
          <div><dt>Khóa webhook</dt><dd><Ready ok={webhookReady} /></dd></div>
          <SettingUrl label="URL webhook, dán vào SePay" url={webhookUrl} />
        </dl>
        <p className="ui-note ps-after">Đặt trên máy chủ: <code>MERCHANT_PLAN_BANK_CODE</code>, <code>MERCHANT_PLAN_ACCOUNT_NUMBER</code>, <code>MERCHANT_PLAN_ACCOUNT_NAME</code> và <code>MERCHANT_PLAN_SEPAY_API_KEY</code>. SePay phải dùng cùng khóa. Đổi biến xong cần khởi động lại ứng dụng.</p>
      </SettingCard>
      {vnpayEnabled !== null && <SettingCard title="VNPay">
        <dl className="al-fields ps-stack">
          <div><dt>Mã merchant và khóa bí mật</dt><dd><Ready ok={vnpayConfigured} /></dd></div>
          <SettingUrl label="IPN URL, đăng ký với VNPay" url={vnpayIpnUrl} />
        </dl>
        <p className="ui-note ps-after">Đặt trên máy chủ: <code>VNPAY_TMN_CODE</code>, <code>VNPAY_HASH_SECRET</code> và <code>VNPAY_PAYMENT_URL</code> (bỏ trống để dùng sandbox). IPN URL phải là HTTPS công khai.</p>
      </SettingCard>}
    </div>
  </div>;
}
