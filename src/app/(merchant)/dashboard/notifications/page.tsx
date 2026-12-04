import type { Metadata } from "next";
import Link from "next/link";
import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";
import { getMerchantContext } from "../data";
import { markAllNoticesRead, markNoticeRead } from "./actions";
import "./notifications.css";

export const metadata: Metadata = { title: "Thông báo | GrowDesk" };

const categories: Record<string, { label: string; icon: SidebarIconName }> = {
  general: { label: "Thông báo chung", icon: "bell" },
  maintenance: { label: "Bảo trì", icon: "settings" },
  feature: { label: "Tính năng mới", icon: "layers" },
  payment: { label: "Thanh toán", icon: "payment" },
  expiry: { label: "Hết hạn dịch vụ", icon: "calendar" },
  legal: { label: "Chính sách & điều khoản", icon: "pages" },
};
const pageSize = 20;
const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const dayKey = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const dayFormat = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

function currentTime() { return Date.now(); }

function dayLabel(key: string, today: string, yesterday: string) {
  if (key === today) return "Hôm nay";
  if (key === yesterday) return "Hôm qua";
  return dayFormat.format(new Date(`${key}T12:00:00+07:00`)).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"));
}

/** Paths in a notice (e.g. /phap-ly/dieu-khoan-dich-vu) become links: same-site paths after a space, never dates (01/12/2026) or full URLs. */
function NoticeBody({ text }: { text: string }) {
  const parts = text.split(/(?<=^|\s)(\/[a-z][a-z0-9\-/]*[a-z0-9])/gi);
  return <p>{parts.map((part, index) => index % 2 === 1 && !/\/\//.test(part) ? <Link key={index} href={part}>{part}</Link> : part)}</p>;
}

type Search = { message?: string; page?: string; view?: string; category?: string };

export default async function MerchantNotifications({ searchParams }: { searchParams: Promise<Search> }) {
  const [{ supabase, store, userId }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store) return <main className="admin-content"><h1 className="admin-page-title">Thông báo</h1><p className="dashboard-intro">Bạn cần có cửa hàng để nhận thông báo.</p></main>;
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const unreadOnly = query.view === "unread";
  const category = typeof query.category === "string" && Object.hasOwn(categories, query.category) ? query.category : "";
  const start = (page - 1) * pageSize;
  const href = (changes: Partial<Record<"view" | "category" | "page", string>>) => {
    const params = new URLSearchParams({ ...(unreadOnly ? { view: "unread" } : {}), ...(category ? { category } : {}) });
    for (const [key, value] of Object.entries(changes)) { if (value) params.set(key, value); else params.delete(key); }
    if (!("page" in changes)) params.delete("page");
    return `/dashboard/notifications${params.size ? `?${params}` : ""}`;
  };
  const back = href({ page: page > 1 ? String(page) : "" });

  // Reads of this user for this store: marks items, filters "Chưa đọc" and gives the unread count.
  const [reads, total] = await Promise.all([
    supabase.from("platform_notification_reads").select("notification_id").eq("store_id", store.id).eq("user_id", userId),
    supabase.from("platform_notifications").select("id, platform_notification_recipients!inner(store_id)", { count: "exact", head: true }).eq("platform_notification_recipients.store_id", store.id),
  ]);
  const readSet = new Set((reads.data ?? []).map((read) => read.notification_id));
  let request = supabase.from("platform_notifications").select("id, title, body, category, created_at, platform_notification_recipients!inner(store_id)", { count: "exact" })
    .eq("platform_notification_recipients.store_id", store.id);
  if (category) request = request.eq("category", category);
  if (unreadOnly && readSet.size) request = request.not("id", "in", `(${[...readSet].join(",")})`);
  const notices = await request.order("created_at", { ascending: false }).order("id").range(start, start + pageSize - 1);
  const failed = Boolean(notices.error || reads.error);
  const unreadCount = total.error || reads.error ? null : Math.max(0, (total.count ?? 0) - readSet.size);
  const filteredCount = notices.count ?? 0;

  const now = currentTime();
  const today = dayKey.format(new Date(now));
  const yesterday = dayKey.format(new Date(now - 86_400_000));
  const groups: { key: string; items: NonNullable<typeof notices.data> }[] = [];
  for (const notice of notices.data ?? []) {
    const key = dayKey.format(new Date(notice.created_at));
    const group = groups.at(-1);
    if (group?.key === key) group.items.push(notice);
    else groups.push({ key, items: [notice] });
  }

  return (
    <main className="admin-content mn-page">
      <header className="mn-head">
        <div>
          <span className="mn-kicker">Tin từ nền tảng</span>
          <h1>Thông báo</h1>
          <p>Cập nhật dịch vụ, chính sách và thanh toán dành cho cửa hàng của bạn.</p>
        </div>
        {unreadCount ? (
          <form action={markAllNoticesRead}>
            <input type="hidden" name="back" value={back} />
            <button className="mn-button" type="submit">✓ Đánh dấu tất cả đã đọc</button>
          </form>
        ) : null}
      </header>
      {query.message === "failed" && <p className="admin-error" role="alert">Không cập nhật được trạng thái đã đọc. Hãy thử lại.</p>}
      {query.message === "all-read" && <p className="mn-success" role="status">Đã đánh dấu tất cả thông báo là đã đọc.</p>}

      <section className="mn-card">
        <div className="mn-toolbar">
          <nav className="mn-tabs" aria-label="Lọc theo trạng thái">
            <Link href={href({ view: "" })} className={!unreadOnly ? "is-active" : undefined} aria-current={!unreadOnly ? "page" : undefined}>
              Tất cả{total.count != null && <span>{total.count.toLocaleString("vi-VN")}</span>}
            </Link>
            <Link href={href({ view: "unread" })} className={unreadOnly ? "is-active" : undefined} aria-current={unreadOnly ? "page" : undefined}>
              Chưa đọc{unreadCount ? <span className="is-unread">{unreadCount.toLocaleString("vi-VN")}</span> : null}
            </Link>
          </nav>
          <nav className="mn-chips" aria-label="Lọc theo loại">
            <Link href={href({ category: "" })} className={!category ? "is-active" : undefined}>Mọi loại</Link>
            {Object.entries(categories).map(([key, item]) => (
              <Link key={key} href={href({ category: key })} className={category === key ? "is-active" : undefined}>{item.label}</Link>
            ))}
          </nav>
        </div>

        {failed ? <p className="admin-error mn-inset" role="alert">Chưa tải được thông báo. Kiểm tra migration 202611180011_platform_notifications.sql.</p>
          : !groups.length ? (
            <div className="mn-empty">
              <span aria-hidden="true"><SidebarIcon name="bell" /></span>
              <b>{unreadOnly ? "Bạn đã đọc hết thông báo" : category ? "Chưa có thông báo loại này" : "Chưa có thông báo nào"}</b>
              <p>{unreadOnly || category ? "Thử chọn bộ lọc khác để xem các thông báo còn lại." : "Thông báo từ GrowDesk sẽ xuất hiện tại đây."}</p>
            </div>
          ) : groups.map((group) => (
            <section className="mn-group" key={group.key} aria-label={dayLabel(group.key, today, yesterday)}>
              <h2>{dayLabel(group.key, today, yesterday)}</h2>
              <ul>
                {group.items.map((notice) => {
                  const unread = !readSet.has(notice.id);
                  const kind = categories[notice.category] ?? { label: notice.category, icon: "bell" as const };
                  return (
                    <li key={notice.id} className={`mn-item is-${notice.category}${unread ? " is-unread" : ""}`}>
                      <span className="mn-icon" aria-hidden="true"><SidebarIcon name={kind.icon} /></span>
                      <div className="mn-body">
                        <div className="mn-meta">
                          <span className="mn-kind">{kind.label}</span>
                          {unread && <span className="mn-new">Mới</span>}
                          <time dateTime={notice.created_at}>{timeFormat.format(new Date(notice.created_at))}</time>
                        </div>
                        <h3>{notice.title}</h3>
                        <NoticeBody text={notice.body} />
                      </div>
                      {unread && (
                        <form action={markNoticeRead} className="mn-read">
                          <input type="hidden" name="notice_id" value={notice.id} />
                          <input type="hidden" name="back" value={back} />
                          <button type="submit" title="Đánh dấu đã đọc" aria-label={`Đánh dấu đã đọc: ${notice.title}`}>✓<span>Đã đọc</span></button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

        {!failed && (page > 1 || start + pageSize < filteredCount) && (
          <nav className="mn-pagination" aria-label="Phân trang">
            {page > 1 ? <Link href={href({ page: String(page - 1) })}>← Trang trước</Link> : <span />}
            <span>Trang {page} / {Math.max(1, Math.ceil(filteredCount / pageSize))}</span>
            {start + pageSize < filteredCount ? <Link href={href({ page: String(page + 1) })}>Trang sau →</Link> : <span />}
          </nav>
        )}
      </section>
    </main>
  );
}
