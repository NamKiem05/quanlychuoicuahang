import Link from "next/link";
import CopyStoreLink from "./copy-store-link";
import { storeHref } from "@/lib/store-url";
import "./ready-checklist.css";

export type ReadyChecklistState = {
  storeSlug: string;
  approved: boolean;
  hasDishes: boolean;
  acceptingOrders: boolean;
  hasOrderHours: boolean;
  hasBankTransfer: boolean;
  deliveryEnabled: boolean;
};

type Step = { done: boolean; title: string; hint: string; href?: string; action: string; required?: boolean };

/**
 * "Sẵn sàng bán hàng": guides a new food store through what it needs before the first order.
 * Required steps block selling; recommended ones improve it. Shown by the overview page until
 * the store has its first order.
 */
export default function ReadyChecklist({ state }: { state: ReadyChecklistState }) {
  const steps: Step[] = [
    { required: true, done: state.approved, title: "Gian hàng được duyệt", action: "",
      hint: state.approved ? "Trang bán hàng đã hiển thị công khai." : "Quản trị nền tảng đang duyệt gian hàng. Bạn vẫn có thể chuẩn bị các bước bên dưới." },
    { required: true, done: state.hasDishes, title: "Thêm món vào thực đơn", href: "/dashboard/menu", action: "Thêm món",
      hint: "Khách chỉ đặt được những món đang bán." },
    { required: true, done: state.acceptingOrders, title: "Bật nhận đơn trực tuyến", href: "/dashboard/store", action: "Bật nhận đơn",
      hint: "Khi tắt, khách xem được thực đơn nhưng không đặt món được." },
    { done: state.hasOrderHours, title: "Cài giờ nhận đơn", href: "/dashboard/store#order-hours", action: "Cài giờ",
      hint: "Tự ngừng nhận đơn ngoài giờ mở cửa. Chưa cài thì quán nhận đơn cả ngày." },
    { done: state.hasBankTransfer, title: "Nhận chuyển khoản qua mã QR", href: "/dashboard/payment#payment-settings", action: "Cài thanh toán",
      hint: "Khách vẫn trả tiền mặt được nếu bạn bỏ qua bước này." },
    { done: state.deliveryEnabled, title: "Giao hàng tận nơi", href: "/dashboard/shipping", action: "Cài giao hàng",
      hint: "Quán tự giao trong bán kính và phí bạn chọn. Bỏ qua nếu chỉ bán tại quán." },
  ];
  const requiredLeft = steps.filter((step) => step.required && !step.done).length;
  const doneCount = steps.filter((step) => step.done).length;

  return (
    <section className="ready-checklist" aria-labelledby="ready-checklist-title">
      <header>
        <div>
          <h2 id="ready-checklist-title">Sẵn sàng bán hàng</h2>
          <p>{requiredLeft > 0
            ? `Còn ${requiredLeft} bước bắt buộc trước khi khách đặt được món.`
            : "Quán đã nhận được đơn. Hoàn tất các bước nên làm và gửi link cho khách nhé."}</p>
        </div>
        <span className="ready-checklist-progress" aria-label={`Đã xong ${doneCount} trên ${steps.length} bước`}>{doneCount}/{steps.length}</span>
      </header>
      <ol>
        {steps.map((step) => (
          <li key={step.title} className={step.done ? "is-done" : undefined}>
            <span className="ready-checklist-mark" aria-hidden="true">{step.done ? "✓" : ""}</span>
            <div>
              <b>{step.title}{step.required ? <small> · Bắt buộc</small> : <small> · Nên làm</small>}</b>
              <span>{step.hint}</span>
            </div>
            {!step.done && step.href && <Link href={step.href}>{step.action} →</Link>}
            <span className="sr-only">{step.done ? "Đã xong" : "Chưa xong"}</span>
          </li>
        ))}
      </ol>
      <footer>
        <span>Gửi link quán cho khách qua Zalo, Facebook hoặc in mã trên bàn.</span>
        <CopyStoreLink path={storeHref(state.storeSlug)} />
      </footer>
    </section>
  );
}
