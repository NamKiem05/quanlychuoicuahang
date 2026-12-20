import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { announcementColumns, announcementTones, type PlatformAnnouncement } from "@/lib/platform-content";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { saveAnnouncement } from "./actions";
import "../content.css";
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

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="megaphone" /></span>
      <div><div className="dashboard-kicker">QUẢN LÝ NỘI DUNG</div><h1 className="admin-page-title">Dải thông báo trang chủ</h1>
        <p>Một dòng chữ trên cùng trang chủ cho người chưa đăng ký: ưu đãi, tính năng mới, lịch bảo trì. Chủ quán nhận tin qua trang <Link href="/admin/notifications">Thông báo</Link>.</p></div>
      <Link className="content-secondary" href="/" target="_blank">Xem trang chủ ↗</Link>
    </header>
    {message && <Toast message={message} variant={query.message === "saved" ? "success" : "error"} />}
    {(result.error || !row) && <p className="admin-error" role="alert">Không tải được dải thông báo. Cần chạy migration 202612090003_platform_content.sql.</p>}

    {row && status && <div className="content-workspace">
      <section className="content-card" aria-labelledby="banner-form-title">
        <div className="content-card-heading"><h2 id="banner-form-title">Nội dung</h2><span className="content-badge" data-state={status.state}>{status.state === "on" ? "Đang hiện" : status.state === "wait" ? "Chờ đến giờ" : "Không hiện"}</span></div>
        <p className="content-status">{status.text}</p>
        <form className="content-form" action={saveAnnouncement}>
          <label className="content-check"><input type="checkbox" name="is_enabled" defaultChecked={row.is_enabled} /> Bật dải thông báo</label>
          <label>Nội dung<textarea name="message" maxLength={200} rows={2} defaultValue={row.message} placeholder="Ví dụ: Giảm 50% tháng đầu cho quán đăng ký trước 31/12" /><small>Tối đa 200 ký tự, nên giữ trong một dòng.</small></label>
          <fieldset className="content-tones"><legend>Màu</legend>
            {Object.entries(announcementTones).map(([value, label]) => <label key={value} data-tone={value}><input type="radio" name="tone" value={value} defaultChecked={row.tone === value} /><span>{label}</span></label>)}
          </fieldset>
          <div className="content-pair">
            <label>Chữ trên nút (không bắt buộc)<input name="link_label" maxLength={40} defaultValue={row.link_label ?? ""} placeholder="Xem bảng giá" /></label>
            <label>Đường dẫn<input name="link_url" maxLength={500} defaultValue={row.link_url ?? ""} placeholder="/#bang-gia hoặc https://…" /></label>
          </div>
          <div className="content-pair">
            <label>Hiện từ (không bắt buộc)<input type="datetime-local" name="starts_at" defaultValue={inputTime(row.starts_at)} /></label>
            <label>Đến (không bắt buộc)<input type="datetime-local" name="ends_at" defaultValue={inputTime(row.ends_at)} /></label>
          </div>
          <small className="content-meta">Giờ Việt Nam. Để trống là hiện ngay và không tự tắt.</small>
          <button type="submit" className="content-primary">Lưu</button>
        </form>
      </section>

      <aside className="content-card content-side" aria-labelledby="banner-preview-title">
        <h2 id="banner-preview-title">Đang lưu</h2>
        <p>Dải thông báo như khách sẽ thấy (theo nội dung đã lưu).</p>
        {row.message ? <div className="content-preview" data-tone={row.tone}>
          <span>{row.message}{row.link_label && <u>{row.link_label} →</u>}</span><b aria-hidden="true">×</b>
        </div> : <p className="content-empty">Chưa có nội dung.</p>}
        <div className="content-tip"><b>Khách đóng dải thông báo</b><p>Khách bấm × thì dải ẩn trên máy của họ. Mỗi lần bạn lưu thay đổi, dải hiện lại cho mọi người.</p></div>
        {row.updated_at && <small className="content-meta">Lưu lần cuối {dateFormat.format(new Date(row.updated_at))}</small>}
      </aside>
    </div>}
  </main>;
}
