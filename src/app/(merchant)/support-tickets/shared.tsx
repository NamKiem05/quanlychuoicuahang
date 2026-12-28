import Link from "next/link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/server";
import { Pager } from "@/app/(merchant)/dashboard/finance/finance-ui";
import CreateTicketButton from "./create-ticket";
import { replyTicket, updateTicket, rateTicket, uploadTicketAttachment } from "./actions";
import "./tickets.css";
import AttachmentInput from "./attachment-input";
import Toast from "@/components/ui/toast";

type Client = Awaited<ReturnType<typeof createClient>>;
type Store = { id: string; name: string };
type Admin = { id: string; name: string };
export const categories: Record<string, string> = { account: "Tài khoản", billing: "Thanh toán & gói", website: "Website & tên miền", orders: "Đơn hàng", other: "Khác" };
export const statuses: Record<string, string> = { open: "Mới", in_progress: "Đang xử lý", resolved: "Đã giải quyết", closed: "Đã đóng" };
const statusTones: Record<string, string> = { open: "ui-badge-info", in_progress: "ui-badge-warning", resolved: "ui-badge-success", closed: "" };
function StatusBadge({ status }: { status: string }) { return <span className={`ui-badge ${statusTones[status] ?? ""}`.trim()}>{statuses[status] ?? status}</span>; }
const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null) { return value ? dates.format(new Date(value)) : "—"; }
function duration(start: string, end: string | null) {
  if (!end) return "Chưa hoàn tất";
  const minutes = Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60000));
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

/** "2 giờ trước", then the date after a week. */
function relative(value: string) {
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ trước`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} ngày trước`;
  return dates.format(new Date(value)).split(" ").pop() ?? date(value);
}

export async function TicketList({ supabase, admin, stores, storeId, message, page, status = "" }: { supabase: Client; admin: boolean; stores: Store[]; storeId?: string; message?: string; page: number; status?: string }) {
  const base = admin ? "/admin/tickets" : "/dashboard/tickets";
  const filter = Object.hasOwn(statuses, status) ? status : "";
  const start = (page - 1) * 25;
  const href = (next: { status?: string; page?: number }) => {
    const params = new URLSearchParams();
    if (next.status) params.set("status", next.status);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  };
  // RLS limits every query to the tickets this account may see (its store, or all for support staff).
  // A merchant only lists its own store; for staff of several stores the store filter matters too.
  const onlyStore = !admin && storeId ? storeId : null;
  let request = supabase.from("support_tickets").select("id, store_id, subject, category, status, created_at, updated_at, resolved_at", { count: "exact" });
  if (onlyStore) request = request.eq("store_id", onlyStore);
  if (filter) request = request.eq("status", filter);
  const countTickets = (key: string) => {
    let count = supabase.from("support_tickets").select("id", { count: "exact", head: true });
    if (onlyStore) count = count.eq("store_id", onlyStore);
    if (key) count = count.eq("status", key);
    return count;
  };
  const canList = admin || Boolean(storeId);
  const [result, ...counts] = canList ? await Promise.all([
    request.order("created_at", { ascending: false }).order("id").range(start, start + 24),
    countTickets(""),
    ...Object.keys(statuses).map(countTickets),
  ]) : [null];
  const storeNames = new Map(stores.map((store) => [store.id, store.name]));
  const total = result && !result.error ? result.count ?? 0 : 0;
  const filters = [{ key: "", label: "Tất cả" }, ...Object.entries(statuses).map(([key, label]) => ({ key, label }))]
    .map((item, index) => ({ ...item, count: counts[index] && !counts[index].error ? counts[index].count ?? 0 : null }));

  return <main className="admin-content ui-page tickets-page">
    <header className="ui-page-head">
      <div>
        <h1>Yêu cầu hỗ trợ</h1>
        <p className="ui-page-meta">{admin ? "Yêu cầu của các cửa hàng, mới nhất hiển thị trước." : "Gửi vấn đề cho đội ngũ GrowDesk và theo dõi trả lời tại đây."}</p>
      </div>
      {canList && <div className="ui-page-actions"><CreateTicketButton admin={admin} stores={stores} storeId={storeId} categories={categories} /></div>}
    </header>
    {message && <Toast message="Chưa thực hiện được. Hãy tải lại trang và thử lại." variant="error" />}
    {!canList && <section className="ui-card"><div className="ui-empty"><b>Bạn chưa có cửa hàng</b><p>Tạo cửa hàng trước khi gửi yêu cầu hỗ trợ.</p></div></section>}
    {result?.error && <section className="ui-card"><p className="ui-empty" role="alert">Chưa tải được yêu cầu hỗ trợ. Hãy tải lại trang sau ít phút.</p></section>}

    {canList && !result?.error && <nav className="ui-segmented" aria-label="Lọc theo trạng thái">
      {filters.map((item) => <Link key={item.key || "all"} href={href({ status: item.key })} aria-current={filter === item.key ? "true" : undefined}>
        {item.label}{item.count != null && <span className="ui-count">{item.count.toLocaleString("vi-VN")}</span>}
      </Link>)}
    </nav>}

    {result && !result.error && <section className="ui-card tk-list" aria-label="Danh sách yêu cầu">
      {result.data?.length ? <div className="ui-table-wrap"><table className="ui-table">
        <thead><tr><th>Yêu cầu</th>{admin && <th>Cửa hàng</th>}<th>Phân loại</th><th>Trạng thái</th><th>Tạo lúc</th></tr></thead>
        <tbody>{result.data.map((ticket) => <tr key={ticket.id}>
          <td className="tk-subject"><Link className="ui-link" href={`${base}/${ticket.id}`}>{ticket.subject}</Link><small>#{ticket.id.slice(0, 8).toUpperCase()}</small></td>
          {admin && <td className="tk-store">{storeNames.get(ticket.store_id) ?? "Không tải được"}</td>}
          <td>{categories[ticket.category] ?? ticket.category}</td>
          <td><StatusBadge status={ticket.status} /></td>
          <td className="tk-time" title={date(ticket.created_at)}>{relative(ticket.created_at)}</td>
        </tr>)}</tbody>
      </table></div> : <div className="ui-empty">
        <b>{filter ? `Không có yêu cầu “${statuses[filter]}”` : "Chưa có yêu cầu hỗ trợ"}</b>
        <p>{filter ? "Chọn trạng thái khác để xem các yêu cầu còn lại." : admin ? "Yêu cầu từ các cửa hàng sẽ xuất hiện tại đây." : "Khi gặp vấn đề, hãy gửi yêu cầu để đội ngũ GrowDesk kiểm tra."}</p>
      </div>}
      <Pager page={page} pages={Math.max(1, Math.ceil(total / 25))} total={total} unit="yêu cầu" href={(next) => href({ status: filter, page: next })} />
    </section>}
  </main>;
}

/** What went wrong or right after an action on one ticket (?message=). */
const detailMessages: Record<string, { text: string; variant: "success" | "error" }> = {
  updated: { text: "Đã cập nhật yêu cầu.", variant: "success" },
  rated: { text: "Đã lưu đánh giá.", variant: "success" },
  "file-added": { text: "Đã thêm tệp đính kèm.", variant: "success" },
  "file-invalid": { text: "Chọn ảnh JPEG, PNG, WebP, PDF hoặc tệp văn bản tối đa 4 MB.", variant: "error" },
  "file-failed": { text: "Chưa tải được tệp lên. Hãy tải lại trang và thử lại.", variant: "error" },
};
const failedMessage = { text: "Chưa thực hiện được. Yêu cầu có thể đã đổi trạng thái, hãy tải lại trang.", variant: "error" as const };

export async function TicketDetail({ supabase, admin, id, admins, owner, message, showStoreLink = false }: { supabase: Client; admin: boolean; id: string; admins: Admin[]; owner: boolean; message?: string; showStoreLink?: boolean }) {
  const base = admin ? "/admin/tickets" : "/dashboard/tickets";
  const [ticket, thread, attachments] = await Promise.all([supabase.from("support_tickets").select("id, store_id, subject, category, status, assigned_to, rating, rating_note, created_at, first_response_at, resolved_at").eq("id", id).maybeSingle(), supabase.from("support_ticket_messages").select("id, author_role, body, created_at").eq("ticket_id", id).order("created_at").order("id"), supabase.from("support_ticket_attachments").select("id, object_path, original_name, created_at").eq("ticket_id", id).order("created_at")]);
  const back = <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href={base}><SidebarIcon name="arrowLeft" />Yêu cầu hỗ trợ</Link>;
  if (ticket.error || thread.error || attachments.error || !ticket.data) return <main className="admin-content ui-page">{back}
    <section className="ui-card">{ticket.error || thread.error || attachments.error
      ? <p className="ui-empty" role="alert">Chưa tải được yêu cầu này. Hãy tải lại trang sau ít phút.</p>
      : <div className="ui-empty"><b>Không tìm thấy yêu cầu</b><p>Yêu cầu không tồn tại hoặc bạn không có quyền xem.</p></div>}</section>
  </main>;
  const t = ticket.data;
  const files = await Promise.all((attachments.data ?? []).map(async (attachment) => {
    const signed = await supabase.storage.from("support-ticket-files").createSignedUrl(attachment.object_path, 300, { download: attachment.original_name });
    return { ...attachment, url: signed.data?.signedUrl ?? null };
  }));
  const closed = t.status === "resolved" || t.status === "closed";
  const context = <><input type="hidden" name="ticket_id" value={t.id} /><input type="hidden" name="context" value={admin ? "admin" : "merchant"} /></>;
  const shown = message ? detailMessages[message] ?? failedMessage : null;
  return <main className="admin-content ui-page tickets-page">
    {back}
    {shown && <Toast variant={shown.variant} message={shown.text} />}
    <header className="ui-page-head"><div>
      <h1>{t.subject}</h1>
      <p className="ui-page-meta"><StatusBadge status={t.status} /><span>#{t.id.slice(0, 8).toUpperCase()}</span><span>{categories[t.category] ?? t.category}</span><span>Tạo {date(t.created_at)}</span>{showStoreLink && <Link className="ui-link" href={`/admin/stores/${t.store_id}`}>Hồ sơ cửa hàng</Link>}</p>
    </div></header>

    <div className="tk-layout">
      <div className="tk-main">
        <section className="ui-card" aria-labelledby="tk-thread">
          <header className="ui-card-head"><h2 id="tk-thread">Trao đổi</h2></header>
          <div className="tk-thread">{thread.data?.map((item) => <article key={item.id} data-role={item.author_role}>
            <header><b>{item.author_role === "admin" ? "Quản trị viên" : "Cửa hàng"}</b><time dateTime={item.created_at}>{date(item.created_at)}</time></header>
            <p>{item.body}</p>
          </article>)}</div>
          {closed ? <p className="ui-note tk-closed">{admin ? "Yêu cầu đã kết thúc. Đổi trạng thái để mở lại." : "Yêu cầu đã kết thúc. Nếu vấn đề còn, hãy tạo yêu cầu mới."}</p>
            : <form className="tk-form" action={replyTicket}>{context}
              <label className="ui-field">Trả lời<textarea className="ui-textarea" name="body" required maxLength={4000} rows={3} /></label>
              <button className="ui-btn ui-btn-primary" type="submit">Gửi trả lời</button>
            </form>}
        </section>

        <section className="ui-card" aria-labelledby="tk-files">
          <header className="ui-card-head"><div><h2 id="tk-files">Tệp đính kèm</h2><p>Ảnh JPEG, PNG, WebP, PDF hoặc tệp văn bản, tối đa 4 MB mỗi tệp.</p></div></header>
          {files.length ? <ul className="tk-files">{files.map((file) => <li key={file.id}>
            {file.url ? <a className="ui-link" href={file.url}>{file.original_name}</a> : <span>{file.original_name} (chưa tải được liên kết)</span>}
            <small>{date(file.created_at)}</small>
          </li>)}</ul> : closed ? <p className="ui-empty">Chưa có tệp đính kèm.</p> : null}
          {!closed && <form className="tk-form tk-upload" action={uploadTicketAttachment}>{context}
            <label className="ui-field">Chọn tệp<AttachmentInput /></label>
            <button className="ui-btn" type="submit">Thêm tệp</button>
          </form>}
        </section>
      </div>

      <aside className="tk-side">
        {admin && <section className="ui-card" aria-labelledby="tk-manage">
          <header className="ui-card-head"><h2 id="tk-manage">Quản lý yêu cầu</h2></header>
          <form className="tk-form" action={updateTicket}><input type="hidden" name="ticket_id" value={t.id} />
            <label className="ui-field">Trạng thái<select className="ui-select" name="status" defaultValue={t.status}>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="ui-field">Phân loại<select className="ui-select" name="category" defaultValue={t.category}>{Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="ui-field">Người phụ trách<select className="ui-select" name="assigned_to" defaultValue={t.assigned_to ?? ""}><option value="">Chưa phân công</option>{t.assigned_to && !admins.some((person) => person.id === t.assigned_to) && <option value={t.assigned_to}>Tài khoản không còn quyền admin</option>}{admins.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
            <button className="ui-btn ui-btn-primary" type="submit">Lưu thay đổi</button>
          </form>
        </section>}
        {!admin && owner && closed && <section className="ui-card" aria-labelledby="tk-rate">
          <header className="ui-card-head"><h2 id="tk-rate">Đánh giá hỗ trợ</h2></header>
          <form className="tk-form" action={rateTicket}><input type="hidden" name="ticket_id" value={t.id} />
            <label className="ui-field">Mức độ hài lòng<select className="ui-select" name="stars" defaultValue={String(t.rating ?? 5)}>{[5, 4, 3, 2, 1].map((stars) => <option key={stars} value={stars}>{stars} sao</option>)}</select></label>
            <label className="ui-field">Nhận xét<textarea className="ui-textarea" name="note" maxLength={500} rows={2} defaultValue={t.rating_note ?? ""} /></label>
            <button className="ui-btn ui-btn-primary" type="submit">Gửi đánh giá</button>
          </form>
        </section>}
        <section className="ui-card" aria-labelledby="tk-info">
          <header className="ui-card-head"><h2 id="tk-info">Thông tin xử lý</h2></header>
          <dl className="tk-info">
            {admin && <div><dt>Người phụ trách</dt><dd>{t.assigned_to ? admins.find((person) => person.id === t.assigned_to)?.name ?? "Không còn quyền admin" : "Chưa phân công"}</dd></div>}
            <div><dt>Phản hồi đầu tiên</dt><dd>{date(t.first_response_at)}</dd></div>
            <div><dt>Ngày giải quyết</dt><dd>{date(t.resolved_at)}</dd></div>
            <div><dt>Thời gian giải quyết</dt><dd>{duration(t.created_at, t.resolved_at)}</dd></div>
            <div><dt>Đánh giá</dt><dd>{t.rating ? `${t.rating}/5 sao` : "Chưa có"}</dd></div>
          </dl>
          {t.rating_note && <p className="ui-note">{t.rating_note}</p>}
        </section>
      </aside>
    </div>
  </main>;
}
