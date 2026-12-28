import type { Metadata } from "next";
import Link from "next/link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { platformNoticeCategories } from "@/lib/platform-notice-categories";
import { getMerchantContext } from "../data";
import { markAllNoticesRead, markNoticeRead } from "./actions";
import "./notifications.css";
import Toast from "@/components/ui/toast";
import { Pager } from "../finance/finance-ui";

export const metadata: Metadata = { title: "Thông báo | GrowDesk" };

const categories = platformNoticeCategories;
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
  if (!store) return (
    <main className="admin-content ui-page">
      <header className="ui-page-head"><div><h1>Thông báo</h1></div></header>
      <section className="ui-card"><div className="ui-empty"><b>Bạn chưa có cửa hàng</b><p>Tạo cửa hàng để nhận thông báo từ GrowDesk.</p></div></section>
    </main>
  );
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
    <main className="admin-content ui-page mn-page">
      <header className="ui-page-head">
        <div>
          <h1>Thông báo</h1>
          <p className="ui-page-meta">Tin từ GrowDesk: bảo trì, tính năng mới, thanh toán và chính sách.</p>
        </div>
        {unreadCount ? (
          <form className="ui-page-actions" action={markAllNoticesRead}>
            <input type="hidden" name="back" value={back} />
            <button className="ui-btn" type="submit">Đánh dấu tất cả đã đọc</button>
          </form>
        ) : null}
      </header>
      {query.message === "failed" && <Toast message="Không cập nhật được trạng thái đã đọc. Hãy thử lại." variant="error" />}
      {query.message === "all-read" && <Toast message="Đã đánh dấu tất cả thông báo là đã đọc." />}

      <div className="mn-filters">
        <nav className="ui-segmented" aria-label="Lọc theo trạng thái">
          <Link href={href({ view: "" })} aria-current={!unreadOnly ? "true" : undefined}>
            Tất cả{total.count != null && <span className="ui-count">{total.count.toLocaleString("vi-VN")}</span>}
          </Link>
          <Link href={href({ view: "unread" })} aria-current={unreadOnly ? "true" : undefined}>
            Chưa đọc{unreadCount ? <span className="ui-count">{unreadCount.toLocaleString("vi-VN")}</span> : null}
          </Link>
        </nav>
        <nav className="ui-segmented mn-kinds" aria-label="Lọc theo loại">
          <Link href={href({ category: "" })} aria-current={!category ? "true" : undefined}>Mọi loại</Link>
          {Object.entries(categories).map(([key, item]) => (
            <Link key={key} href={href({ category: key })} aria-current={category === key ? "true" : undefined}>{item.label}</Link>
          ))}
        </nav>
      </div>

      <section className="ui-card" aria-label="Danh sách thông báo">
        {failed ? <p className="ui-empty" role="alert">Chưa tải được thông báo. Hãy tải lại trang sau ít phút.</p>
          : !groups.length ? (
            <div className="ui-empty">
              <b>{unreadOnly ? "Bạn đã đọc hết thông báo" : category ? "Chưa có thông báo loại này" : "Chưa có thông báo nào"}</b>
              <p>{unreadOnly || category ? "Chọn bộ lọc khác để xem các thông báo còn lại." : "Thông báo từ GrowDesk sẽ xuất hiện tại đây."}</p>
            </div>
          ) : groups.map((group) => (
            <section className="mn-group" key={group.key} aria-label={dayLabel(group.key, today, yesterday)}>
              <h2>{dayLabel(group.key, today, yesterday)}</h2>
              <ul>
                {group.items.map((notice) => {
                  const unread = !readSet.has(notice.id);
                  const kind = categories[notice.category] ?? { label: notice.category, icon: "bell" as const };
                  return (
                    <li key={notice.id} className="mn-item" data-unread={unread || undefined}>
                      <span className="ui-icon" aria-hidden="true"><SidebarIcon name={kind.icon} /></span>
                      <div className="mn-body">
                        <h3>{notice.title}{unread && <span className="ui-badge ui-badge-info">Mới</span>}</h3>
                        <NoticeBody text={notice.body} />
                        <small>{kind.label} · <time dateTime={notice.created_at}>{timeFormat.format(new Date(notice.created_at))}</time></small>
                      </div>
                      {unread && (
                        <form action={markNoticeRead}>
                          <input type="hidden" name="notice_id" value={notice.id} />
                          <input type="hidden" name="back" value={back} />
                          <button className="ui-btn ui-btn-sm" type="submit" aria-label={`Đánh dấu đã đọc: ${notice.title}`}>Đã đọc</button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        {!failed && <Pager page={page} pages={Math.max(1, Math.ceil(filteredCount / pageSize))} total={filteredCount} unit="thông báo" href={(next) => href({ page: next > 1 ? String(next) : "" })} />}
      </section>
    </main>
  );
}
