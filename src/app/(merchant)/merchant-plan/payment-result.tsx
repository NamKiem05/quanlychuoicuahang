import type { ReactNode } from "react";
import PlanSteps from "./plan-steps";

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
  return (
    <main className="vnpay-result-page" data-tone={tone}>
      <PlanSteps states={["done", tone === "error" ? "current" : "done", tone === "success" ? "done" : tone === "waiting" ? "current" : undefined]} />
        <section className="ui-card payment-result" aria-labelledby="payment-result-title">
          <span className="payment-result-icon" aria-hidden="true"><ResultIcon tone={tone} /></span>
          <h1 id="payment-result-title">{title}</h1>
          {amountVnd != null && <p className="payment-result-amount">{amountVnd.toLocaleString("vi-VN")}₫</p>}
          <p className="payment-result-text">{detail}</p>

          <div className="payment-result-details" aria-live="polite">
            <h2>Chi tiết thanh toán</h2>
            <dl>
              {plan && <div><dt>{tone === "success" ? "Gói đã kích hoạt" : "Gói đăng ký"}</dt><dd>{plan.name}</dd></div>}
              {plan?.validFrom && plan.validUntil && <div><dt>Hiệu lực</dt><dd>{dayFormatter.format(new Date(plan.validFrom))} – {dayFormatter.format(new Date(plan.validUntil))}</dd></div>}
              {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
              <div><dt>Trạng thái</dt><dd><span className={`ui-badge ui-badge-${tone === "success" ? "success" : tone === "waiting" ? "warning" : "danger"}`}>{statusLabel}</span></dd></div>
            </dl>
            {extra}
          </div>

          <div className="payment-result-actions">{actions}</div>
        </section>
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
