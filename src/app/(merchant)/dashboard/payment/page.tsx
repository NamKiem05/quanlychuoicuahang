import type { Metadata } from "next";
import { banks } from "@viet-qr/core";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import SePayAutoConfirmSetup from "../store/sepay-auto-confirm-setup";
import { dashboardMessages, requireDashboardPage } from "../data";
import PaymentAccountForm from "./payment-account-form";
import "./payment.css";

export const metadata: Metadata = { title: "Thanh toán | Quản lý cửa hàng" };

/** Last four digits only, for the status strip. */
function maskAccount(accountNumber: string) {
  return accountNumber.length > 4 ? `•••• ${accountNumber.slice(-4)}` : accountNumber;
}

export default async function MerchantPaymentPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, membership, store }, query] = await Promise.all([requireDashboardPage("/dashboard/payment"), searchParams]);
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
  const owner = membership.role === "owner";
  const qrEnabled = Boolean(paymentSettings?.is_enabled);
  const bankShortName = banks.find((bank) => bank.code === paymentSettings?.bank_code)?.name ?? paymentSettings?.bank_name;
  const autoConfirm = sepayConnection?.enabled ? "on" : sepayConnection?.has_key ? "waiting" : "off";

  return (
    <main className="admin-content pay-page">
      <header className="pay-header">
        <div className="dashboard-kicker">CỬA HÀNG / THANH TOÁN</div>
        <h1 className="admin-page-title">Thanh toán</h1>
        <p className="dashboard-intro">Tài khoản nhận tiền và cách xác nhận chuyển khoản cho {store.name}.</p>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <ul className="pay-status" aria-label="Tình trạng thanh toán">
        <li className={qrEnabled ? "is-good" : "is-muted"}>
          <span className="pay-status-dot" aria-hidden="true" />
          <div><small>Thanh toán QR</small><b>{qrEnabled ? "Đang bật" : "Đang tắt"}</b></div>
        </li>
        <li className={paymentSettings ? "is-good" : "is-warn"}>
          <span className="pay-status-dot" aria-hidden="true" />
          <div><small>Tài khoản nhận tiền</small><b>{paymentSettings ? `${bankShortName} · ${maskAccount(paymentSettings.account_number)}` : "Chưa thiết lập"}</b></div>
        </li>
        <li className={autoConfirm === "on" ? "is-good" : autoConfirm === "waiting" ? "is-warn" : "is-muted"}>
          <span className="pay-status-dot" aria-hidden="true" />
          <div><small>Tự xác nhận (SePay)</small><b>{autoConfirm === "on" ? "Đang bật" : autoConfirm === "waiting" ? "Chờ webhook" : "Chưa kết nối"}</b></div>
        </li>
      </ul>

      <section className="pay-card" id="payment-settings">
        <div className="pay-card-heading">
          <span className="pay-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10h18M5 10v8m4.5-8v8m5-8v8M19 10v8M3 21h18M12 3l9 5H3z" /></svg>
          </span>
          <div>
            <h2>Tài khoản nhận tiền</h2>
            <p>Tiền khách chuyển khoản về thẳng tài khoản ngân hàng của cửa hàng, nền tảng không giữ tiền.</p>
          </div>
        </div>
        {owner ? (
          <PaymentAccountForm
            storeId={store.id}
            banks={banks.map(({ code, name, fullName }) => ({ code, name, fullName })).sort((a, b) => a.name.localeCompare(b.name, "vi"))}
            initial={{
              bankCode: paymentSettings?.bank_code ?? "",
              accountNumber: paymentSettings?.account_number ?? "",
              accountName: paymentSettings?.account_name ?? "",
              enabled: qrEnabled,
            }}
          />
        ) : (
          <div className="pay-readonly">
            {paymentSettings ? (
              <dl>
                <div><dt>Ngân hàng</dt><dd>{paymentSettings.bank_name}</dd></div>
                <div><dt>Số tài khoản</dt><dd className="pay-mono">{paymentSettings.account_number}</dd></div>
                <div><dt>Chủ tài khoản</dt><dd>{paymentSettings.account_name}</dd></div>
              </dl>
            ) : <p>Cửa hàng chưa thiết lập tài khoản nhận tiền.</p>}
            <p className="pay-hint">Chỉ chủ cửa hàng mới có thể thay đổi tài khoản nhận tiền.</p>
          </div>
        )}
      </section>

      <section className="pay-card">
        <div className="pay-card-heading">
          <span className="pay-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
          </span>
          <div>
            <h2>Tự xác nhận khi nhận được tiền</h2>
            <p>Kết nối SePay để đơn chuyển khoản tự chuyển sang &quot;đã thanh toán&quot;. Chưa kết nối thì bạn vẫn xác nhận thủ công trong trang Đơn hàng.</p>
          </div>
        </div>
        {owner ? (
          <SePayAutoConfirmSetup storeId={store.id} hasKey={Boolean(sepayConnection?.has_key)} enabled={Boolean(sepayConnection?.enabled)} qrEnabled={qrEnabled} />
        ) : (
          <p className="pay-hint">{sepayConnection?.enabled ? "Tự xác nhận thanh toán QR đang bật." : "Thanh toán QR đang được xác nhận thủ công."} Chỉ chủ cửa hàng mới có thể thiết lập kết nối.</p>
        )}
      </section>
    </main>
  );
}
