"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import { requestTableTransfer, settleTableBill, voidTableBill, type TableTransferRequest } from "../actions";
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
type TransferState =
  | { mode: "loading" }
  /** SePay is live: the QR carries the bill's reference and the bill closes when the money arrives. */
  | { mode: "auto"; requestId: string; reference: string; amount: number; status: "open" | "replaced" | "paid" | "review"; received: number | null; reason: string | null }
  /** No SePay connection: a readable note, the staff confirm by hand. */
  | { mode: "manual"; note: string }
  | { mode: "error"; reason: Exclude<Extract<TableTransferRequest, { ok: false }>["reason"], "sepay-off"> };

const transferErrors: Record<Extract<TransferState, { mode: "error" }>["reason"], string> = {
  "cash-shift-required": "Bạn cần mở ca trước khi thu tiền.",
  changed: "Hóa đơn bàn vừa thay đổi. Tải lại trang rồi thu tiền lại.",
  unconfirmed: "Còn lần gọi món chưa xác nhận. Xác nhận hoặc từ chối trước khi thu tiền.",
  promotion: "Mã giảm giá không còn dùng được. Bỏ mã rồi thử lại.",
  failed: "Chưa tạo được mã QR. Thử lại sau ít phút.",
};

const reviewReasons: Record<string, string> = {
  amount_mismatch: "số tiền không khớp với hóa đơn",
  account_mismatch: "tiền vào tài khoản khác với tài khoản của quán",
  table_bill_changed: "hóa đơn bàn đã thay đổi sau khi khách quét mã",
};

export function BillSettle({ storeId, storeSlug, tableId, tableName, orderIds, total, disabled, promotions, bank, owner }: {
  storeId: string; storeSlug: string; tableId: string; tableName: string; orderIds: string[]; total: number; disabled: boolean; promotions: boolean;
  /** Receiving account set by the owner; null when none is set up yet. */
  bank: { bank_code: string; bank_name: string; account_number: string; account_name: string } | null;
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
  // Transfer: "Thu tiền" opens the QR. With SePay the bill closes by itself when the money arrives
  // (the dialog polls the request); without it the staff confirm by hand once they see the money.
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const qrDialog = useRef<HTMLDialogElement>(null);
  const [transfer, setTransfer] = useState<TransferState>({ mode: "loading" });
  async function openQr() {
    qrDialog.current?.showModal();
    if (!bank || !form.current) { setTransfer({ mode: "manual", note: tableTransferNote(tableName, new Date()) }); return; }
    setTransfer({ mode: "loading" });
    const values = new FormData(form.current);
    values.set("__active_store_id", storeId);
    let result: TableTransferRequest;
    try { result = await requestTableTransfer(values); } catch { result = { ok: false, reason: "failed" }; }
    if (!qrDialog.current?.open) return;
    if (result.ok) setTransfer({ mode: "auto", requestId: result.requestId, reference: result.reference, amount: result.amount, status: "open", received: null, reason: null });
    else if (result.reason === "sepay-off") setTransfer({ mode: "manual", note: tableTransferNote(tableName, new Date()) });
    else setTransfer({ mode: "error", reason: result.reason });
  }
  function closeQr() { qrDialog.current?.close(); }
  const waiting = transfer.mode === "auto" && (transfer.status === "open" || transfer.status === "replaced") ? transfer.requestId : null;
  useEffect(() => {
    if (!waiting) return;
    const supabase = createClient();
    let stopped = false;
    const poll = window.setInterval(async () => {
      const { data } = await supabase.rpc("store_table_bill_transfer_status", { p_store_id: storeId, p_request_id: waiting });
      if (stopped || !data) return;
      const row = data as { status: "open" | "replaced" | "paid" | "review"; received_vnd: number | null; review_reason: string | null };
      if (row.status === "open" || row.status === "replaced") return;
      setTransfer((current) => current.mode === "auto" && current.requestId === waiting
        ? { ...current, status: row.status, received: row.received_vnd === null ? null : Number(row.received_vnd), reason: row.review_reason }
        : current);
    }, 3000);
    return () => { stopped = true; window.clearInterval(poll); };
  }, [waiting, storeId]);
  const paid = transfer.mode === "auto" && transfer.status === "paid";
  const due = transfer.mode === "auto" ? transfer.amount : payable;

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
            <button type="button" onClick={() => { setApplied(null); setCode(""); }}>Bỏ mã</button>
          </div>
        : <div className="to-promo">
            <input value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setMessage(""); }}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void apply(); } }}
              maxLength={24} placeholder="Mã giảm giá (nếu có)" aria-label={`Mã giảm giá cho ${tableName}`} autoCapitalize="characters" />
            <button type="button" disabled={checking || !code.trim()} onClick={() => void apply()}>{checking ? "Đang kiểm tra…" : "Áp dụng"}</button>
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
        ? <button type="button" className="to-settle" disabled={disabled} onClick={() => void openQr()}>Thu tiền · {money(payable)}</button>
        : <ConfirmSubmit className="to-settle" disabled={disabled}
            message={applied ? `Thu ${money(payable)} bằng ${methodLabel} của ${tableName} (mã ${applied.code} giảm ${money(applied.discount)}) và đóng hóa đơn?` : `Thu ${money(total)} bằng ${methodLabel} của ${tableName} và đóng hóa đơn?`}>
            Thu tiền · {money(payable)}
          </ConfirmSubmit>}
      <dialog ref={qrDialog} className="to-qr-dialog" aria-labelledby={`to-qr-title-${tableId}`}
        onClose={() => { if (paid) router.refresh(); setTransfer({ mode: "loading" }); }}>
        <header>
          <div><h2 id={`to-qr-title-${tableId}`}>Chuyển khoản · {tableName}</h2><p>Cho khách quét mã bằng ứng dụng ngân hàng.</p></div>
          <button type="button" className="to-qr-close" aria-label="Đóng" onClick={closeQr}>×</button>
        </header>
        {paid
          ? <div className="to-qr-done" role="status">
              <span aria-hidden="true">✓</span>
              <b>Đã nhận {money(transfer.received ?? due)}</b>
              <p>SePay đã báo tiền vào tài khoản. Hóa đơn {tableName} đã đóng và ghi nhận là chuyển khoản.</p>
            </div>
          : transfer.mode === "loading"
            ? <p className="to-qr-wait" role="status">Đang tạo mã QR…</p>
            : transfer.mode === "error"
              ? <p className="to-qr-missing" role="alert">{transferErrors[transfer.reason]}</p>
              : !bank
                ? <p className="to-qr-missing" role="alert">Cửa hàng chưa có tài khoản nhận tiền nên chưa tạo được mã QR.{owner ? <> <Link href="/dashboard/payment">Thiết lập tài khoản →</Link></> : " Hãy báo chủ quán thiết lập ở trang Thanh toán."}</p>
                : <>
                  <BankTransferQr details={{ ...bank, amount: due, reference: transfer.mode === "auto" ? transfer.reference : transfer.note }} />
                  <button type="button" className="to-button to-qr-print" onClick={() => window.print()}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6 M6 18H4v-7h16v7h-2 M7 14h10v7H7z" /></svg>In mã QR
                  </button>
                </>}
        {transfer.mode === "auto" && !paid && (transfer.status === "review"
          ? <p className="to-qr-review" role="alert">Đã nhận {money(transfer.received ?? 0)} nhưng {reviewReasons[transfer.reason ?? ""] ?? "giao dịch cần kiểm tra"}, nên hóa đơn chưa đóng. Kiểm tra ứng dụng ngân hàng rồi xác nhận tay.</p>
          : <p className="to-qr-live" role="status"><span aria-hidden="true" />Đang chờ tiền về. Hóa đơn tự đóng khi SePay báo đã nhận đúng {money(due)}.</p>)}
        {transfer.mode === "manual" && bank && <p className="to-qr-check">Chỉ bấm xác nhận khi đã thấy <b>{money(due)}</b> vào tài khoản. Hóa đơn bàn sẽ đóng và ghi nhận là chuyển khoản.</p>}
        <footer className={paid ? "is-done" : undefined}>
          {paid
            ? <button type="button" className="to-settle" onClick={closeQr}>Xong</button>
            : <>
              <button type="button" className="to-button" onClick={closeQr}>Để sau</button>
              {transfer.mode === "auto" && transfer.status !== "review"
                ? <QrConfirm quiet label="Khách đã chuyển · Xác nhận tay" />
                : <QrConfirm label={transfer.mode === "auto" ? "Đã kiểm tra · Đóng hóa đơn" : `Đã nhận ${money(due)} · Đóng hóa đơn`} />}
            </>}
        </footer>
      </dialog>
    </form>
  );
}

/** Inside the QR dialog: submits the bill (the dialog sits in the settle form). */
function QrConfirm({ label, quiet }: { label: string; quiet?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={quiet ? "to-button" : "to-settle"} disabled={pending} aria-busy={pending}>{pending ? "Đang xử lý…" : label}</button>;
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
          <select name="reason" required value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="" disabled>Chọn lý do</option>
            {voidReasons.map((label) => <option key={label} value={label}>{label}</option>)}
            <option value="other">Lý do khác</option>
          </select>
        </label>
        {reason === "other" && <label>Nhập lý do<input name="reason_other" required minLength={2} maxLength={200} placeholder="Ví dụ: Bàn thử nghiệm" /></label>}
        <p>Mọi lần gọi trên hóa đơn này ({money(total)}) sẽ bị hủy và không tính doanh thu. Món chưa làm xong được hoàn lại số phần.</p>
        <ConfirmSubmit className="to-button is-quiet" message={`Hủy toàn bộ hóa đơn ${tableName} (${money(total)})? Không thể hoàn tác.`}>Xác nhận hủy hóa đơn</ConfirmSubmit>
      </form>
    </details>
  );
}

/** Submit button that asks first (settling a bill, rejecting a round); locked while its form is sent. */
export function ConfirmSubmit({ message, className, disabled, children }: { message: string; className?: string; disabled?: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={disabled || pending} aria-busy={pending} onClick={(event) => { if (!window.confirm(message)) event.preventDefault(); }}>{pending ? "Đang xử lý…" : children}</button>;
}

/** Submit button that shows at once that the change is on its way (order status steps). */
export function PendingSubmit({ children, pendingLabel = "Đang cập nhật…", disabled, ...button }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...button} type="submit" disabled={disabled || pending} aria-busy={pending}>{pending ? pendingLabel : children}</button>;
}

