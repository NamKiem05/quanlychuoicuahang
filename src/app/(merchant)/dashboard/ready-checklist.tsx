"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import CopyStoreLink from "./copy-store-link";
import { storeHref } from "@/lib/store-url";
import "./ready-checklist.css";

export type ReadyChecklistState = {
  storeSlug: string;
  approved: boolean;
  hasDishes: boolean;
  acceptingOrders: boolean;
  needsPlan: boolean;
  hasLocation: boolean;
  hasOrderHours: boolean;
  hasLogo: boolean;
  hasCover: boolean;
  dishCount: number;
  photoDishCount: number;
  /** Bank account saved and turned on. */
  hasBankAccount: boolean;
  /** Customers can pick QR: bank account on and SePay connected. */
  qrLive: boolean;
  deliveryEnabled: boolean;
};

type Step = {
  done: boolean;
  title: string;
  hint: string;
  href?: string;
  onAction?: () => void;
  action: string;
  required?: boolean;
};

/** Dishes with a photo the store should have: five, or every dish when it has fewer. */
const PHOTO_TARGET = 5;

type Permission = NotificationPermission | "unsupported" | "unknown";

// The browser's notification permission, re-read when the page comes back into view (it may
// have been changed in the site settings) and after the owner answers the prompt here.
const permissionListeners = new Set<() => void>();
function subscribePermission(listener: () => void) {
  permissionListeners.add(listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    permissionListeners.delete(listener);
    document.removeEventListener("visibilitychange", listener);
  };
}
const readPermission = (): Permission => ("Notification" in window ? window.Notification.permission : "unsupported");
async function askPermission() {
  if ("Notification" in window) await window.Notification.requestPermission();
  permissionListeners.forEach((listener) => listener());
}

/**
 * "Sẵn sàng bán hàng": guides a new food store through what it needs before the first order.
 * Required steps block selling; recommended ones improve it. Shown by the overview page until
 * the store can sell and has its first order.
 */
export default function ReadyChecklist({ state }: { state: ReadyChecklistState }) {
  const permission = useSyncExternalStore(subscribePermission, readPermission, () => "unknown" as const);

  const photoTarget = Math.min(PHOTO_TARGET, state.dishCount);
  const photosDone = state.dishCount > 0 && state.photoDishCount >= photoTarget;
  const missingImages = [!state.hasLogo && "logo", !state.hasCover && "ảnh bìa"].filter(Boolean).join(" và ");
  const waitingForSepay = state.hasBankAccount && !state.qrLive;

  const steps: Step[] = [
    { required: true, done: state.approved, title: "Gian hàng được duyệt", action: "",
      hint: state.approved ? "Trang bán hàng đã hiển thị công khai." : "Quản trị nền tảng đang duyệt gian hàng. Bạn vẫn có thể chuẩn bị các bước bên dưới." },
    { required: true, done: state.hasDishes, title: "Thêm món vào thực đơn", href: "/dashboard/menu", action: "Thêm món",
      hint: "Khách chỉ đặt được những món đang bán." },
    { required: true, done: state.hasLocation, title: "Ghim vị trí cửa hàng", href: "/dashboard/store#store-location", action: "Ghim vị trí",
      hint: "Chưa có vị trí thì quán không hiện trong danh sách quán gần khách trên ứng dụng GrowFood." },
    state.needsPlan
      ? { required: true, done: false, title: "Bật nhận đơn online", href: "/merchant-plan", action: "Chọn gói",
          hint: "Cần gói dịch vụ còn hiệu lực để nhận đơn." }
      : { required: true, done: state.acceptingOrders, title: "Bật nhận đơn online", href: "/dashboard#order-channels", action: "Bật nhận đơn",
          hint: "Khi tắt, khách xem được thực đơn nhưng không đặt món được." },
    { done: state.hasOrderHours, title: "Cài giờ nhận đơn", href: "/dashboard/store#order-hours", action: "Cài giờ",
      hint: "Tự ngừng nhận đơn ngoài giờ mở cửa. Chưa cài thì quán nhận đơn cả ngày." },
    { done: photosDone, title: `Thêm ảnh cho ${photoTarget || PHOTO_TARGET} món`, href: "/dashboard/menu", action: "Thêm ảnh",
      hint: state.dishCount > 0
        ? `Đã có ${Math.min(state.photoDishCount, state.dishCount)}/${state.dishCount} món có ảnh. Món có ảnh được đặt nhiều hơn hẳn.`
        : "Món có ảnh được đặt nhiều hơn hẳn món không có ảnh." },
    { done: state.hasLogo && state.hasCover, title: "Logo và ảnh bìa", href: "/dashboard/appearance", action: "Thêm ảnh",
      hint: missingImages ? `Còn thiếu ${missingImages}. Khách thấy hai ảnh này đầu tiên trên trang quán.` : "Khách thấy hai ảnh này đầu tiên trên trang quán." },
    waitingForSepay
      ? { done: false, title: "Nhận chuyển khoản qua mã QR", href: "/dashboard/payment#sepay-setup", action: "Kết nối SePay",
          hint: "Đã có tài khoản ngân hàng nhưng chưa kết nối SePay, nên khách chưa thấy lựa chọn quét mã QR." }
      : { done: state.qrLive, title: "Nhận chuyển khoản qua mã QR", href: "/dashboard/payment#payment-settings", action: "Cài thanh toán",
          hint: "Cần tài khoản ngân hàng và kết nối SePay. Khách vẫn trả tiền mặt được nếu bạn bỏ qua bước này." },
    { done: state.deliveryEnabled, title: "Giao hàng tận nơi", href: "/dashboard/shipping", action: "Cài giao hàng",
      hint: "Quán tự giao trong bán kính và phí bạn chọn. Bỏ qua nếu chỉ bán tại quán." },
    ...(permission === "unsupported" ? [] : [{
      done: permission === "granted", title: "Bật thông báo đơn mới", action: "Bật thông báo",
      onAction: permission === "default" ? () => void askPermission() : undefined,
      hint: permission === "denied"
        ? "Trình duyệt đang chặn thông báo. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép Thông báo rồi tải lại trang."
        : "Máy báo ngay khi có đơn mới, kể cả khi bạn đang mở trang khác. Làm trên từng máy dùng để nhận đơn.",
    } satisfies Step]),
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
            {!step.done && step.onAction && <button type="button" onClick={step.onAction}>{step.action}</button>}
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
