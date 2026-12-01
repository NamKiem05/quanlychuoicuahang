import { splitItemOptions } from "@/lib/kitchen-ticket";
import KitchenPrint from "./kitchen-print";
import "./kitchen-ticket.css";

type TicketOrder = {
  public_code: string;
  customer_name: string;
  customer_note: string | null;
  fulfillment: string;
  estimated_ready_at: string | null;
  created_at: string;
};
type TicketItem = { id: string; product_name_snapshot: string; quantity: number };

const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
const date = (value: string) => new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

/** Kitchen ticket for an 80mm thermal printer: big order code, dishes and options, customer note, no prices. */
export default function KitchenTicket({ storeName, order, tableName = null, items, autoPrint }: { storeName: string; order: TicketOrder; tableName?: string | null; items: TicketItem[]; autoPrint: boolean }) {
  const totalPortions = items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <main className="kitchen-ticket-page">
      <KitchenPrint autoPrint={autoPrint} />
      <article className="kitchen-ticket" aria-label={`Phiếu bếp đơn ${order.public_code}`}>
        <header>
          <span className="kitchen-ticket-store">{storeName}</span>
          <span className="kitchen-ticket-title">PHIẾU BẾP</span>
          <strong className="kitchen-ticket-code">{order.public_code}</strong>
          <span className="kitchen-ticket-mode">{order.fulfillment === "delivery" ? "GIAO HÀNG" : order.fulfillment === "dine_in" ? `TẠI BÀN · ${(tableName ?? "").toUpperCase()}` : "KHÁCH ĐẾN LẤY"}</span>
          <span>Đặt lúc {time(order.created_at)} · {date(order.created_at)}</span>
          {order.estimated_ready_at && <span className="kitchen-ticket-ready">Hẹn xong lúc {time(order.estimated_ready_at)}</span>}
          <span>Khách: {order.customer_name}</span>
        </header>
        <ol className="kitchen-ticket-items">
          {items.map((item) => {
            const { name, options } = splitItemOptions(item.product_name_snapshot);
            return (
              <li key={item.id}>
                <span className="kitchen-ticket-qty">{item.quantity} ×</span>
                <div>
                  <b>{name}</b>
                  {options.map((option) => <span key={option}>– {option}</span>)}
                </div>
              </li>
            );
          })}
        </ol>
        {!items.length && <p>Không có thông tin món.</p>}
        {order.customer_note && <p className="kitchen-ticket-note"><b>GHI CHÚ:</b> {order.customer_note}</p>}
        <footer>Tổng: {totalPortions} phần · {items.length} dòng món</footer>
      </article>
    </main>
  );
}
