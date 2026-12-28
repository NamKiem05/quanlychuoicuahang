"use client";

import { useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { updateStorePaymentSettings } from "../actions";

type BankOption = { code: string; name: string; fullName: string };

/**
 * Owner form for the store's receiving bank account, with a live preview of the transfer
 * details customers see under the order QR. The server action re-validates every field.
 */
export default function PaymentAccountForm({ storeId, hasKey, banks, initial }: {
  storeId: string;
  /** The store has a SePay key; saving with QR off or another account removes it (updateStorePaymentSettings). */
  hasKey: boolean;
  banks: BankOption[];
  initial: { bankCode: string; accountNumber: string; accountName: string; enabled: boolean };
}) {
  const [bankCode, setBankCode] = useState(initial.bankCode);
  const [accountNumber, setAccountNumber] = useState(initial.accountNumber);
  const [accountName, setAccountName] = useState(initial.accountName);
  const [enabled, setEnabled] = useState(initial.enabled);
  const dropsKey = hasKey && (!enabled || bankCode !== initial.bankCode || accountNumber !== initial.accountNumber);
  const bank = banks.find((option) => option.code === bankCode);

  return (
    <div className="pay-account">
      <form action={updateStorePaymentSettings}>
        <input type="hidden" name="__active_store_id" value={storeId} />
        <input type="hidden" name="is_enabled" value={enabled ? "true" : "false"} />

        <label className="ui-switch pay-enable">
          <input type="checkbox" role="switch" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <i aria-hidden="true" />
          <span>Nhận chuyển khoản qua mã QR<small>{enabled ? "Khách thấy mã QR khi chọn chuyển khoản lúc đặt món." : "Khách chưa chọn được chuyển khoản lúc đặt món."}</small></span>
        </label>

        <div className="ui-form-grid">
          <label className="ui-field ui-span-full"><span className="ui-required">Ngân hàng</span>
            <select className="ui-select" name="bank_code" required value={bankCode} onChange={(event) => setBankCode(event.target.value)}>
              <option value="" disabled>Chọn ngân hàng</option>
              {banks.map((option) => <option value={option.code} key={option.code}>{option.name} · {option.fullName}</option>)}
            </select>
          </label>
          <label className="ui-field"><span className="ui-required">Số tài khoản</span>
            <input className="ui-input" name="account_number" required inputMode="numeric" pattern="[0-9]{6,30}" maxLength={30} value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ""))} placeholder="Chỉ gồm chữ số" />
          </label>
          <label className="ui-field"><span className="ui-required">Tên chủ tài khoản</span>
            <input className="ui-input" name="account_name" required minLength={2} maxLength={100} value={accountName} onChange={(event) => setAccountName(event.target.value)} placeholder="NGUYEN VAN A" />
            <small className="ui-hint">Ghi đúng như trên ứng dụng ngân hàng để khách yên tâm khi chuyển khoản.</small>
          </label>
        </div>
        <div className="ui-form-actions pay-after">{dropsKey
          ? <ConfirmSubmit className="ui-btn ui-btn-primary" confirmLabel="Lưu và ngắt SePay"
              message={`${enabled ? "Đổi tài khoản nhận tiền" : "Tắt thanh toán QR"}? Kết nối SePay hiện tại sẽ bị ngắt. Muốn khách thanh toán QR trở lại, bạn cần tạo khóa mới và dán vào SePay.`}>Lưu tài khoản nhận tiền</ConfirmSubmit>
          : <button className="ui-btn ui-btn-primary" type="submit">Lưu tài khoản nhận tiền</button>}</div>
      </form>

      <aside className="pay-preview" aria-label="Xem trước thông tin khách thấy">
        <div className="pay-preview-head"><h3>Khách sẽ thấy</h3>{!enabled && <span className="ui-badge">Đang tắt</span>}</div>
        <div className="pay-preview-qr" aria-hidden="true"><SidebarIcon name="qr" /><span>Mã QR của đơn</span></div>
        <dl className="pay-details">
          <div><dt>Ngân hàng</dt><dd>{bank ? bank.name : "—"}</dd></div>
          <div><dt>Số tài khoản</dt><dd>{accountNumber || "—"}</dd></div>
          <div><dt>Chủ tài khoản</dt><dd>{accountName || "—"}</dd></div>
          <div><dt>Nội dung</dt><dd>Mã đơn, tự điền</dd></div>
        </dl>
        <p className="ui-hint">Mỗi đơn có mã QR riêng, đã gồm số tiền và nội dung chuyển khoản.</p>
      </aside>
    </div>
  );
}
