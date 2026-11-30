"use client";

import { useState } from "react";
import { updateStorePaymentSettings } from "../actions";

type BankOption = { code: string; name: string; fullName: string };

/**
 * Owner form for the store's receiving bank account, with a live preview of the transfer
 * details customers see under the order QR. The server action re-validates every field.
 */
export default function PaymentAccountForm({ storeId, banks, initial }: {
  storeId: string;
  banks: BankOption[];
  initial: { bankCode: string; accountNumber: string; accountName: string; enabled: boolean };
}) {
  const [bankCode, setBankCode] = useState(initial.bankCode);
  const [accountNumber, setAccountNumber] = useState(initial.accountNumber);
  const [accountName, setAccountName] = useState(initial.accountName);
  const [enabled, setEnabled] = useState(initial.enabled);
  const bank = banks.find((option) => option.code === bankCode);

  return (
    <div className="pay-account">
      <form className="pay-form" action={updateStorePaymentSettings}>
        <input type="hidden" name="__active_store_id" value={storeId} />
        <input type="hidden" name="is_enabled" value={enabled ? "true" : "false"} />

        <div className="pay-switch-row">
          <div>
            <b>Nhận chuyển khoản qua mã QR</b>
            <span>{enabled ? "Khách thấy mã QR khi chọn chuyển khoản lúc đặt món." : "Khách chưa thể chọn chuyển khoản lúc đặt món."}</span>
          </div>
          <button type="button" role="switch" aria-checked={enabled} aria-label="Bật thanh toán QR" className={`pay-switch${enabled ? " is-on" : ""}`} onClick={() => setEnabled((value) => !value)}>
            <span aria-hidden="true" />
          </button>
        </div>

        <label className="pay-field">
          <span>Ngân hàng</span>
          <select name="bank_code" required value={bankCode} onChange={(event) => setBankCode(event.target.value)}>
            <option value="" disabled>Chọn ngân hàng</option>
            {banks.map((option) => <option value={option.code} key={option.code}>{option.name} · {option.fullName}</option>)}
          </select>
        </label>
        <div className="pay-grid">
          <label className="pay-field">
            <span>Số tài khoản</span>
            <input name="account_number" required inputMode="numeric" pattern="[0-9]{6,30}" maxLength={30} value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ""))} placeholder="Chỉ gồm chữ số" />
          </label>
          <label className="pay-field">
            <span>Tên chủ tài khoản</span>
            <input name="account_name" required minLength={2} maxLength={100} value={accountName} onChange={(event) => setAccountName(event.target.value)} placeholder="NGUYEN VAN A" />
          </label>
        </div>
        <p className="pay-hint">Ghi đúng tên chủ tài khoản như trên ứng dụng ngân hàng để khách yên tâm khi chuyển khoản.</p>
        <div className="pay-form-footer">
          <button className="pay-primary" type="submit">Lưu tài khoản nhận tiền</button>
        </div>
      </form>

      <aside className={`pay-preview${enabled ? "" : " is-off"}`} aria-label="Xem trước thông tin khách thấy">
        <span className="pay-preview-label">Khách sẽ thấy</span>
        <div className="pay-preview-card">
          <div className="pay-preview-qr" aria-hidden="true">
            {Array.from({ length: 25 }, (_, index) => <i key={index} className={[0, 1, 5, 6, 3, 4, 8, 9, 15, 16, 20, 21, 12, 7, 13, 18, 23].includes(index) ? "on" : ""} />)}
          </div>
          <dl>
            <div><dt>Ngân hàng</dt><dd>{bank ? bank.name : "—"}</dd></div>
            <div><dt>Số tài khoản</dt><dd className="pay-mono">{accountNumber || "—"}</dd></div>
            <div><dt>Chủ tài khoản</dt><dd>{accountName || "—"}</dd></div>
            <div><dt>Nội dung</dt><dd className="pay-mono">Mã đơn, tự điền</dd></div>
          </dl>
        </div>
        <p>Mỗi đơn có mã QR riêng, đã gồm số tiền và nội dung chuyển khoản.</p>
        {!enabled && <p className="pay-preview-off">Đang tắt: khách chưa thấy phần này.</p>}
      </aside>
    </div>
  );
}
