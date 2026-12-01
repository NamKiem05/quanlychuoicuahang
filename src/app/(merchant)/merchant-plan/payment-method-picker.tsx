"use client";

import Image from "next/image";
import { useId, useState, type ReactNode } from "react";

type Method = "vnpay" | "transfer";

/**
 * Lets the merchant choose how to pay a pending plan payment. Nothing is shown until a method is
 * chosen; with a single method available it is shown directly. The panels are rendered on the server
 * and passed in.
 */
export default function PaymentMethodPicker({ vnpay, transfer, amountLabel }: { vnpay?: ReactNode; transfer?: ReactNode; amountLabel: string }) {
  const available = [vnpay ? "vnpay" : null, transfer ? "transfer" : null].filter(Boolean) as Method[];
  const [chosen, setChosen] = useState<Method | null>(available.length === 1 ? available[0] : null);
  const name = useId();

  if (!available.length) return null;
  if (available.length === 1) return <div className="merchant-plan-method-panel">{vnpay ?? transfer}</div>;

  const options: { key: Method; title: string; detail: string; icon: ReactNode; logo?: boolean }[] = [
    {
      key: "vnpay", title: "VNPay", detail: "Thẻ ATM, Internet Banking, thẻ quốc tế hoặc QR. Kích hoạt ngay khi thanh toán xong.",
      icon: <Image src="/payments/vnpay.png" alt="" width={44} height={44} />, logo: true,
    },
    {
      key: "transfer", title: "Chuyển khoản QR", detail: "Quét mã QR bằng ứng dụng ngân hàng. Kích hoạt khi hệ thống nhận được tiền.",
      icon: <Image src="/payments/qr.jpg" alt="" width={44} height={44} />, logo: true,
    },
  ];

  return (
    <div className="merchant-plan-methods">
      <fieldset className="merchant-plan-method-options">
        <legend>Chọn phương thức thanh toán · {amountLabel}</legend>
        {options.map((option) => (
          <label key={option.key} className="merchant-plan-method" data-selected={chosen === option.key || undefined}>
            <input type="radio" name={name} value={option.key} checked={chosen === option.key} onChange={() => setChosen(option.key)} />
            <span className={`merchant-plan-method-icon${option.logo ? " is-logo" : ""}`}>{option.icon}</span>
            <span className="merchant-plan-method-text"><b>{option.title}</b><small>{option.detail}</small></span>
            <span className="merchant-plan-method-check" aria-hidden="true" />
          </label>
        ))}
      </fieldset>
      {chosen && <div className="merchant-plan-method-panel">{chosen === "vnpay" ? vnpay : transfer}</div>}
    </div>
  );
}
