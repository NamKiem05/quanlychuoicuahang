"use client";

import Image from "next/image";
import { useId, useState, type ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";

type Method = "vnpay" | "transfer";

/**
 * Checkout of a pending plan payment, in two columns: the payment methods on the left, the order
 * summary with the main button on the right. Each available method passes its own "Thanh toán ngay"
 * (rendered on the server): `vnpay` is the form that goes to VNPay, `transfer` the link to the QR
 * screen. MoMo is listed greyed out until it is integrated. With a single method available it is
 * chosen already.
 */
export default function PaymentMethodPicker({ vnpay, transfer, summary, footer }: {
  vnpay?: ReactNode; transfer?: ReactNode; summary: ReactNode; footer?: ReactNode;
}) {
  const available = [vnpay ? "vnpay" : null, transfer ? "transfer" : null].filter(Boolean) as Method[];
  const [chosen, setChosen] = useState<Method | null>(available.length === 1 ? available[0] : null);
  const name = useId();
  const titleId = useId();

  const options: { key: Method | "momo"; title: string; detail: string; icon: ReactNode; soon?: boolean }[] = [
    {
      key: "vnpay", title: "Thanh toán qua VNPay", detail: "Thẻ ATM, Internet Banking, thẻ quốc tế hoặc QR. Gói kích hoạt ngay khi thanh toán xong.",
      icon: <Image src="/payments/vnpay.png" alt="" width={44} height={44} />,
    },
    {
      key: "transfer", title: "Chuyển khoản bằng mã QR", detail: "Quét mã bằng ứng dụng ngân hàng. Gói kích hoạt khi hệ thống nhận được tiền.",
      icon: <Image src="/payments/qr.jpg" alt="" width={44} height={44} />,
    },
    {
      key: "momo", title: "Thanh toán qua MoMo", detail: "Ví điện tử MoMo.",
      icon: <Image src="/payments/momo.webp" alt="" width={44} height={44} />, soon: true,
    },
  ];

  return (
    <div className="plan-checkout-grid">
      <section className="ui-card" aria-labelledby={titleId}>
        <header className="ui-card-head"><h2 id={titleId}>Phương thức thanh toán</h2></header>
        <fieldset className="plan-methods">
          <legend className="sr-only">Phương thức thanh toán</legend>
          {options.filter((option) => option.soon || available.includes(option.key as Method)).map((option) => (
            <label key={option.key} className="plan-method" data-soon={option.soon || undefined}>
              <input type="radio" name={name} value={option.key} disabled={option.soon} checked={chosen === option.key}
                onChange={() => { if (!option.soon) setChosen(option.key as Method); }} />
              <span className="plan-method-logo">{option.icon}</span>
              <span className="plan-method-text"><b>{option.title}{option.soon && <span className="ui-badge">Sắp có</span>}</b><small>{option.detail}</small></span>
            </label>
          ))}
        </fieldset>
      </section>

      <aside className="ui-card plan-checkout-summary" aria-label="Thông tin đơn hàng">
        <header className="ui-card-head"><h2>Thông tin đơn hàng</h2></header>
        {summary}
        <div className="plan-checkout-action">
          {chosen === "vnpay" ? vnpay : chosen === "transfer" ? transfer : (
            <button type="button" className="ui-btn ui-btn-primary plan-checkout-pay" disabled>Thanh toán ngay</button>
          )}
          {!chosen && <p className="ui-hint">Chọn một phương thức thanh toán để tiếp tục.</p>}
        </div>
        <SecureNote />
        {footer}
      </aside>
    </div>
  );
}

export function SecureNote() {
  return <p className="plan-checkout-secure"><SidebarIcon name="lock" />Giao dịch an toàn và bảo mật</p>;
}
