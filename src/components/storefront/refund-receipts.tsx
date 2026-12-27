"use client";

import "./refund-account.css";
import { useEffect, useState } from "react";
import { loadGuestRefunds, type GuestRefund } from "./refund-receipts-action";

const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;
const time = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });

/**
 * What the store recorded as refunded for this order, each with the photo of the transfer the store had
 * to attach (202612270002). Shows nothing while loading or when there is no refund.
 */
export default function RefundReceipts({ code, phone }: { code: string; phone: string }) {
  const [refunds, setRefunds] = useState<GuestRefund[] | null>(null);

  useEffect(() => {
    let live = true;
    loadGuestRefunds(code, phone).then((rows) => { if (live) setRefunds(rows); }, () => { if (live) setRefunds([]); });
    return () => { live = false; };
  }, [code, phone]);

  if (!refunds?.length) return null;
  return <div className="refund-receipts">
    <b>Biên lai hoàn tiền của cửa hàng</b>
    <ul>{refunds.map((refund) => <li key={`${refund.kind}-${refund.recordedAt}`}>
      <span>Đã hoàn <strong>{money(refund.amount)}</strong> lúc {time(refund.recordedAt)}{refund.kind === "partial" ? " (một phần)" : ""}</span>
      {refund.receiptUrl
        ? <a href={refund.receiptUrl} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- short signed link to a private photo */}
          <img src={refund.receiptUrl} alt={`Biên lai hoàn ${money(refund.amount)}`} loading="lazy" />
          <small>Bấm để xem ảnh lớn</small>
        </a>
        : <small className="refund-receipts-none">{refund.hasReceipt ? "Chưa tải được ảnh biên lai. Hãy tải lại trang." : "Khoản này ghi nhận trước khi cửa hàng phải gửi ảnh biên lai."}</small>}
    </li>)}</ul>
    <p>Nếu bạn chưa nhận được tiền, hãy liên hệ cửa hàng và gửi kèm mã đơn.</p>
  </div>;
}
