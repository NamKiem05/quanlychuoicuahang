"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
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

  const status = enabled ? "Đang bật" : hasKey ? "Chờ webhook" : "Chưa kết nối";
  return (
    <div className="sepay">
      <div className="sepay-top">
        <span className={`sepay-pill${enabled ? " is-on" : hasKey ? " is-wait" : ""}`}>{status}</span>
        <p>{enabled ? "Đã nhận webhook từ SePay. Đơn chỉ được tự xác nhận khi đúng tài khoản, mã đơn và số tiền." : "Kết nối tự bật khi SePay gửi webhook hợp lệ. Đơn chỉ được tự xác nhận khi đúng tài khoản, mã đơn và số tiền."}</p>
      </div>

      {!qrEnabled && <p className="sepay-alert">Hãy bật và lưu thanh toán QR ở phần trên trước khi kết nối SePay.</p>}

      <ol className="sepay-steps">
        <li><b>Liên kết ngân hàng trong SePay</b><span>Thêm tài khoản ngân hàng của cửa hàng vào SePay.</span></li>
        <li><b>Tạo webhook nhận tiền vào</b><span>Chọn sự kiện <strong>tiền vào</strong>, đúng tài khoản ngân hàng và định dạng JSON.</span></li>
        <li>
          <b>Dán URL và khóa vào SePay</b>
          <span>Chọn kiểu xác thực <strong>API Key</strong>, rồi dán hai giá trị dưới đây.</span>
          <div className="sepay-field">
            <label htmlFor="sepay-webhook-url">URL nhận giao dịch</label>
            <div><code id="sepay-webhook-url">{webhookUrl || "Đang lấy địa chỉ website…"}</code><button type="button" disabled={!webhookUrl} onClick={() => void copy(webhookUrl, "URL webhook")}>Sao chép</button></div>
          </div>
          {secret ? (
            <div className="sepay-field">
              <label htmlFor="sepay-webhook-secret">API Key · chỉ hiện một lần</label>
              <div><code id="sepay-webhook-secret">{secret}</code><button type="button" onClick={() => void copy(secret, "API Key")}>Sao chép</button></div>
            </div>
          ) : hasKey ? (
            <p className="sepay-note">Khóa đã được tạo và không lưu ở dạng đọc được. Nếu chưa sao chép, hãy tạo khóa mới rồi cập nhật API Key trong SePay.</p>
          ) : null}
          <div className="sepay-actions">
            <button className="sepay-primary" type="button" disabled={!qrEnabled || isPending} onClick={createKey}>
              {isPending ? "Đang xử lý…" : hasKey ? "Tạo lại khóa kết nối" : "Tạo khóa kết nối"}
            </button>
            {hasKey && <button className="sepay-secondary" type="button" onClick={() => router.refresh()}>Làm mới trạng thái</button>}
          </div>
        </li>
        <li><b>Gửi thử từ SePay</b><span>Bấm “Gửi thử” trong SePay. Khi webhook tới thành công, trạng thái chuyển sang “Đang bật”.</span></li>
      </ol>

      {notice && <p className="sepay-notice" role="status">{notice}</p>}
      <p className="sepay-note">Webhook cần URL HTTPS công khai. Khi chạy trên localhost, SePay không gọi được vào máy bạn; hãy dùng địa chỉ đã triển khai hoặc tunnel HTTPS.</p>
    </div>
  );
}
