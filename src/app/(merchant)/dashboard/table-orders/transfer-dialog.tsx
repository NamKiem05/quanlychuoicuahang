"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import DialogHead from "@/components/ui/dialog-head";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import type { TableTransferRequest } from "../actions";

/** Receiving account set by the owner (/dashboard/payment). */
export type StoreBank = { bank_code: string; bank_name: string; account_number: string; account_name: string };
export type TransferProgress = { status: "open" | "replaced" | "paid" | "review"; received_vnd: number | null; review_reason: string | null };

const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;

type TransferState =
  | { mode: "loading" }
  /** SePay is live: the QR carries its own reference and the bill closes when the money arrives. */
  | { mode: "auto"; requestId: string; reference: string; amount: number; status: TransferProgress["status"]; received: number | null; reason: string | null }
  /** No SePay connection: a readable note, the staff confirm by hand. */
  | { mode: "manual" }
  | { mode: "error"; reason: Exclude<Extract<TableTransferRequest, { ok: false }>["reason"], "sepay-off"> };

const transferErrors: Record<Extract<TransferState, { mode: "error" }>["reason"], string> = {
  "cash-shift-required": "Bạn cần mở ca trước khi thu tiền.",
  changed: "Hóa đơn vừa thay đổi. Tải lại trang rồi thu tiền lại.",
  unconfirmed: "Còn lần gọi món chưa xác nhận. Xác nhận hoặc từ chối trước khi thu tiền.",
  promotion: "Mã giảm giá không còn dùng được. Bỏ mã rồi thử lại.",
  failed: "Chưa tạo được mã QR. Thử lại sau ít phút.",
};

const reviewReasons: Record<string, string> = {
  amount_mismatch: "số tiền không khớp với hóa đơn",
  account_mismatch: "tiền vào tài khoản khác với tài khoản của quán",
  table_bill_changed: "hóa đơn bàn đã thay đổi sau khi khách quét mã",
};

/**
 * Transfer QR for a bill taken at the counter (a table or a takeaway). Rendered only while open. With
 * SePay it waits for the money and shows when it came; without it the staff confirm once they see it.
 */
export default function TransferDialog({ id, label, bank, owner, amount, note, doneText, request, progress, confirm, onClose }: {
  id: string; label: string; bank: StoreBank | null; owner: boolean; amount: number;
  /** Transfer note of the QR when SePay is not connected. */
  note: string;
  doneText: string;
  request: () => Promise<TableTransferRequest>;
  progress: (requestId: string) => Promise<TransferProgress | null>;
  /** The button that closes the bill by hand. */
  confirm: (button: { label: string; quiet: boolean }) => ReactNode;
  onClose: (paid: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [transfer, setTransfer] = useState<TransferState>(bank ? { mode: "loading" } : { mode: "manual" });
  const latest = useRef({ request, progress });
  useEffect(() => { latest.current = { request, progress }; });

  const asked = useRef(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (!bank || asked.current) return;
    asked.current = true;
    latest.current.request().catch((): TableTransferRequest => ({ ok: false, reason: "failed" })).then((result) => {
      if (result.ok) setTransfer({ mode: "auto", requestId: result.requestId, reference: result.reference, amount: result.amount, status: "open", received: null, reason: null });
      else if (result.reason === "sepay-off") setTransfer({ mode: "manual" });
      else setTransfer({ mode: "error", reason: result.reason });
    });
  }, [bank]);

  const waiting = transfer.mode === "auto" && (transfer.status === "open" || transfer.status === "replaced") ? transfer.requestId : null;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const poll = window.setInterval(async () => {
      const row = await latest.current.progress(waiting).catch(() => null);
      if (stopped || !row || row.status === "open" || row.status === "replaced") return;
      setTransfer((current) => current.mode === "auto" && current.requestId === waiting
        ? { ...current, status: row.status, received: row.received_vnd === null ? null : Number(row.received_vnd), reason: row.review_reason }
        : current);
    }, 3000);
    return () => { stopped = true; window.clearInterval(poll); };
  }, [waiting]);

  const paid = transfer.mode === "auto" && transfer.status === "paid";
  const due = transfer.mode === "auto" ? transfer.amount : amount;
  const close = () => dialog.current?.close();

  return (
    <dialog ref={dialog} className="ui-dialog to-qr-dialog" aria-labelledby={id} onClose={() => onClose(paid)}>
      <DialogHead id={id} title={<>Chuyển khoản · {label}</>} note="Cho khách quét mã bằng ứng dụng ngân hàng." onClose={close} />
      {paid
        ? <div className="to-qr-done" role="status">
            <span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg></span>
            <b>Đã nhận {money(transfer.received ?? due)}</b>
            <p>{doneText}</p>
          </div>
        : transfer.mode === "loading"
          ? <p className="to-qr-wait" role="status">Đang tạo mã QR…</p>
          : transfer.mode === "error"
            ? <p className="to-qr-missing" role="alert">{transferErrors[transfer.reason]}</p>
            : !bank
              ? <p className="to-qr-missing" role="alert">Cửa hàng chưa có tài khoản nhận tiền nên chưa tạo được mã QR.{owner ? <> <Link href="/dashboard/payment">Thiết lập tài khoản</Link></> : " Hãy báo chủ quán thiết lập ở trang Thanh toán."}</p>
              : <>
                <BankTransferQr details={{ ...bank, amount: due, reference: transfer.mode === "auto" ? transfer.reference : note }} />
                <button type="button" className="ui-btn to-qr-print" onClick={() => window.print()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6 M6 18H4v-7h16v7h-2 M7 14h10v7H7z" /></svg>In mã QR
                </button>
              </>}
      {transfer.mode === "auto" && !paid && (transfer.status === "review"
        ? <p className="to-qr-review" role="alert">Đã nhận {money(transfer.received ?? 0)} nhưng {reviewReasons[transfer.reason ?? ""] ?? "giao dịch cần kiểm tra"}, nên hóa đơn chưa đóng. Kiểm tra ứng dụng ngân hàng rồi xác nhận tay.</p>
        : <p className="to-qr-live" role="status"><span aria-hidden="true" />Đang chờ tiền về. Hóa đơn tự đóng khi SePay báo đã nhận đúng {money(due)}.</p>)}
      {transfer.mode === "manual" && bank && <p className="to-qr-check">Chỉ bấm xác nhận khi đã thấy <b>{money(due)}</b> vào tài khoản. Hóa đơn sẽ đóng và ghi nhận là chuyển khoản.</p>}
      <footer className={paid ? "is-done" : undefined}>
        {paid
          ? <button type="button" className="ui-btn ui-btn-primary to-settle" onClick={close}>Xong</button>
          : <>
            <button type="button" className="ui-btn" onClick={close}>Để sau</button>
            {transfer.mode === "auto" && transfer.status !== "review"
              ? confirm({ quiet: true, label: "Khách đã chuyển · Xác nhận tay" })
              : confirm({ quiet: false, label: transfer.mode === "auto" ? "Đã kiểm tra · Đóng hóa đơn" : `Đã nhận ${money(due)} · Đóng hóa đơn` })}
          </>}
      </footer>
    </dialog>
  );
}
