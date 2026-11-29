import type { Metadata } from "next";
import { banks } from "@viet-qr/core";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import SePayAutoConfirmSetup from "../store/sepay-auto-confirm-setup";
import { updateStorePaymentSettings } from "../actions";
import { dashboardMessages, getMerchantContext } from "../data";

export const metadata: Metadata = { title: "Thanh toán | Quản lý cửa hàng" };

export default async function MerchantPaymentPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, membership, store }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store || !membership) redirect("/dashboard");

  const [{ data: paymentSettings }, { data: sepayStatus }] = await Promise.all([
    supabase
      .from("store_payment_methods")
      .select("bank_code, bank_name, account_number, account_name, is_enabled")
      .eq("store_id", store.id)
      .maybeSingle(),
    supabase.rpc("get_store_sepay_webhook_status", { requested_store_id: store.id }),
  ]);
  const sepayConnection = sepayStatus as unknown as { has_key?: boolean; enabled?: boolean } | null;
  const message = query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content merchant-payment-page">
      <div className="dashboard-kicker">THIẾT LẬP THANH TOÁN</div>
      <h1 className="admin-page-title">Thanh toán</h1>
      <p className="dashboard-intro">Cấu hình tài khoản nhận tiền và xác nhận chuyển khoản cho {store.name}.</p>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <section className="dashboard-card payment-settings-card" id="payment-settings">
        <div className="dashboard-card-heading">
          <div><span className="card-number">₫</span><h2>Thanh toán QR</h2></div>
          <p>Khoản chuyển sẽ về thẳng tài khoản ngân hàng của cửa hàng.</p>
        </div>
        {membership.role === "owner" ? (
          <form className="dashboard-form payment-settings-form" action={updateStorePaymentSettings}>
            <input type="hidden" name="__active_store_id" value={store.id} />
            <label>Ngân hàng<select name="bank_code" required defaultValue={paymentSettings?.bank_code ?? ""}>
              <option value="" disabled>Chọn ngân hàng</option>
              {banks.slice().sort((a, b) => a.fullName.localeCompare(b.fullName, "vi")).map((bank) => (
                <option value={bank.code} key={bank.code}>{bank.fullName} ({bank.code})</option>
              ))}
            </select></label>
            <label>Số tài khoản<input name="account_number" required inputMode="numeric" pattern="[0-9]{6,30}" maxLength={30} defaultValue={paymentSettings?.account_number ?? ""} placeholder="Nhập số tài khoản" /></label>
            <label>Tên chủ tài khoản<input name="account_name" required minLength={2} maxLength={100} defaultValue={paymentSettings?.account_name ?? ""} placeholder="Ví dụ: NGUYEN VAN A" /></label>
            <label>Trạng thái<select name="is_enabled" defaultValue={paymentSettings?.is_enabled ? "true" : "false"}>
              <option value="true">Bật thanh toán QR</option>
              <option value="false">Tạm tắt thanh toán QR</option>
            </select></label>
            <p className="dashboard-help">Mỗi đơn có mã QR riêng gồm số tiền và nội dung chuyển khoản. Nếu chưa kết nối webhook, cửa hàng vẫn có thể xác nhận thanh toán thủ công trong trang Đơn hàng.</p>
            <button className="secondary-submit" type="submit">Lưu phương thức thanh toán</button>
          </form>
        ) : (
          <div className="payment-settings-summary">
            <p>{paymentSettings?.is_enabled ? "Thanh toán QR đang bật." : "Thanh toán QR đang tắt."}</p>
            {paymentSettings && <dl><div><dt>Ngân hàng</dt><dd>{paymentSettings.bank_name}</dd></div><div><dt>Số tài khoản</dt><dd>{paymentSettings.account_number}</dd></div><div><dt>Chủ tài khoản</dt><dd>{paymentSettings.account_name}</dd></div></dl>}
            <p className="dashboard-help">Chỉ chủ cửa hàng mới có thể thay đổi tài khoản nhận tiền.</p>
          </div>
        )}
        {membership.role === "owner" ? (
          <SePayAutoConfirmSetup
            storeId={store.id}
            hasKey={Boolean(sepayConnection?.has_key)}
            enabled={Boolean(sepayConnection?.enabled)}
            qrEnabled={Boolean(paymentSettings?.is_enabled)}
          />
        ) : (
          <p className="dashboard-help">{sepayConnection?.enabled ? "Tự xác nhận thanh toán QR đang bật." : "Thanh toán QR đang chờ cửa hàng xác nhận thủ công."} Chỉ chủ cửa hàng mới có thể thiết lập kết nối.</p>
        )}
      </section>
    </main>
  );
}
