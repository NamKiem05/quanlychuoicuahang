"use client";

import { useFormStatus } from "react-dom";
import { cancelMerchantPlanPayment } from "./actions";

function CancelButton({ label }: { label?: string }) {
  const { pending } = useFormStatus();
  return label
    ? <button type="submit" className="plan-checkout-change" disabled={pending}>{pending ? "Đang hủy…" : label}</button>
    : <button type="submit" className="secondary-submit merchant-plan-cancel" disabled={pending}>{pending ? "Đang hủy…" : "Hủy yêu cầu thanh toán"}</button>;
}

/** Cancels the pending payment after a confirm; with `label` it is a small text link instead of a button. */
export default function CancelPayment({ paymentCode, label }: { paymentCode: string; label?: string }) {
  return (
    <form action={cancelMerchantPlanPayment.bind(null, paymentCode)} onSubmit={(event) => {
      if (!window.confirm("Hủy mã chuyển khoản này? Nếu đã chuyển tiền, hãy giữ yêu cầu để hệ thống xác nhận.")) event.preventDefault();
    }}>
      <CancelButton label={label} />
    </form>
  );
}
