import type { Metadata } from "next";
import Link from "next/link";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import { getMerchantContext } from "@/app/(merchant)/dashboard/data";
import { getMerchantPlanStatus, getMerchantTrial, getMerchantPlanWebhookSecret, getPlatformBankAccount, merchantPlanPaymentMethods } from "@/lib/merchant-billing";
import { formatPlanAmount, isPlanFeature, loadServicePlans, monthlyPrice, planByCode, planFeatureLabel, planPeriodLabel, type ServicePlan } from "@/lib/merchant-plans";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { invoiceCode, invoiceDay, invoiceMoney, invoiceStatusLabel } from "@/lib/admin/invoices";
import { payMerchantPlanWithVnpay, requestMerchantPlan } from "./actions";
import PaymentRefresh from "./payment-refresh";
import CancelPayment from "./cancel-payment";
import PaymentMethodPicker, { LockIcon, ReceiptIcon, ShieldIcon, WalletIcon } from "./payment-method-picker";
import PlanPeriodTabs from "./plan-period-tabs";
import PaymentResult from "./payment-result";
import "./merchant-plan.css";
import "./payment-result.css";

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

export default async function MerchantPlanPage({ searchParams }: { searchParams: Promise<{ message?: string; feature?: string; pay?: string }> }) {
  const [{ supabase, userId, store, requestedPlan }, query] = await Promise.all([getMerchantContext(), searchParams]);
  const [pending, planStatus, catalog, owner, cancellationSchema, methods, invoices, trial, { settings }] = await Promise.all([
    supabase.from("merchant_plan_payments").select("plan, amount_vnd, period_months, transfer_code, upgrade_amount_vnd, upgrade_expires_at").eq("user_id", userId).eq("status", "pending").maybeSingle(),
    getMerchantPlanStatus(supabase),
    // Plans on sale and retired ones (names of current or pending payments); drafts stay hidden.
    loadServicePlans(supabase),
    store ? supabase.rpc("get_store_billing_owner", { requested_store: store.id }).maybeSingle<{ billing_owner_id: string | null }>() : { data: null },
    supabase.from("merchant_plan_payments").select("cancelled_at").eq("user_id", userId).limit(0),
    merchantPlanPaymentMethods(supabase),
    supabase.rpc("my_service_invoices"),
    getMerchantTrial(supabase),
    getPlatformSettings(),
  ]);
  const plans = catalog.plans;

  // Back on the QR screen once the transfer was matched (the page refreshes itself): step 3.
  if (query.pay === "qr" && !pending.data && !pending.error) {
    const { data: paid } = await supabase.from("merchant_plan_payments")
      .select("plan, amount_vnd, upgrade_amount_vnd, received_amount_vnd, transfer_code, paid_at, valid_from, valid_until")
      .eq("user_id", userId).eq("status", "approved").not("sepay_transaction_id", "is", null)
      .gte("paid_at", recentPaymentSince()).order("paid_at", { ascending: false }).limit(1).maybeSingle();
    const paidPlan = paid ? planByCode(plans, paid.plan) : undefined;
    if (paid) return (
      <PaymentResult
        tone="success"
        title="Thanh toán thành công"
        detail="Hệ thống đã nhận tiền chuyển khoản và kích hoạt gói dịch vụ. Cảm ơn bạn!"
        amountVnd={paid.received_amount_vnd ?? paid.upgrade_amount_vnd ?? paid.amount_vnd}
        plan={paidPlan ? { name: paidPlan.name, validFrom: paid.valid_from, validUntil: paid.valid_until } : null}
        statusLabel="Đã kích hoạt"
        rows={[
          { label: "Mã thanh toán", value: paid.transfer_code },
          ...(paid.paid_at ? [{ label: "Thời gian", value: dateFormatter.format(new Date(paid.paid_at)) }] : []),
          { label: "Phương thức", value: "Chuyển khoản QR" },
        ]}
        actions={<>
          <Link className="vnpay-result-primary" href="/dashboard">{store ? "Mở quản lý cửa hàng" : "Tạo gian hàng"}</Link>
          <Link className="vnpay-result-secondary" href="/merchant-plan">Về trang gói dịch vụ</Link>
          {/* Invoices are issued by an admin; the link only when this payment has one. */}
          {Array.isArray(invoices.data) && invoices.data.some((invoice) => invoice.transfer_code === paid.transfer_code) && <Link className="vnpay-result-link" href="/merchant-plan#hoa-don">Xem hóa đơn dịch vụ</Link>}
        </>}
      />
    );
  }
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
  // The pending payment is shown as a checkout (steps, methods, order summary) when it can be paid.
  const checkout = Boolean(billingAvailable && !linkedToDifferentAccount && pending.data && pendingPlan && !expiredQuote);
  // "Thanh toán ngay" with the QR method opens ?pay=qr: the bank QR of the pending payment.
  const qrScreen = checkout && query.pay === "qr" && Boolean(bank && existingPaymentReady);
  const trialDays = (option: ServicePlan) => trialAvailable && option.trial_days > 0 ? option.trial_days : 0;

  return (
    <main className="merchant-plan-page">
      <header className="merchant-plan-header">
        <Link className="merchant-plan-back" href={store ? "/dashboard" : "/"}><span aria-hidden="true">←</span> {store ? "Về quản lý cửa hàng" : "Về trang chủ"}</Link>
        <Link className="merchant-plan-back" href="/staff-invitations">Lời mời cửa hàng</Link>
        <form action={signOut}><button className="merchant-plan-signout">Đăng xuất</button></form>
      </header>
      {checkout ? (
        <div className="plan-checkout-heading">
          <ol className="plan-checkout-steps" aria-label="Các bước đăng ký gói">
            <li data-state="done"><span aria-hidden="true">✓</span>Chọn gói dịch vụ</li>
            <li data-state="current" aria-current="step"><span>2</span>Thanh toán</li>
            <li><span>3</span>Hoàn tất</li>
          </ol>
          <h1><WalletIcon /> {upgrade ? "Nâng cấp gói dịch vụ" : "Thanh toán gói dịch vụ"}</h1>
          <p>{qrScreen ? "Quét mã bằng ứng dụng ngân hàng để" : "Chọn phương thức thanh toán phù hợp để"} hoàn tất {upgrade ? "nâng cấp" : "đăng ký"} gói.</p>
        </div>
      ) : (
        <div className="merchant-plan-heading">
          <span className="merchant-plan-kicker"><SidebarIcon name="layers" /> Dịch vụ {(settings ?? defaultPlatformSettings).platform_name}</span>
          <h1>{pending.data ? <>Hoàn tất thanh toán <em>gói dịch vụ</em></> : plan ? <>Gia hạn hoặc <em>nâng cấp gói</em></> : <>Bảng giá <em>dịch vụ</em></>}</h1>
          {!pending.data && <p>{plan ? "Gia hạn, nâng cấp ngay hoặc chọn gói khác cho kỳ tiếp theo." : "Chọn gói phù hợp với nhu cầu của bạn và bắt đầu nhận đơn ngay hôm nay."}</p>}
        </div>
      )}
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
          {plan && status?.current_until && !checkout && (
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
          {pending.data && pendingPlan && !expiredQuote ? (() => {
            const amount = upgrade?.upgrade_amount_vnd ?? pending.data.amount_vnd;
            const summary = (
              <dl className="plan-checkout-lines">
                <div><dt>Gói dịch vụ</dt><dd><span className="plan-checkout-plan">{pendingPlan.name}</span></dd></div>
                {upgrade ? <>
                  <div><dt>Giá gói mới</dt><dd>{formatPlanAmount(pending.data.amount_vnd)} {planPeriodLabel(pending.data.period_months)}</dd></div>
                  <div><dt>Áp dụng đến</dt><dd>{dateFormatter.format(new Date(upgrade.upgrade_expires_at))}</dd></div>
                  <div className="plan-checkout-note"><dt className="sr-only">Cách tính</dt><dd>Phần chênh lệch giữa hai gói, tính theo số ngày còn lại. Ngày hết hạn giữ nguyên.</dd></div>
                </> : <>
                  <div><dt>Thời hạn</dt><dd>{pending.data.period_months} tháng</dd></div>
                  <div><dt>Giá gói</dt><dd><b>{formatPlanAmount(pending.data.amount_vnd)}</b></dd></div>
                </>}
                <div><dt>Mã thanh toán</dt><dd><code>{pending.data.transfer_code}</code></dd></div>
                <div className="plan-checkout-total"><dt>Thành tiền</dt><dd>{formatPlanAmount(amount)}</dd></div>
              </dl>
            );
            // Checkout: no visible box. The page still checks every few seconds (step 3 opens by itself),
            // and a small link cancels the request so another plan can be chosen.
            const checkoutFooter = <>
              <PaymentRefresh silent />
              {!cancellationSchema.error && (
                // A div, not a p: CancelPayment renders a <form>, which HTML does not allow inside <p>.
                <div className="plan-checkout-change-line">Muốn chọn gói khác? <CancelPayment paymentCode={pending.data.transfer_code} label="Đổi gói" /></div>
              )}
            </>;
            const footer = (
              <div className="plan-checkout-footer">
                <p role="status">Đã thanh toán? Trang tự kiểm tra trạng thái mỗi vài giây.</p>
                <div>
                  <PaymentRefresh />
                  {!cancellationSchema.error && <CancelPayment paymentCode={pending.data.transfer_code} />}
                </div>
              </div>
            );
            if (qrScreen && bank) return (
              <div className="plan-checkout-grid">
                <section className="plan-checkout-card plan-checkout-qr" aria-labelledby="plan-checkout-qr-title">
                  <h2 id="plan-checkout-qr-title" className="plan-checkout-card-title"><WalletIcon /> Quét mã QR để thanh toán</h2>
                  <BankTransferQr details={{ ...bank, amount, reference: pending.data.transfer_code }} />
                  <ol className="plan-checkout-qr-steps">
                    <li>Mở ứng dụng ngân hàng và chọn quét mã QR.</li>
                    <li>Kiểm tra số tiền và nội dung chuyển khoản đã điền sẵn, rồi xác nhận.</li>
                    <li>Gói tự kích hoạt khi hệ thống nhận được tiền, trang này tự cập nhật.</li>
                  </ol>
                  <Link className="plan-checkout-back" href="/merchant-plan"><span aria-hidden="true">←</span> Chọn phương thức khác</Link>
                </section>
                <aside className="plan-checkout-card plan-checkout-summary" aria-label="Thông tin đơn hàng">
                  <h2 className="plan-checkout-card-title"><ReceiptIcon /> Thông tin đơn hàng</h2>
                  {summary}
                  <p className="plan-checkout-secure"><ShieldIcon /> Giao dịch an toàn &amp; bảo mật</p>
                  {checkoutFooter}
                </aside>
              </div>
            );
            return methods.vnpay || (bank && existingPaymentReady) ? (
              <PaymentMethodPicker
                summary={summary}
                footer={checkoutFooter}
                vnpay={methods.vnpay ? (
                  <form action={payMerchantPlanWithVnpay}>
                    <input type="hidden" name="payment_code" value={pending.data.transfer_code} />
                    <button type="submit" className="plan-checkout-pay"><LockIcon /> Thanh toán ngay</button>
                    <p className="plan-checkout-hint">Bạn sẽ được chuyển sang cổng VNPay. Gói kích hoạt ngay khi VNPay xác nhận.</p>
                  </form>
                ) : undefined}
                transfer={bank && existingPaymentReady ? (
                  <>
                    <Link className="plan-checkout-pay" href="/merchant-plan?pay=qr"><LockIcon /> Thanh toán ngay</Link>
                    <p className="plan-checkout-hint">Mã QR chuyển khoản sẽ hiện ở bước tiếp theo, đã điền sẵn số tiền và nội dung.</p>
                  </>
                ) : undefined}
              />
            ) : (
              <section className="merchant-plan-payment">
                <p>Thông tin thanh toán hiện chưa sẵn sàng. Nếu đã chuyển khoản, hãy kiểm tra trạng thái bên dưới.</p>
                {footer}
              </section>
            );
          })() : paymentReady ? (
            <section aria-label={plan ? "Gia hạn hoặc đổi gói" : "Chọn gói dịch vụ"}>
              {!plan && !store && <p className="merchant-plan-intro">Chọn gói và thanh toán kỳ đầu tiên để mở quyền tạo gian hàng.</p>}
              {!plan && !onSale.length && <p className="merchant-plan-notice" role="status">Hiện chưa có gói nào đang mở bán. Vui lòng quay lại sau.</p>}
              <PlanCatalog entries={plan ? [
                ...(renewal ? [{
                  option: renewal, badge: "Gói hiện tại",
                  note: trialActive ? `Thanh toán ${renewal.billing_months} tháng để dùng tiếp, bắt đầu khi hết thời gian dùng thử.` : `Gia hạn thêm ${renewal.billing_months} tháng, tính từ ngày hết hạn hiện tại.`,
                  action: <PlanButton code={renewal.code} label={trialActive ? "Thanh toán để dùng tiếp" : methods.sepay ? "Tạo mã QR gia hạn" : "Gia hạn"} />,
                }] : []),
                ...upgrades.map((option) => ({
                  option, note: "Nâng cấp ngay: trả phần chênh lệch theo thời gian còn lại, giữ nguyên ngày hết hạn.",
                  action: <PlanButton code={option.code} label={`Nâng cấp lên ${option.name}`} />,
                })),
                ...switches.map((option) => ({
                  option, note: trialActive ? "Bắt đầu khi hết thời gian dùng thử." : "Áp dụng từ kỳ tiếp theo, khi gói hiện tại hết hạn.",
                  action: <PlanButton code={option.code} label={`Chuyển sang ${option.name} từ kỳ sau`} />,
                })),
              ] : onSale.map((option) => ({
                option, badge: option.code === preferredPlan?.code ? "Đã chọn khi đăng ký" : undefined,
                note: trialDays(option) ? `Dùng thử miễn phí ${trialDays(option)} ngày, không cần chuyển khoản. Sau đó thanh toán để dùng tiếp.` : undefined,
                action: <PlanButton code={option.code} label={trialDays(option) ? `Dùng thử miễn phí ${trialDays(option)} ngày` : `Chọn ${option.name}`} />,
              }))} />
              <PlanAssurances />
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

/** Plans shown without a buy button (payments closed or not loaded). */
function PlanOptions({ plans, preferredCode }: { plans: ServicePlan[]; preferredCode?: string }) {
  return <PlanCatalog entries={plans.map((option) => ({ option, badge: option.code === preferredCode ? "Đã chọn khi đăng ký" : undefined }))} />;
}

type PlanEntry = { option: ServicePlan; badge?: string; note?: string; action?: React.ReactNode };

/**
 * The plan cards. One card stands out: the plan with a badge (chosen at sign-up or the current plan),
 * otherwise the one with the most paid features, labelled as such — the badge always states a fact.
 * Plans of several billing lengths (monthly, yearly) get a period switch instead of one long grid.
 */
function PlanCatalog({ entries }: { entries: PlanEntry[] }) {
  if (!entries.length) return null;
  const mostFeatures = Math.max(...entries.map((entry) => entry.option.features.length));
  const richest = entries.filter((entry) => entry.option.features.length === mostFeatures);
  const featured = entries.find((entry) => entry.badge)
    ?? (entries.length > 1 && richest.length === 1 ? richest[0] : undefined);
  const featuredBadge = featured?.badge ?? (featured ? "Nhiều tính năng nhất" : undefined);
  // Icon tint by price rank, cheapest first, so the same plan keeps its colour on every visit.
  const byPrice = [...new Set(entries.map((entry) => monthlyPrice(entry.option)))].sort((a, b) => a - b);
  const card = (entry: PlanEntry) => (
    <PlanCard key={entry.option.code} option={entry.option} note={entry.note}
      tier={byPrice.indexOf(monthlyPrice(entry.option)) % planTiers.length}
      featured={entry === featured} badge={entry === featured ? featuredBadge : entry.badge}>
      {entry.action}
    </PlanCard>
  );

  const periods = [...new Set(entries.map((entry) => entry.option.billing_months))].sort((a, b) => a - b);
  if (periods.length === 1) return <div className="merchant-plan-grid">{entries.map(card)}</div>;
  return (
    <PlanPeriodTabs initialMonths={featured?.option.billing_months ?? periods[0]} tabs={periods.map((months) => ({
      months,
      label: months === 1 ? "Thanh toán theo tháng" : months === 12 ? "Thanh toán theo năm" : `Thanh toán ${months} tháng`,
      content: <div className="merchant-plan-grid">{entries.filter((entry) => entry.option.billing_months === months).map(card)}</div>,
    }))} />
  );
}

const planTiers = ["store", "layers", "chart", "warehouse"] as const;

/** What every plan comes with; each line is something the platform actually does. */
function PlanAssurances() {
  const items = [
    { icon: "lock", title: "Bảo mật dữ liệu", text: "Dữ liệu mỗi cửa hàng tách riêng, kết nối được mã hóa." },
    { icon: "pulse", title: "Kích hoạt ngay", text: "Gói mở ngay khi hệ thống xác nhận thanh toán." },
    { icon: "swap", title: "Linh hoạt nâng cấp", text: "Nâng cấp ngay hoặc đổi gói từ kỳ sau." },
    { icon: "headset", title: "Hỗ trợ qua chat", text: "Nhắn đội ngũ hỗ trợ ngay trong trang quản lý." },
  ] as const;
  return (
    <ul className="merchant-plan-assurances" aria-label="Quyền lợi chung của các gói">
      {items.map((item) => <li key={item.title}><SidebarIcon name={item.icon} /><div><b>{item.title}</b><span>{item.text}</span></div></li>)}
    </ul>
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

function PlanCard({ option, tier, featured, badge, note, children }: {
  option: ServicePlan;
  tier: number;
  featured: boolean;
  badge?: string;
  note?: string;
  children?: React.ReactNode;
}) {
  // Highlights written by the admin; without them, list the paid features the plan unlocks.
  const lines = option.highlights.length ? option.highlights : option.features.map(planFeatureLabel);
  return (
    <article className="merchant-plan-card" data-plan={option.code} data-tier={tier} data-featured={featured || undefined}>
      {badge && <span className="merchant-plan-badge">{featured && <StarIcon />}{badge}</span>}
      <header className="merchant-plan-card-head">
        <span className="merchant-plan-card-icon"><SidebarIcon name={planTiers[tier]} /></span>
        <div>
          <h2>{option.name}</h2>
          {option.description && <p className="merchant-plan-card-desc">{option.description}</p>}
        </div>
      </header>
      <p className="merchant-plan-price" aria-label={`${formatPlanAmount(option.price_vnd)} ${planPeriodLabel(option.billing_months)}`}>
        <strong>{option.price_vnd.toLocaleString("vi-VN")}đ</strong><span>{option.billing_months === 1 ? "/ tháng" : `/ ${option.billing_months} tháng`}</span>
      </p>
      {lines.length > 0 && <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>}
      {note && <p className="merchant-plan-card-note">{note}</p>}
      {children}
    </article>
  );
}

function StarIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>;
}

/** Transfers matched in the last two hours count as "just paid" on the QR screen. */
function recentPaymentSince() {
  return new Date(Date.now() - 2 * 3_600_000).toISOString();
}
