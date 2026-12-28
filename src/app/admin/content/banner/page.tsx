import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { announcementColumns, announcementTones, type PlatformAnnouncement } from "@/lib/platform-content";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { saveAnnouncement } from "./actions";
import "../../admin-list.css";
import "../site-content.css";
import Toast from "@/components/ui/toast";

export const metadata = { title: "Dải thông báo trang chủ | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, string> = {
  saved: "Đã lưu dải thông báo.",
  invalid: "Thông tin chưa hợp lệ. Nội dung cần 3–200 ký tự khi bật, chữ trên nút tối đa 40 ký tự.",
  "link-pair": "Đường dẫn và chữ trên nút cần điền cả hai, hoặc để trống cả hai.",
  link: "Đường dẫn phải là trang trong website (bắt đầu bằng /) hoặc địa chỉ https://.",
  dates: "Thời điểm kết thúc phải sau thời điểm bắt đầu.",
  failed: "Chưa lưu được. Kiểm tra quyền và cơ sở dữ liệu rồi thử lại.",
};

/** A stored time as the value of a datetime-local input, in Vietnam time. */
function inputTime(value: string | null) {
  if (!value) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Whether visitors see the bar right now, in words. */
function liveStatus(row: PlatformAnnouncement): { state: "on" | "off" | "wait"; text: string } {
  const now = Date.now();
  if (!row.is_enabled) return { state: "off", text: "Đang tắt: khách không thấy dải thông báo." };
  if (row.starts_at && new Date(row.starts_at).getTime() > now) return { state: "wait", text: `Đã bật, sẽ hiện từ ${dateFormat.format(new Date(row.starts_at))}.` };
  if (row.ends_at && new Date(row.ends_at).getTime() <= now) return { state: "off", text: `Đã hết hạn lúc ${dateFormat.format(new Date(row.ends_at))}: khách không còn thấy.` };
  return { state: "on", text: row.ends_at ? `Đang hiện trên trang chủ, đến ${dateFormat.format(new Date(row.ends_at))}.` : "Đang hiện trên trang chủ." };
}

export default async function AdminBannerPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const result = await supabase.from("platform_announcement").select(announcementColumns).eq("id", true).maybeSingle();
  const row = result.data as PlatformAnnouncement | null;
  const status = row ? liveStatus(row) : null;
  const message = query.message ? messages[query.message] : undefined;

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Dải thông báo trang chủ</h1><p className="ui-page-meta"><span>Một dòng chữ trên cùng trang chủ: ưu đãi, tính năng mới, lịch bảo trì. Gửi tin cho chủ quán ở trang <Link className="ui-link" href="/admin/notifications">Thông báo</Link>.</span></p></div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/" target="_blank">Xem trang chủ</Link></div>
    </header>
    {message && <Toast message={message} variant={query.message === "saved" ? "success" : "error"} />}
    {(result.error || !row) && <p className="ui-alert ui-alert-danger" role="alert">Không tải được dải thông báo. Cần chạy migration 202612090003_platform_content.sql.</p>}

    {row && status && <div className="al-columns">
      <section className="ui-card" aria-labelledby="banner-form-title">
        <div className="ui-card-head"><div><h2 id="banner-form-title">Nội dung</h2></div></div>
        <form className="al-form" action={saveAnnouncement}>
          <label className="ui-switch"><input type="checkbox" name="is_enabled" defaultChecked={row.is_enabled} /><i aria-hidden="true" /><span>Bật dải thông báo</span></label>
          <label className="ui-field">Nội dung<textarea className="ui-textarea" name="message" maxLength={200} rows={2} defaultValue={row.message} placeholder="Ví dụ: Giảm 50% tháng đầu cho quán đăng ký trước 31/12" /><span className="ui-hint">Tối đa 200 ký tự, nên giữ trong một dòng</span></label>
          <div className="ui-field" role="radiogroup" aria-labelledby="banner-tone"><span id="banner-tone">Màu</span>
            <div className="ui-segmented is-radio sc-tones">{Object.entries(announcementTones).map(([value, label]) => <label key={value} data-tone={value}><input type="radio" name="tone" value={value} defaultChecked={row.tone === value} /><span><i aria-hidden="true" />{label}</span></label>)}</div>
          </div>
          <div className="ui-form-grid">
            <label className="ui-field">Chữ trên nút<input className="ui-input" name="link_label" maxLength={40} defaultValue={row.link_label ?? ""} placeholder="Xem bảng giá" /><span className="ui-hint">Điền cả hai ô, hoặc để trống cả hai</span></label>
            <label className="ui-field">Đường dẫn của nút<input className="ui-input" name="link_url" maxLength={500} defaultValue={row.link_url ?? ""} placeholder="/#bang-gia hoặc https://…" /></label>
            <label className="ui-field">Hiện từ<input className="ui-input" type="datetime-local" name="starts_at" defaultValue={inputTime(row.starts_at)} /><span className="ui-hint">Giờ Việt Nam, để trống là hiện ngay</span></label>
            <label className="ui-field">Đến<input className="ui-input" type="datetime-local" name="ends_at" defaultValue={inputTime(row.ends_at)} /><span className="ui-hint">Để trống là không tự tắt</span></label>
          </div>
          <div className="al-form-actions"><button type="submit" className="ui-btn ui-btn-primary">Lưu thay đổi</button></div>
        </form>
      </section>

      <section className="ui-card" aria-labelledby="banner-preview-title">
        <div className="ui-card-head"><div><h2 id="banner-preview-title">Đang lưu</h2></div><div><span className={`ui-badge${status.state === "on" ? " ui-badge-success" : status.state === "wait" ? " ui-badge-warning" : ""}`}>{status.state === "on" ? "Đang hiện" : status.state === "wait" ? "Chờ đến giờ" : "Không hiện"}</span></div></div>
        <p className="ui-note sc-status">{status.text}</p>
        {row.message ? <div className="sc-preview" data-tone={row.tone}>
          <span>{row.message}{row.link_label && <u>{row.link_label}</u>}</span><SidebarIcon name="close" />
        </div> : <p className="ui-note">Chưa có nội dung.</p>}
        <p className="ui-note">Khách bấm nút đóng thì dải ẩn trên máy của họ. Mỗi lần bạn lưu thay đổi, dải hiện lại cho mọi người.</p>
        {row.updated_at && <p className="ui-note">Lưu lần cuối {dateFormat.format(new Date(row.updated_at))}</p>}
      </section>
    </div>}
  </main>;
}
