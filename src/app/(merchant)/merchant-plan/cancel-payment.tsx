import ConfirmSubmit from "@/components/ui/confirm-submit";
import { cancelMerchantPlanPayment } from "./actions";

/** Cancels the pending payment after a confirm; with `label` it is a small text link instead of a button. */
export default function CancelPayment({ paymentCode, label }: { paymentCode: string; label?: string }) {
  return (
    <form action={cancelMerchantPlanPayment.bind(null, paymentCode)}>
      <ConfirmSubmit className={label ? "ui-link" : "ui-btn ui-btn-danger-quiet"} danger confirmLabel="Hủy yêu cầu" pendingLabel="Đang hủy…"
        message="Hủy yêu cầu thanh toán này? Nếu đã chuyển tiền, hãy giữ yêu cầu để hệ thống xác nhận.">{label ?? "Hủy yêu cầu thanh toán"}</ConfirmSubmit>
    </form>
  );
}
