"use client";

import "./refund-account.css";
import { banks } from "@viet-qr/core";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isOrderLookupBlocked, orderLookupBlockedMessage } from "@/lib/order-lookup";
import {
  bankShortName, cleanAccountNumber, maskedAccount, normalizeHolderName, refundAccountError, refundAccountMessages, type RefundAccountInput,
} from "@/lib/refund-account";

const bankOptions = banks.map(({ code, name }) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
const bankCodes = bankOptions.map((bank) => bank.code);

export type SavedRefundAccount = { holder_name: string; bank_code: string; account_last4: string; submitted_at: string; updated_at?: string };

/** The three fields, read back with readRefundAccount. The name is typed in capitals without accents as you go. */
export function RefundAccountFields({ initial }: { initial?: Partial<RefundAccountInput> }) {
  const [holder, setHolder] = useState(initial?.holder ?? "");
  return (
    <div className="refund-acc-fields">
      <label><span>Tên chủ tài khoản</span>
        <input name="refund_holder" value={holder} onChange={(event) => setHolder(normalizeHolderName(event.target.value))}
          required minLength={2} maxLength={50} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="NGUYEN VAN A" />
        <small>Viết hoa không dấu, đúng như tên trên tài khoản ngân hàng.</small>
      </label>
      <label><span>Số tài khoản</span>
        <input name="refund_account" defaultValue={initial?.account} required inputMode="numeric" autoComplete="off" maxLength={24} placeholder="Ví dụ: 0123456789" />
      </label>
      <label><span>Ngân hàng</span>
        <select name="refund_bank" defaultValue={initial?.bank ?? ""} required>
          <option value="" disabled>Chọn ngân hàng</option>
          {bankOptions.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
        </select>
      </label>
    </div>
  );
}

/** The fields of a submitted form, or the message to show when one is wrong. */
export function readRefundAccount(formData: FormData): { value: RefundAccountInput } | { error: string } {
  const value = {
    holder: normalizeHolderName(String(formData.get("refund_holder") ?? "")).trim(),
    account: cleanAccountNumber(String(formData.get("refund_account") ?? "")),
    bank: String(formData.get("refund_bank") ?? ""),
  };
  const problem = refundAccountError(value, bankCodes);
  return problem ? { error: refundAccountMessages[problem] } : { value };
}

/** Database answers about the account, in words for the guest. */
export function refundAccountFailure(message: string) {
  if (message.includes("invalid refund account")) return "Thông tin tài khoản chưa hợp lệ. Hãy kiểm tra tên, số tài khoản và ngân hàng.";
  if (message.includes("refund account required")) return "Đơn đã chuyển khoản: hãy nhập tài khoản để cửa hàng hoàn tiền.";
  if (message.includes("refund account locked")) return "Cửa hàng đã nhận tài khoản của bạn. Muốn đổi tài khoản, hãy gọi cửa hàng.";
  if (message.includes("refund account unavailable")) return "Đơn này không còn chờ hoàn tiền. Hãy tải lại trang.";
  return "Chưa gửi được thông tin. Hãy thử lại.";
}

/**
 * Refund of a cancelled, paid transfer order (orderRefundStatus): the account the guest gave, masked, or the
 * form to give it (an order the store cancelled). Given once: to change it the guest calls the store (202612280001).
 */
export default function RefundAccountBox({ code, phone, refunded }: { code: string; phone: string; refunded: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [saved, setSaved] = useState<SavedRefundAccount | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.rpc("guest_refund_account", { requested_public_code: code, requested_customer_phone: phone })
      .then(({ data, error: loadError }) => { if (active) setSaved(loadError ? null : (data as SavedRefundAccount | null)); });
    return () => { active = false; };
  }, [supabase, code, phone, refunded]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const read = readRefundAccount(new FormData(event.currentTarget));
    if ("error" in read) { setError(read.error); return; }
    setError("");
    setSending(true);
    try {
      const { data, error: saveError } = await supabase.rpc("guest_submit_refund_account", {
        requested_public_code: code, requested_customer_phone: phone,
        requested_holder_name: read.value.holder, requested_account_number: read.value.account, requested_bank_code: read.value.bank,
      });
      if (saveError) { setError(isOrderLookupBlocked(saveError) ? orderLookupBlockedMessage : refundAccountFailure(saveError.message)); return; }
      if (data?.error) { setError(refundAccountFailure(data.error)); return; }
      setSaved(data as SavedRefundAccount);
    } catch {
      setError("Chưa gửi được thông tin. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      setSending(false);
    }
  }

  if (saved === undefined) return null;
  if (saved) {
    return (
      <div className="refund-acc-saved">
        <span>{refunded ? "Tài khoản đã nhận hoàn tiền" : "Tài khoản nhận hoàn tiền đã gửi cửa hàng"}</span>
        <b>{saved.holder_name}</b>
        <small>{bankShortName(saved.bank_code)} · {maskedAccount(saved.account_last4)}</small>
        {!refunded && <p>Muốn đổi tài khoản, hãy gọi cửa hàng.</p>}
      </div>
    );
  }
  if (refunded) return null;
  return (
    <form className="refund-acc-form" onSubmit={submit}>
      <b>Nhập tài khoản để nhận lại tiền</b>
      <p>Cửa hàng sẽ chuyển trả tiền vào tài khoản này. Chỉ chủ cửa hàng xem được số tài khoản đầy đủ. Đã gửi thì không sửa được nữa, hãy kiểm tra kỹ.</p>
      <RefundAccountFields />
      {error && <p className="order-error" role="alert">{error}</p>}
      <div className="refund-acc-actions">
        <button type="submit" className="is-primary" disabled={sending}>{sending ? "Đang gửi…" : "Gửi cho cửa hàng"}</button>
      </div>
    </form>
  );
}
