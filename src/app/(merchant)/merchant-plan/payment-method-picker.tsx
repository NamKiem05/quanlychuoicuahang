"use client";

import Image from "next/image";
import { useId, useState, type ReactNode } from "react";

type Method = "vnpay" | "transfer";

/**
 * Checkout of a pending plan payment, in two columns: the payment methods on the left, the order
 * summary with the main button on the right. The panels are rendered on the server and passed in:
 * `vnpay` is the form whose button goes to VNPay, `transfer` the QR box shown under the methods,
 * `transferAction` the button shown beside the summary once the QR is chosen. With a single method
 * available it is chosen already.
 */
export default function PaymentMethodPicker({ vnpay, transfer, transferAction, summary, footer }: {
  vnpay?: ReactNode; transfer?: ReactNode; transferAction?: ReactNode; summary: ReactNode; footer?: ReactNode;
}) {
  const available = [vnpay ? "vnpay" : null, transfer ? "transfer" : null].filter(Boolean) as Method[];
  const [chosen, setChosen] = useState<Method | null>(available.length === 1 ? available[0] : null);
  const name = useId();
  const titleId = useId();

  const options: { key: Method; title: string; detail: string; icon: ReactNode }[] = [
    {
      key: "vnpay", title: "Thanh toán qua VNPay", detail: "Thẻ ATM, Internet Banking, thẻ quốc tế hoặc QR. Gói kích hoạt ngay khi thanh toán xong.",
      icon: <Image src="/payments/vnpay.png" alt="" width={44} height={44} />,
    },
    {
      key: "transfer", title: "Chuyển khoản bằng mã QR", detail: "Quét mã bằng ứng dụng ngân hàng. Gói kích hoạt khi hệ thống nhận được tiền.",
      icon: <Image src="/payments/qr.jpg" alt="" width={44} height={44} />,
    },
  ];

  return (
    <div className="plan-checkout-grid">
      <section className="plan-checkout-card" aria-labelledby={titleId}>
        <h2 id={titleId} className="plan-checkout-card-title"><WalletIcon /> Chọn phương thức thanh toán</h2>
        <fieldset className="merchant-plan-method-options">
          <legend className="sr-only">Phương thức thanh toán</legend>
          {options.filter((option) => available.includes(option.key)).map((option) => (
            <label key={option.key} className="merchant-plan-method" data-selected={chosen === option.key || undefined}>
              <input type="radio" name={name} value={option.key} checked={chosen === option.key} onChange={() => setChosen(option.key)} />
              <span className="merchant-plan-method-icon is-logo">{option.icon}</span>
              <span className="merchant-plan-method-text"><b>{option.title}</b><small>{option.detail}</small></span>
              <span className="merchant-plan-method-check" aria-hidden="true" />
            </label>
          ))}
        </fieldset>
        {chosen === "transfer" && <div className="merchant-plan-method-panel">{transfer}</div>}
      </section>

      <aside className="plan-checkout-card plan-checkout-summary" aria-label="Thông tin đơn hàng">
        <h2 className="plan-checkout-card-title"><ReceiptIcon /> Thông tin đơn hàng</h2>
        {summary}
        <div className="plan-checkout-action">
          {chosen === "vnpay" ? vnpay : chosen === "transfer" ? transferAction : (
            <button type="button" className="plan-checkout-pay" disabled><LockIcon /> Thanh toán ngay</button>
          )}
          {!chosen && <p className="plan-checkout-hint">Chọn một phương thức thanh toán để tiếp tục.</p>}
        </div>
        <p className="plan-checkout-secure"><ShieldIcon /> Giao dịch an toàn &amp; bảo mật</p>
        {footer}
      </aside>
    </div>
  );
}

const iconProps = { viewBox: "0 0 24 24", "aria-hidden": true, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function WalletIcon() {
  return <svg {...iconProps}><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1 1 0 0 1 1 1v2" /><path d="M4 7.5v10A2.5 2.5 0 0 0 6.5 20H19a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5Z" /><path d="M16 14.5h.01" /></svg>;
}
function ReceiptIcon() {
  return <svg {...iconProps}><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5" /><path d="M9 12h7M9 16h5" /></svg>;
}
export function LockIcon() {
  return <svg {...iconProps}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
}
function ShieldIcon() {
  return <svg {...iconProps}><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></svg>;
}
