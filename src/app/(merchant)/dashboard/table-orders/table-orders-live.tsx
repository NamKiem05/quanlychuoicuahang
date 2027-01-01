"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { createClient } from "@/lib/supabase/client";
import { requestTableTransfer, settleTableBill, voidTableBill } from "../actions";
import TransferDialog, { type StoreBank, type TransferProgress } from "./transfer-dialog";
import { tableTransferNote } from "@/lib/table-transfer";

/**
 * Reloads the board when an order of this store changes (realtime, RLS limits it to the store) and
 * every 20 seconds as a fallback, while the tab is visible.
 */
export default function TableOrdersLive({ storeId }: { storeId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    let timer: number | undefined;
    let disposed = false;
    function queueRefresh() {
      if (disposed || document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        // An open transfer QR keeps the board as it is: the dialog shows the payment itself, then refreshes.
        if (document.querySelector(".to-qr-dialog[open]")) { queueRefresh(); return; }
        if (!document.hidden) router.refresh();
      }, 300);
    }
    const channel = supabase.channel(`table-orders:${storeId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `store_id=eq.${storeId}` }, queueRefresh)
      .subscribe();
    const interval = window.setInterval(queueRefresh, 20_000);
    document.addEventListener("visibilitychange", queueRefresh);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", queueRefresh);
      void supabase.removeChannel(channel);
    };
  }, [router, storeId]);
  return null;
}

const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;

/**
 * Payment of one table bill, with an optional coupon for the whole bill. "Áp dụng" previews the
 * discount (preview_store_promotion, same checks as checkout); the settle action applies it again in
 * the database together with the payment, so a preview that went stale only fails the payment.
 */
export function BillSettle({ storeId, storeSlug, tableId, tableName, orderIds, total, disabled, promotions, bank, owner }: {
  storeId: string; storeSlug: string; tableId: string; tableName: string; orderIds: string[]; total: number; disabled: boolean; promotions: boolean;
  /** Receiving account set by the owner; null when none is set up yet. */
  bank: StoreBank | null;
  owner: boolean;
}) {
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<{ code: string; discount: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  // How the guest pays, kept on the bill for the end-of-day cash reconciliation (202612040005).
  const [method, setMethod] = useState<"cash" | "bank_transfer">("cash");
  const methodLabel = method === "cash" ? "tiền mặt" : "chuyển khoản";
  const payable = applied ? Math.max(0, total - applied.discount) : total;
  // Transfer: "Thu tiền" opens the QR (TransferDialog), with the coupon applied so far.
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [qrNote, setQrNote] = useState<string | null>(null);
  function requestQr() {
    const values = new FormData(form.current!);
    values.set("__active_store_id", storeId);
    return requestTableTransfer(values);
  }
  async function qrProgress(requestId: string) {
    const { data } = await createClient().rpc("store_table_bill_transfer_status", { p_store_id: storeId, p_request_id: requestId });
    return data as TransferProgress | null;
  }

  async function apply() {
    const value = code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(value)) { setMessage("Mã gồm 3–24 chữ, số hoặc dấu gạch ngang."); return; }
    setChecking(true);
    setMessage("");
    const { data, error } = await createClient().rpc("preview_store_promotion", {
      requested_store_slug: storeSlug, requested_promotion_code: value, requested_subtotal_vnd: total,
    });
    setChecking(false);
    if (error || !data || data.error) {
      setApplied(null);
      setMessage(data?.error === "too_many_promotion_attempts"
        ? "Đã nhập sai mã nhiều lần. Thử lại sau 10 phút."
        : "Mã không dùng được: sai mã, hết hạn, hết lượt hoặc hóa đơn chưa đủ giá trị tối thiểu.");
      return;
    }
    setApplied({ code: String(data.promotion_code), discount: Number(data.discount_vnd) });
  }

  return (
    <form ref={form} action={settleTableBill} className="to-settle-form">
      <input type="hidden" name="table_id" value={tableId} />
      {orderIds.map((id) => <input key={id} type="hidden" name="order_ids" value={id} />)}
      <input type="hidden" name="promotion_code" value={applied?.code ?? ""} />
      {promotions && !disabled && (applied
        ? <div className="to-promo-applied">
            <span><b>{applied.code}</b> · giảm {money(applied.discount)}</span>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => { setApplied(null); setCode(""); }}>Bỏ mã</button>
          </div>
        : <div className="to-promo">
            <input className="ui-input" value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setMessage(""); }}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void apply(); } }}
              maxLength={24} placeholder="Mã giảm giá (nếu có)" aria-label={`Mã giảm giá cho ${tableName}`} autoCapitalize="characters" />
            <button type="button" className="ui-btn" disabled={checking || !code.trim()} onClick={() => void apply()}>{checking ? "Đang kiểm tra…" : "Áp dụng"}</button>
          </div>)}
      {message && <p className="to-promo-message" role="alert">{message}</p>}
      <fieldset className="to-pay-method" disabled={disabled}>
        <legend>Khách trả bằng</legend>
        <label><input type="radio" name="counter_payment_method" value="cash" checked={method === "cash"} onChange={() => setMethod("cash")} />Tiền mặt</label>
        <label><input type="radio" name="counter_payment_method" value="bank_transfer" checked={method === "bank_transfer"} onChange={() => setMethod("bank_transfer")} />Chuyển khoản</label>
      </fieldset>
      <dl className="to-bill-lines">
        {applied && <><div><dt>Tạm tính</dt><dd>{money(total)}</dd></div><div className="is-discount"><dt>Giảm giá ({applied.code})</dt><dd>−{money(applied.discount)}</dd></div></>}
        <div className="is-total"><dt>{applied ? "Khách trả" : "Tổng bàn"}</dt><dd>{money(payable)}</dd></div>
      </dl>
      {method === "bank_transfer"
        ? <button type="button" className="ui-btn ui-btn-primary to-settle" disabled={disabled} onClick={() => setQrNote(tableTransferNote(tableName, new Date()))}>Thu tiền · {money(payable)}</button>
        : <ConfirmSubmit className="ui-btn ui-btn-primary to-settle" confirmLabel="Đã thu tiền" disabled={disabled}
            message={applied ? `Thu ${money(payable)} bằng ${methodLabel} của ${tableName} và đóng hóa đơn? Đã giảm ${money(applied.discount)} theo mã ${applied.code}.` : `Thu ${money(total)} bằng ${methodLabel} của ${tableName} và đóng hóa đơn?`}>
            Thu tiền · {money(payable)}
          </ConfirmSubmit>}
      {qrNote && <TransferDialog id={`to-qr-title-${tableId}`} label={tableName} bank={bank} owner={owner} amount={payable} note={qrNote}
        doneText={`SePay đã báo tiền vào tài khoản. Hóa đơn ${tableName} đã đóng và ghi nhận là chuyển khoản.`}
        request={requestQr} progress={qrProgress} confirm={(button) => <QrConfirm {...button} />}
        onClose={(paid) => { setQrNote(null); if (paid) router.refresh(); }} />}
    </form>
  );
}

/** Inside the QR dialog: submits the bill (the dialog sits in the settle form). */
function QrConfirm({ label, quiet }: { label: string; quiet?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={quiet ? "ui-btn" : "ui-btn ui-btn-primary"} disabled={pending} aria-busy={pending}>{pending ? "Đang xử lý…" : label}</button>;
}

const voidReasons = ["Khách bỏ về không thanh toán", "Nhân viên nhập nhầm món", "Khách đổi ý, chưa dùng món"];

/** Owner-only: void the rounds shown on the bill, with a required reason (store_void_table_bill). */
export function BillVoid({ tableId, tableName, orderIds, total }: { tableId: string; tableName: string; orderIds: string[]; total: number }) {
  const [reason, setReason] = useState("");
  return (
    <details className="to-void">
      <summary>Hủy hóa đơn bàn</summary>
      <form action={voidTableBill}>
        <input type="hidden" name="table_id" value={tableId} />
        {orderIds.map((id) => <input key={id} type="hidden" name="order_ids" value={id} />)}
        <label>Lý do hủy
          <select className="ui-select" name="reason" required value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="" disabled>Chọn lý do</option>
            {voidReasons.map((label) => <option key={label} value={label}>{label}</option>)}
            <option value="other">Lý do khác</option>
          </select>
        </label>
        {reason === "other" && <label>Nhập lý do<input className="ui-input" name="reason_other" required minLength={2} maxLength={200} placeholder="Ví dụ: Bàn thử nghiệm" /></label>}
        <p>Mọi lần gọi trên hóa đơn này ({money(total)}) sẽ bị hủy và không tính doanh thu. Món chưa làm xong được hoàn lại số phần.</p>
        <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" confirmLabel="Hủy hóa đơn" danger message={`Hủy toàn bộ hóa đơn ${tableName} (${money(total)})? Không thể hoàn tác.`}>Xác nhận hủy hóa đơn</ConfirmSubmit>
      </form>
    </details>
  );
}

/** Submit button that shows at once that the change is on its way (order status steps). */
export function PendingSubmit({ children, pendingLabel = "Đang cập nhật…", disabled, ...button }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...button} type="submit" disabled={disabled || pending} aria-busy={pending}>{pending ? pendingLabel : children}</button>;
}

