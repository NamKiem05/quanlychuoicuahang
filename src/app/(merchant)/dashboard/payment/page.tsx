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
    <main className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Thanh toán</h1>
          <p className="ui-page-meta">Tài khoản nhận tiền chuyển khoản và cách đơn tự chuyển sang đã thanh toán.</p>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <dl className="ui-card pay-status" aria-label="Tình trạng thanh toán">
        <div><dt>Thanh toán QR</dt><dd><span className={`ui-badge${qrEnabled ? " ui-badge-success" : ""}`}>{qrEnabled ? "Đang bật" : "Đang tắt"}</span></dd></div>
        <div><dt>Tài khoản nhận tiền</dt><dd>{paymentSettings ? `${bankShortName} · ${maskAccount(paymentSettings.account_number)}` : <span className="ui-badge ui-badge-warning">Chưa thiết lập</span>}</dd></div>
        <div><dt>Tự xác nhận (SePay)</dt><dd><span className={`ui-badge${autoConfirm === "on" ? " ui-badge-success" : autoConfirm === "waiting" ? " ui-badge-warning" : ""}`}>{autoConfirm === "on" ? "Đang bật" : autoConfirm === "waiting" ? "Chờ SePay gửi thử" : "Chưa kết nối"}</span></dd></div>
      </dl>

      <section className="ui-card" id="payment-settings">
        <div className="ui-card-head"><div><h2>Tài khoản nhận tiền</h2><p>Tiền khách chuyển khoản về thẳng tài khoản ngân hàng của cửa hàng, GrowDesk không giữ tiền.</p></div></div>
        {owner ? (
          <PaymentAccountForm
            storeId={store.id}
            hasKey={Boolean(sepayConnection?.has_key)}
            banks={banks.map(({ code, name, fullName }) => ({ code, name, fullName })).sort((a, b) => a.name.localeCompare(b.name, "vi"))}
            initial={{
              bankCode: paymentSettings?.bank_code ?? "",
              accountNumber: paymentSettings?.account_number ?? "",
              accountName: paymentSettings?.account_name ?? "",
              enabled: qrEnabled,
            }}
          />
        ) : (
          <>
            {paymentSettings ? (
              <dl className="pay-details">
                <div><dt>Ngân hàng</dt><dd>{paymentSettings.bank_name}</dd></div>
                <div><dt>Số tài khoản</dt><dd>{paymentSettings.account_number}</dd></div>
                <div><dt>Chủ tài khoản</dt><dd>{paymentSettings.account_name}</dd></div>
              </dl>
            ) : <p className="ui-empty">Cửa hàng chưa thiết lập tài khoản nhận tiền.</p>}
            <p className="ui-note pay-after">Chỉ chủ cửa hàng mới thay đổi được tài khoản nhận tiền.</p>
          </>
        )}
      </section>

      <section className="ui-card" id="sepay-setup">
        <div className="ui-card-head"><div><h2>Tự xác nhận khi nhận được tiền</h2><p>Kết nối SePay để đơn chuyển khoản tự chuyển sang &quot;đã thanh toán&quot;. Chưa kết nối thì bạn vẫn xác nhận thủ công trong trang Đơn hàng.</p></div></div>
        {owner ? (
          <SePayAutoConfirmSetup storeId={store.id} hasKey={Boolean(sepayConnection?.has_key)} enabled={Boolean(sepayConnection?.enabled)} qrEnabled={qrEnabled} />
        ) : (
          <p className="ui-note">{sepayConnection?.enabled ? "Tự xác nhận thanh toán QR đang bật." : "Thanh toán QR đang được xác nhận thủ công."} Chỉ chủ cửa hàng mới thiết lập được kết nối.</p>
        )}
      </section>
    </main>
  );
}
