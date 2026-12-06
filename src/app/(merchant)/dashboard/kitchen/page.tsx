import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { splitItemOptions } from "@/lib/kitchen-ticket";
import { kitchenWaitLevel, minutesWaited, summarizeKitchenItems, waitedLabel } from "@/lib/kitchen-board";
import { setDishSoldOut, updateKitchenOrderStatus } from "../actions";
import { dashboardMessages, formatPrice, redirectToDashboardHome, requireDashboardPage } from "../data";
import TableOrdersLive from "../table-orders/table-orders-live";
import KitchenScreenToggle from "./kitchen-screen-toggle";
import SoldOutDialog, { type SoldOutDish } from "./sold-out-dialog";
import "../table-orders/table-orders.css";
import "./kitchen.css";

export const metadata: Metadata = { title: "Màn hình bếp | Quản lý cửa hàng" };

type Ticket = {
  id: string; public_code: string; status: "confirmed" | "preparing"; fulfillment: string;
  customer_name: string; customer_note: string | null; created_at: string;
  table_name_snapshot: string | null; estimated_ready_at: string | null; cancellation_request_status: string | null;
};
type Item = { id: string; order_id: string; product_name_snapshot: string; quantity: number };
type Dish = { id: string; name: string; category_id: string | null; image_url: string | null; price_vnd: number; sold_out_until: string | null };

const columns = [
  { status: "confirmed", title: "Chờ làm", hint: "Quầy đã nhận đơn", action: { status: "preparing", label: "Bắt đầu làm" } },
  { status: "preparing", title: "Đang làm", hint: "Bấm khi món đã xong", action: { status: "ready", label: "Món đã xong" } },
] as const;

const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });

/*
 * Kitchen screen of a food store: every order the counter has confirmed, from all channels (table,
 * pickup, delivery), as tickets oldest first, plus the total of each dish still to cook. The kitchen
 * only starts and finishes tickets; the board reloads itself when an order changes.
 */
export default async function KitchenPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, store, permissions }, query] = await Promise.all([requireDashboardPage("/dashboard/kitchen"), searchParams]);
  if (!store) redirect("/dashboard");
  const { data: mode } = await supabase.rpc("get_store_merchandise_mode", { target_store: store.id });
  if (mode !== "food") redirectToDashboardHome(permissions, "/dashboard/kitchen");

  const [ticketsResult, upcomingResult, dishesResult, categoriesResult] = await Promise.all([
    supabase.from("orders")
      .select("id, public_code, status, fulfillment, customer_name, customer_note, created_at, table_name_snapshot, estimated_ready_at, cancellation_request_status")
      .eq("store_id", store.id).in("status", ["confirmed", "preparing"])
      .order("created_at").limit(200),
    // Orders still waiting for the counter: what will reach the kitchen next.
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "pending"),
    // Dishes on sale, for "sold out today" (the column comes with migration 202612060004; without it the panel is hidden).
    supabase.from("products").select("id, name, category_id, image_url, price_vnd, sold_out_until").eq("store_id", store.id).eq("status", "active").order("name").limit(500),
    supabase.from("categories").select("id, name").eq("store_id", store.id),
  ]);
  const tickets = (ticketsResult.data ?? []) as Ticket[];
  const itemsResult = tickets.length
    ? await supabase.from("order_items").select("id, order_id, product_name_snapshot, quantity")
      .eq("store_id", store.id).in("order_id", tickets.map((ticket) => ticket.id)).order("created_at")
    : { data: [] as Item[], error: null };
  const items = (itemsResult.data ?? []) as Item[];
  const itemsByOrder = new Map<string, Item[]>();
  for (const item of items) itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);

  // Dishes not yet started or in progress; a ticket the guest asked to cancel is left out of the total.
  const cooking = new Set(tickets.filter((ticket) => ticket.cancellation_request_status !== "pending").map((ticket) => ticket.id));
  const summary = summarizeKitchenItems(items.filter((item) => cooking.has(item.order_id)));
  const now = new Date().getTime();
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const count = (status: Ticket["status"]) => tickets.filter((ticket) => ticket.status === status).length;
  const dishes = (dishesResult.data ?? []) as Dish[];
  const isSoldOut = (dish: Dish) => dish.sold_out_until !== null && new Date(dish.sold_out_until).getTime() > now;
  const soldOutDishes = dishes.filter(isSoldOut);
  const categoryName = new Map((categoriesResult.data ?? []).map((row) => [row.id as string, row.name as string]));
  const dialogDishes: SoldOutDish[] = dishes.map((dish) => ({
    id: dish.id, name: dish.name, image: dish.image_url, price: formatPrice(Number(dish.price_vnd)), soldOut: isSoldOut(dish),
    category: (dish.category_id && categoryName.get(dish.category_id)) || "Chưa phân loại",
  }));

  function ticketCard(ticket: Ticket, action: (typeof columns)[number]["action"]) {
    const minutes = minutesWaited(ticket.created_at, now);
    const cancellationPending = ticket.cancellation_request_status === "pending";
    const title = ticket.fulfillment === "dine_in" ? ticket.table_name_snapshot || "Tại bàn" : ticket.fulfillment === "delivery" ? "Giao đi" : "Mang về";
    const lines = itemsByOrder.get(ticket.id) ?? [];
    return <li key={ticket.id} className="kb-ticket" data-wait={kitchenWaitLevel(minutes)} data-fulfillment={ticket.fulfillment} data-attention={cancellationPending || undefined}>
      <div className="kb-ticket-head">
        <h3>{title}</h3>
        <span className="kb-ticket-wait" title={`Đặt lúc ${time(ticket.created_at)}`}>{waitedLabel(minutes)}</span>
        <small>{ticket.public_code} · {time(ticket.created_at)}{ticket.fulfillment !== "dine_in" && ticket.customer_name ? ` · ${ticket.customer_name}` : ""}</small>
      </div>
      {ticket.fulfillment === "pickup" && ticket.estimated_ready_at && <p className="kb-ticket-due"><Icon name="clock" /> Hẹn khách lấy lúc {time(ticket.estimated_ready_at)}</p>}
      <ul className="to-items kb-items">{lines.map((item) => {
        const { name, options } = splitItemOptions(item.product_name_snapshot);
        return <li key={item.id}><span className="to-qty">{item.quantity}</span><span>{name}{options.length > 0 && <small>{options.join(" · ")}</small>}</span></li>;
      })}</ul>
      {itemsResult.error && <p className="to-note">Chưa tải được danh sách món.</p>}
      {ticket.customer_note && <p className="to-note"><Icon name="note" /> {ticket.customer_note}</p>}
      {cancellationPending
        ? <p className="kb-ticket-hold" role="status"><Icon name="alert" /> Khách đang yêu cầu hủy. Tạm dừng, chờ quầy quyết định.</p>
        : <form action={updateKitchenOrderStatus}>
            <input type="hidden" name="order_id" value={ticket.id} />
            <input type="hidden" name="status" value={action.status} />
            <button type="submit" className="kb-ticket-action" data-step={action.status}>{action.label}</button>
          </form>}
    </li>;
  }

  return (
    <main className="admin-content table-orders-page kitchen-page" id="kitchen-board">
      <TableOrdersLive storeId={store.id} />
      <header className="to-header">
        <div>
          <span className="to-kicker">Bếp</span>
          <h1>Màn hình bếp</h1>
          <p>Món quầy đã nhận từ mọi kênh, đơn cũ nhất trước. Bấm “Bắt đầu làm” khi nấu và “Món đã xong” để báo quầy mang ra hoặc giao. Trang tự cập nhật khi có đơn mới.</p>
        </div>
        <div className="kb-header-actions">
          {!dishesResult.error && dishes.length > 0 && <SoldOutDialog dishes={dialogDishes} />}
          <KitchenScreenToggle targetId="kitchen-board" />
          <Link className="to-ghost" href="/dashboard/table-orders">Đơn tại bàn</Link>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {ticketsResult.error ? <p className="to-alert" role="alert">Chưa tải được phiếu bếp. Hãy tải lại trang.</p> : <>
        <dl className="to-stats">
          <div className="to-stat" data-tone={count("confirmed") > 0 ? "warn" : undefined}><span className="to-stat-icon"><Icon name="list" /></span><dt>Chờ làm</dt><dd>{count("confirmed")}</dd></div>
          <div className="to-stat"><span className="to-stat-icon"><Icon name="flame" /></span><dt>Đang làm</dt><dd>{count("preparing")}</dd></div>
          <div className="to-stat"><span className="to-stat-icon"><Icon name="bell" /></span><dt>Đơn chờ quầy xác nhận</dt><dd>{upcomingResult.error ? "–" : upcomingResult.count ?? 0}</dd></div>
        </dl>

        {soldOutDishes.length > 0 && <section className="kb-soldout" aria-label="Món hết hôm nay">
          <h2><Icon name="ban" /> Đang hết <span className="kb-count">{soldOutDishes.length}</span></h2>
          <ul className="kb-soldout-list">{soldOutDishes.map((dish) => <li key={dish.id}>
            <span>{dish.name}</span>
            <form action={setDishSoldOut}><input type="hidden" name="product_id" value={dish.id} /><input type="hidden" name="sold_out" value="no" />
              <button type="submit" className="kb-soldout-back">Còn món</button></form>
          </li>)}</ul>
        </section>}

        {tickets.length === 0
          ? <div className="to-empty">
              <span className="to-empty-icon"><Icon name="flame" /></span>
              <h2>Bếp đang trống</h2>
              <p>Khi quầy xác nhận đơn online hoặc món gọi tại bàn, phiếu sẽ hiện ở đây ngay lập tức.</p>
            </div>
          : <>
            {summary.length > 0 && <section className="kb-summary" aria-label="Tổng món cần làm">
              <h2>Tổng món cần làm</h2>
              <ul>{summary.map(({ snapshot, quantity }) => {
                const { name, options } = splitItemOptions(snapshot);
                return <li key={snapshot}><span className="to-qty">{quantity}</span><span>{name}{options.length > 0 && <small>{options.join(" · ")}</small>}</span></li>;
              })}</ul>
            </section>}
            <div className="kb-columns">
              {columns.map((column) => {
                const list = tickets.filter((ticket) => ticket.status === column.status);
                return <section key={column.status} className="kb-column" data-column={column.status} aria-label={column.title}>
                  <header className="kb-column-head"><h2>{column.title}</h2><span className="kb-count">{list.length}</span><small>{column.hint}</small></header>
                  {list.length ? <ol className="kb-list">{list.map((ticket) => ticketCard(ticket, column.action))}</ol> : <p className="kb-column-empty">Không có phiếu.</p>}
                </section>;
              })}
            </div>
          </>}
      </>}
    </main>
  );
}

/** Small line icons for this page (stroke follows the text colour). */
function Icon({ name }: { name: "list" | "flame" | "bell" | "clock" | "note" | "alert" | "ban" }) {
  const paths: Record<typeof name, string> = {
    list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01",
    flame: "M12 21c-4 0-7-3-7-7 0-3 2-5 3-7 1 2 2 3 3 3 0-3 1-5 3-7 1 3 5 6 5 11 0 4-3 7-7 7z",
    bell: "M5 16l2-3V9a5 5 0 0 1 10 0v4l2 3v1H5z M10 20a2 2 0 0 0 4 0",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
    note: "M5 3h10l4 4v14H5z M9 12h6 M9 16h4",
    alert: "M12 3 2 20h20z M12 10v4 M12 17v.01",
    ban: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M5.6 5.6l12.8 12.8",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
