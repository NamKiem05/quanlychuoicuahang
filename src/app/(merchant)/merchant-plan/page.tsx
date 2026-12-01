import type { Metadata } from "next";
import Link from "next/link";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import { getMerchantContext } from "@/app/(merchant)/dashboard/data";
import { getMerchantPlanStatus, getMerchantTrial, getMerchantPlanWebhookSecret, getPlatformBankAccount, merchantPlanPaymentMethods } from "@/lib/merchant-billing";
import { formatPlanAmount, isPlanFeature, loadServicePlans, monthlyPrice, planByCode, planFeatureLabel, planPeriodLabel, type ServicePlan } from "@/lib/merchant-plans";
import { invoiceCode, invoiceDay, invoiceMoney, invoiceStatusLabel } from "@/lib/admin/invoices";
import { payMerchantPlanWithVnpay, requestMerchantPlan } from "./actions";
import PaymentRefresh from "./payment-refresh";
import CancelPayment from "./cancel-payment";
import PaymentMethodPicker from "./payment-method-picker";
import "./merchant-plan.css";

export const metadata: Metadata = { title: "Gói dịch vụ | Gần Đây" };
export const instant = false;

const messages: Record<string, string> = {
  "store-created": "Đã tạo cửa hàng. Hãy chọn gói hoặc bắt đầu dùng thử để cửa hàng nhận được đơn. Bạn vẫn có thể thiết lập thực đơn trước.",
  "premium-required": "Tính năng này cần một gói còn hiệu lực có tính năng tương ứng.",
  "feature-required": "Tính năng này chưa có trong gói hiện tại. Hãy chọn gói có tính năng này.",
  "invalid-plan": "Hãy chọn một gói dịch vụ hợp lệ.",
  "request-failed": "Chưa tạo được yêu cầu thanh toán. Vui lòng tải lại trang và thử lại.",
  unavailable: "Thanh toán gói dịch vụ hiện chưa sẵn sàng.",
  "payment-cancelled": "Đã hủy yêu cầu thanh toán. Bạn có thể chọn lại gói.",
  "payment-changed": "Trạng thái thanh toán đã thay đổi. Hãy kiểm tra thông tin bên dưới.",
  "cancel-failed": "Chưa hủy được yêu cầu. Vui lòng thử lại sau.",
  "vnpay-unavailable": "Thanh toán qua VNPay hiện chưa sẵn sàng. Bạn có thể chuyển khoản bằng mã QR.",
  "vnpay-failed": "Chưa mở được cổng thanh toán VNPay. Vui lòng thử lại sau.",
  "quote-expiring": "Mức giá nâng cấp sắp hết hạn. Hãy hủy yêu cầu và tạo lại để có giá mới.",
};

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

export default async function MerchantPlanPage({ searchParams }: { searchParams: Promise<{ message?: string; feature?: string }> }) {
  const [{ supabase, userId, store, requestedPlan }, query] = await Promise.all([getMerchantContext(), searchParams]);
  const [pending, planStatus, catalog, owner, cancellationSchema, methods, invoices, trial] = await Promise.all([
    supabase.from("merchant_plan_payments").select("plan, amount_vnd, period_months, transfer_code, upgrade_amount_vnd, upgrade_expires_at").eq("user_id", userId).eq("status", "pending").maybeSingle(),
    getMerchantPlanStatus(supabase),
    // Plans on sale and retired ones (names of current or pending payments); drafts stay hidden.
    loadServicePlans(supabase),
    store ? supabase.rpc("get_store_billing_owner", { requested_store: store.id }).maybeSingle<{ billing_owner_id: string | null }>() : { data: null },
    supabase.from("merchant_plan_payments").select("cancelled_at").eq("user_id", userId).limit(0),
    merchantPlanPaymentMethods(supabase),
    supabase.rpc("my_service_invoices"),
    getMerchantTrial(supabase),
  ]);
  const plans = catalog.plans;
  const onSale = plans.filter((option) => option.status === "active");
  const status = planStatus.status;
  const upgrade = pending.data?.upgrade_expires_at ? pending.data : null;
  const expiredQuote = Boolean(upgrade && !status?.current_plan && !planStatus.error);
  const plan = planByCode(plans, status?.current_plan);
  const nextPlan = planByCode(plans, status?.next_plan);
  const pendingPlan = planByCode(plans, pending.data?.plan);
  const preferredPlan = planByCode(onSale, requestedPlan);
  const paymentAvailability = methods.availability;
  const bank = getPlatformBankAccount();
  // Pending transfers are still matched while SePay is switched off for new requests.
  const existingPaymentReady = Boolean(bank && getMerchantPlanWebhookSecret());
  const paymentReady = methods.sepay || methods.vnpay;
  const billingErrors = [pending.error, planStatus.error, catalog.error, "error" in owner ? owner.error : null];
  const billingAvailable = !billingErrors.some(Boolean);
  const migrationMissing = billingErrors.some((error) =>
    error && ["PGRST205", "PGRST204", "PGRST202", "42P01", "42703", "42883"].includes(error.code)
  );
  const linkedToDifferentAccount = Boolean(store && owner.data?.billing_owner_id !== userId);
  const featureNote = query.message === "feature-required" && isPlanFeature(query.feature)
    ? `“${planFeatureLabel(query.feature)}” chưa có trong gói hiện tại. Hãy chọn gói có tính năng này.` : undefined;
  const message = featureNote ?? (query.message ? messages[query.message] : undefined);

  // During a trial nothing is prorated: any plan bought starts when the trial ends.
  const trialActive = Boolean(plan && trial?.trial_until && trial.trial_plan === plan.code);
  const trialAvailable = trial?.available === true;
  // With a current plan: renew it, upgrade now to a pricier plan, or switch to another plan from the next period.
  const renewal = plan?.status === "active" ? plan : undefined;
  const upgrades = plan && !trialActive ? onSale.filter((option) => option.code !== plan.code && monthlyPrice(option) > monthlyPrice(plan)) : [];
  const switches = plan ? onSale.filter((option) => option.code !== plan.code && (trialActive || monthlyPrice(option) <= monthlyPrice(plan))) : [];
  const trialDays = (option: ServicePlan) => trialAvailable && option.trial_days > 0 ? option.trial_days : 0;

  return (
    <main className="merchant-plan-page">
      <header className="merchant-plan-header">
        <Link className="merchant-plan-back" href={store ? "/dashboard" : "/"}><span aria-hidden="true">←</span> {store ? "Về quản lý cửa hàng" : "Về trang chủ"}</Link>
        <Link className="merchant-plan-back" href="/staff-invitations">Lời mời cửa hàng</Link>
        <form action={signOut}><button className="merchant-plan-signout">Đăng xuất</button></form>
      </header>
      <div className="merchant-plan-heading">
        <span className="merchant-plan-symbol"><SidebarIcon name="payment" /></span>
        <h1>Gói dịch vụ của cửa hàng</h1>
      </div>
      {message && <p className="merchant-plan-notice" role="status">{message}</p>}
      {Array.isArray(invoices.data) && invoices.data.length > 0 && <section id="hoa-don" className="merchant-plan-payment">
        <details><summary>Hóa đơn dịch vụ của tài khoản</summary><ul>
          {invoices.data.map((invoice) => <li key={invoice.invoice_number}>
            <strong>{invoiceCode(invoice.invoice_number)} · {invoice.plan_name}</strong>
            <p>{invoiceStatusLabel(invoice.status)} · Tổng tiền {invoiceMoney(invoice.amount_vnd)} · Đã thu {invoiceMoney(invoice.paid_vnd)} · Còn phải trả {invoiceMoney(invoice.balance_vnd)}</p>
            <p>Phát hành {invoiceDay(invoice.issued_at)} · Hạn {invoiceDay(invoice.due_on)} · Mã chuyển khoản {invoice.transfer_code}</p>
          </li>)}
        </ul></details>
      </section>}
      {invoices.error && invoices.error.code !== "PGRST202" && <p className="merchant-plan-notice" role="status">Chưa tải được hóa đơn của tài khoản.</p>}

      {!billingAvailable ? (
        <>
          <p className="merchant-plan-notice" role="alert">{migrationMissing
            ? "Thanh toán chưa mở vì hệ thống đang chờ cập nhật cơ sở dữ liệu."
            : "Chưa tải được trạng thái thanh toán. Vui lòng tải lại trang."}</p>
          {!store && <PlanOptions plans={onSale} preferredCode={preferredPlan?.code} />}
        </>
      ) : linkedToDifferentAccount ? (
        <p className="merchant-plan-notice">{owner.data?.billing_owner_id ? "Chủ tài khoản đã đăng ký gói sẽ quản lý thanh toán cho cửa hàng." : "Cửa hàng của bạn đang sử dụng quyền truy cập hiện có."}</p>
      ) : (
        <>
          {plan && status?.current_until && (
            <section className="merchant-plan-active" aria-label="Gói đang hoạt động">
              <span className="merchant-plan-active-icon" aria-hidden="true">✓</span>
              <div>
                <h2>{plan.name} {trialActive ? "· đang dùng thử" : "đang hoạt động"}</h2>
                <p>Có hiệu lực đến <strong>{dateFormatter.format(new Date(status.current_until))}</strong></p>
                {nextPlan && status.next_from && <p>Kỳ tiếp theo: <strong>{nextPlan.name}</strong> từ {dateFormatter.format(new Date(status.next_from))}{status.access_until ? ` đến ${dateFormatter.format(new Date(status.access_until))}` : ""}</p>}
                {plan.status === "retired" && <p>Gói này đã ngừng bán: bạn dùng tới hết hạn, sau đó hãy chọn gói khác.</p>}
              </div>
              <Link className="merchant-plan-button" href="/dashboard">{store ? "Mở quản lý cửa hàng" : "Tạo gian hàng"} <span aria-hidden="true">→</span></Link>
            </section>
          )}
          {expiredQuote && <p className="merchant-plan-notice" role="status">Mã nâng cấp đã hết hạn. Nếu đã chuyển khoản, hãy liên hệ hỗ trợ để đối soát.</p>}
          {pending.data && pendingPlan && !expiredQuote ? (
            <section className="merchant-plan-payment">
              <header className="merchant-plan-payment-header">
                <h2>{upgrade ? `Nâng cấp lên ${pendingPlan.name}` : `Thanh toán ${pendingPlan.name} · ${pending.data.period_months} tháng`}</h2>
                <span className="merchant-plan-pending">Chờ thanh toán</span>
              </header>
              {upgrade && <p>Chuyển khoản trước {dateFormatter.format(new Date(upgrade.upgrade_expires_at))}. Sau khi nâng cấp, ngày hết hạn vẫn giữ nguyên.</p>}
              {methods.vnpay || (bank && existingPaymentReady) ? (
                <PaymentMethodPicker
                  amountLabel={formatPlanAmount(upgrade?.upgrade_amount_vnd ?? pending.data.amount_vnd)}
                  vnpay={methods.vnpay ? (
                    <form className="merchant-plan-vnpay" action={payMerchantPlanWithVnpay}>
                      <input type="hidden" name="payment_code" value={pending.data.transfer_code} />
                      <p>Bạn sẽ được chuyển sang cổng VNPay để thanh toán. Gói kích hoạt ngay khi VNPay xác nhận.</p>
                      <button type="submit" className="merchant-plan-button">Thanh toán qua VNPay <span aria-hidden="true">→</span></button>
                    </form>
                  ) : undefined}
                  transfer={bank && existingPaymentReady ? (
                    <>
                      <BankTransferQr details={{ ...bank, amount: upgrade?.upgrade_amount_vnd ?? pending.data.amount_vnd, reference: pending.data.transfer_code }} />
                      <p className="merchant-plan-method-note">Gói tự kích hoạt khi hệ thống xác nhận đúng số tiền và nội dung chuyển khoản.</p>
                    </>
                  ) : undefined}
                />
              ) : (
                <p>Thông tin thanh toán hiện chưa sẵn sàng. Nếu đã chuyển khoản, hãy kiểm tra trạng thái bên dưới.</p>
              )}
              <div className="merchant-plan-payment-actions">
                <p role="status">Đã thanh toán? Trang tự kiểm tra trạng thái mỗi vài giây.</p>
                <div>
                  <PaymentRefresh />
                  {!cancellationSchema.error && <CancelPayment paymentCode={pending.data.transfer_code} />}
                </div>
              </div>
            </section>
          ) : paymentReady ? (
            <section aria-label={plan ? "Gia hạn hoặc đổi gói" : "Chọn gói dịch vụ"}>
              <p className="merchant-plan-intro">{plan ? "Gia hạn, nâng cấp ngay hoặc chọn gói khác cho kỳ tiếp theo." : store ? "Chọn gói dịch vụ để gia hạn cửa hàng." : "Chọn gói và thanh toán kỳ đầu tiên để mở quyền tạo gian hàng."}</p>
              {!plan && !onSale.length && <p className="merchant-plan-notice" role="status">Hiện chưa có gói nào đang mở bán. Vui lòng quay lại sau.</p>}
              <div className="merchant-plan-grid">
                {!plan && onSale.map((option) => (
                  <PlanCard key={option.code} option={option} preferred={option.code === preferredPlan?.code}
                    note={trialDays(option) ? `Dùng thử miễn phí ${trialDays(option)} ngày, không cần chuyển khoản. Sau đó thanh toán để dùng tiếp.` : undefined}>
                    <PlanButton code={option.code} label={trialDays(option) ? `Dùng thử miễn phí ${trialDays(option)} ngày` : `Chọn ${option.name}`} />
                  </PlanCard>
                ))}
                {renewal && (
                  <PlanCard option={renewal} preferred={false} note={trialActive ? `Thanh toán ${renewal.billing_months} tháng để dùng tiếp, bắt đầu khi hết thời gian dùng thử.` : `Gia hạn thêm ${renewal.billing_months} tháng, tính từ ngày hết hạn hiện tại.`}>
                    <PlanButton code={renewal.code} label={trialActive ? "Thanh toán để dùng tiếp" : methods.sepay ? "Tạo mã QR gia hạn" : "Gia hạn"} />
                  </PlanCard>
                )}
                {upgrades.map((option) => (
                  <PlanCard key={option.code} option={option} preferred={false} note="Nâng cấp ngay: trả phần chênh lệch theo thời gian còn lại, giữ nguyên ngày hết hạn.">
                    <PlanButton code={option.code} label={`Nâng cấp lên ${option.name}`} />
                  </PlanCard>
                ))}
                {switches.map((option) => (
                  <PlanCard key={option.code} option={option} preferred={false} note={trialActive ? "Bắt đầu khi hết thời gian dùng thử." : "Áp dụng từ kỳ tiếp theo, khi gói hiện tại hết hạn."}>
                    <PlanButton code={option.code} label={`Chuyển sang ${option.name} từ kỳ sau`} />
                  </PlanCard>
                ))}
              </div>
            </section>
          ) : (
            <>
              <p className="merchant-plan-notice" role="status">{paymentAvailability.error ? "Chưa kiểm tra được trạng thái thanh toán. Vui lòng thử lại sau." : !paymentAvailability.enabled ? "Thanh toán mới hiện đang tạm dừng." : "Thanh toán đang chờ cấu hình (chuyển khoản SePay hoặc VNPay)."}</p>
              {!plan && <PlanOptions plans={onSale} preferredCode={preferredPlan?.code} />}
            </>
          )}
        </>
      )}
    </main>
  );
}

function PlanOptions({ plans, preferredCode }: { plans: ServicePlan[]; preferredCode?: string }) {
  return (
    <div className="merchant-plan-grid">
      {plans.map((option) => (
        <PlanCard option={option} preferred={option.code === preferredCode} key={option.code} />
      ))}
    </div>
  );
}

function PlanButton({ code, label }: { code: string; label: string }) {
  return (
    <form action={requestMerchantPlan}>
      <input type="hidden" name="plan" value={code} />
      <button className="merchant-plan-button" type="submit">{label} <span aria-hidden="true">→</span></button>
    </form>
  );
}

function PlanCard({ option, preferred, note, children }: {
  option: ServicePlan;
  preferred: boolean;
  note?: string;
  children?: React.ReactNode;
}) {
  // Highlights written by the admin; without them, list the paid features the plan unlocks.
  const lines = option.highlights.length ? option.highlights : option.features.map(planFeatureLabel);
  return (
    <article className="merchant-plan-card" data-plan={option.code} data-tone={option.features.length ? "premium" : "standard"} data-preferred={preferred}>
      <div className="merchant-plan-card-top">
        <span className="merchant-plan-card-icon"><SidebarIcon name={option.features.length ? "promotions" : "store"} /></span>
        {preferred && <span className="merchant-plan-preferred">Đã chọn khi đăng ký</span>}
      </div>
      <h2>{option.name}</h2>
      <p className="merchant-plan-price"><strong>{formatPlanAmount(option.price_vnd)}</strong><span>{planPeriodLabel(option.billing_months)}</span></p>
      {option.description && <p>{option.description}</p>}
      {note && <p>{note}</p>}
      {lines.length > 0 && <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>}
      {children}
    </article>
  );
}
