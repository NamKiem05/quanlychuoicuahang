import type { ReactNode } from "react";

export type ResultTone = "success" | "waiting" | "error";

/** The plan a payment bought, when it is known (the payment row belongs to the signed-in user). */
export type ResultPlan = { name: string; validFrom: string | null; validUntil: string | null };

const dayFormatter = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Step 3 of the plan checkout: the result of a payment, shared by the VNPay return page and the bank
 * transfer (QR) screen. It only shows what the caller read from the payment; it changes nothing.
 */
export default function PaymentResult({ tone, title, detail, amountVnd, plan, rows, statusLabel, extra, actions }: {
  tone: ResultTone;
  title: string;
  detail: string;
  amountVnd?: number | null;
  plan?: ResultPlan | null;
  rows: { label: string; value: ReactNode }[];
  statusLabel: string;
  /** Shown under the details, e.g. the live check with VNPay. */
  extra?: ReactNode;
  actions: ReactNode;
}) {
  const steps: { label: string; state?: "done" | "current" }[] = [
    { label: "Chọn gói dịch vụ", state: "done" },
    { label: "Thanh toán", state: tone === "error" ? "current" : "done" },
    { label: "Hoàn tất", state: tone === "success" ? "done" : tone === "waiting" ? "current" : undefined },
  ];
  return (
    <main className="vnpay-result-page" data-tone={tone}>
      <div className="vnpay-result">
        <ol className="plan-checkout-steps" aria-label="Các bước đăng ký gói">
          {steps.map((step, index) => (
            <li key={step.label} data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
              <span aria-hidden={step.state === "done" || undefined}>{step.state === "done" ? "✓" : index + 1}</span>{step.label}
            </li>
          ))}
        </ol>

        <section className="payment-result-card" aria-labelledby="payment-result-title">
          {tone === "success" && <div className="vnpay-result-confetti" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index} />)}</div>}
          <div className="vnpay-result-badge" aria-hidden="true"><span><ResultIcon tone={tone} /></span></div>
          <h1 id="payment-result-title">{title}</h1>
          {amountVnd != null && <p className="vnpay-result-amount">{amountVnd.toLocaleString("vi-VN")}<small>đ</small></p>}
          <p className="vnpay-result-detail">{detail}</p>

          {plan && (
            <div className="payment-result-plan">
              <span className="payment-result-plan-icon" aria-hidden="true"><CrownIcon /></span>
              <div>
                <small>{tone === "success" ? "Gói đã kích hoạt" : "Gói đăng ký"}</small>
                <b>{plan.name}</b>
              </div>
              {plan.validFrom && plan.validUntil && (
                <p><small>Hiệu lực</small>{dayFormatter.format(new Date(plan.validFrom))} → {dayFormatter.format(new Date(plan.validUntil))}</p>
              )}
            </div>
          )}

          <div className="vnpay-result-ticket" aria-live="polite">
            <h2>Chi tiết thanh toán</h2>
            <dl>
              {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
              <div><dt>Trạng thái</dt><dd><span className="vnpay-result-status">{statusLabel}</span></dd></div>
            </dl>
            {extra}
          </div>

          <div className="vnpay-result-actions">{actions}</div>
        </section>
      </div>
    </main>
  );
}

function ResultIcon({ tone }: { tone: ResultTone }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {tone === "success" ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : tone === "waiting" ? <><circle cx="12" cy="12" r="8" strokeWidth="2.4" /><path d="M12 7.5V12l3 2" strokeWidth="2.4" /></> : <path d="M7 7l10 10M17 7 7 17" />}
    </svg>
  );
}

function CrownIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z" /><path d="M5 19h14" /></svg>;
}
