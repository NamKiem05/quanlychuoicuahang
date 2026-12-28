"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createSePayWebhookKey } from "../actions";

export default function SePayAutoConfirmSetup({
  hasKey: initialHasKey,
  enabled: initialEnabled,
  qrEnabled,
  storeId,
}: {
  hasKey: boolean;
  enabled: boolean;
  qrEnabled: boolean;
  storeId: string;
}) {
  const router = useRouter();
  const [hasKey, setHasKey] = useState(initialHasKey);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [secret, setSecret] = useState("");
  const [notice, setNotice] = useState("");
  const [isPending, startTransition] = useTransition();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // The origin is only available in the browser after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);
  useEffect(() => {
    // Refresh server-provided connection status after router.refresh().
    /* eslint-disable react-hooks/set-state-in-effect */
    setHasKey(initialHasKey);
    setEnabled(initialEnabled);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialEnabled, initialHasKey]);
  const webhookUrl = origin ? `${origin}/api/webhooks/sepay` : "";

  function createKey() {
    setNotice("");
    startTransition(async () => {
      const result = await createSePayWebhookKey(storeId);
      if (!result.ok) {
        setNotice(result.message);
        return;
      }
      setSecret(result.secret);
      setHasKey(true);
      setEnabled(false);
      setNotice("Đã tạo khóa mới. Hãy cập nhật khóa này trong SePay; kết nối sẽ tự bật khi webhook gửi tới.");
    });
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`Đã sao chép ${label}.`);
    } catch {
      setNotice("Không sao chép tự động được. Hãy chọn và sao chép nội dung hiển thị.");
    }
  }

  return (
    <div className="sepay">
      <p className="ui-note">{enabled
        ? "Đã nhận được tín hiệu từ SePay. Đơn chỉ tự xác nhận khi đúng tài khoản, mã đơn và số tiền."
        : "Khách chỉ thấy thanh toán QR khi kết nối đang bật. Kết nối tự bật khi SePay gửi thử thành công."}</p>
      {!qrEnabled && <p className="ui-alert ui-alert-warning">Hãy bật và lưu thanh toán QR ở phần trên trước khi kết nối SePay.</p>}

      <ol className="sepay-steps">
        <li><b>Liên kết ngân hàng trong SePay</b><p>Thêm tài khoản ngân hàng của cửa hàng vào SePay.</p></li>
        <li><b>Tạo webhook nhận tiền vào</b><p>Chọn sự kiện <strong>tiền vào</strong>, đúng tài khoản ngân hàng và định dạng JSON.</p></li>
        <li>
          <b>Dán URL và khóa vào SePay</b>
          <p>Chọn kiểu xác thực <strong>API Key</strong>, rồi dán hai giá trị dưới đây.</p>
          <div className="ui-field">
            <span>URL nhận giao dịch</span>
            <div className="sepay-copy"><code>{webhookUrl || "Đang lấy địa chỉ website…"}</code><button type="button" className="ui-btn" disabled={!webhookUrl} onClick={() => void copy(webhookUrl, "URL nhận giao dịch")}><SidebarIcon name="copy" />Sao chép</button></div>
          </div>
          {secret ? (
            <div className="ui-field">
              <span>API Key (chỉ hiện một lần)</span>
              <div className="sepay-copy"><code>{secret}</code><button type="button" className="ui-btn" onClick={() => void copy(secret, "API Key")}><SidebarIcon name="copy" />Sao chép</button></div>
            </div>
          ) : hasKey ? (
            <p>Khóa đã tạo không xem lại được. Nếu chưa sao chép, hãy tạo khóa mới rồi cập nhật API Key trong SePay.</p>
          ) : null}
          <form className="sepay-actions" onSubmit={(event) => { event.preventDefault(); createKey(); }}>
            {hasKey
              ? <ConfirmSubmit className="ui-btn" disabled={!qrEnabled || isPending} confirmLabel="Tạo khóa mới"
                  message="Tạo lại khóa kết nối? Khóa cũ ngừng hoạt động ngay và khách không thấy thanh toán QR, cho tới khi bạn dán khóa mới vào SePay và gửi thử thành công.">{isPending ? "Đang xử lý…" : "Tạo lại khóa kết nối"}</ConfirmSubmit>
              : <button className="ui-btn ui-btn-primary" type="submit" disabled={!qrEnabled || isPending} aria-busy={isPending}>{isPending ? "Đang xử lý…" : "Tạo khóa kết nối"}</button>}
            {hasKey && <button className="ui-btn" type="button" onClick={() => router.refresh()}><SidebarIcon name="refresh" />Làm mới trạng thái</button>}
          </form>
        </li>
        <li><b>Gửi thử từ SePay</b><p>Bấm “Gửi thử” trong SePay. Khi thành công, trạng thái chuyển sang “Đang bật”.</p></li>
      </ol>

      {notice && <p className="ui-alert ui-alert-info" role="status">{notice}</p>}
      {origin.startsWith("http://") && <p className="ui-note">Địa chỉ này chưa có HTTPS nên SePay không gửi tới được. Hãy mở trang này trên website chính thức để lấy URL.</p>}
    </div>
  );
}
