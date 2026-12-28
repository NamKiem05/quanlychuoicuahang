import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import NotificationForm from "./notification-form";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import Pager from "@/components/ui/pager";
import SidebarIcon from "@/components/ui/sidebar-icon";
import FormDialog from "../form-dialog";
import "../admin-list.css";
import Toast from "@/components/ui/toast";

const categories: Record<string, string> = { general: "Thông báo chung", maintenance: "Bảo trì", feature: "Cập nhật tính năng", payment: "Thanh toán", expiry: "Hết hạn dịch vụ", legal: "Chính sách & điều khoản" };
/** Badge tone per kind; the rest stays grey. */
const tones: Record<string, string> = { maintenance: " ui-badge-warning", expiry: " ui-badge-warning", payment: " ui-badge-info", feature: " ui-badge-info" };
const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, string> = { sent: "Đã gửi thông báo trong ứng dụng.", invalid: "Thông tin thông báo chưa hợp lệ.", disabled: "Loại thông báo này đang bị tắt trong cấu hình hệ thống.", "too-long": "Nội dung vượt giới hạn cấu hình trong Cấu hình hệ thống.", "no-recipients": "Không có cửa hàng phù hợp với đối tượng đã chọn; chưa gửi thông báo.", failed: "Chưa gửi được thông báo. Kiểm tra quyền và cơ sở dữ liệu." };

export const metadata = { title: "Quản lý thông báo | Quản trị" };

export default async function AdminNotifications({ searchParams }: { searchParams: Promise<{ message?: string; page?: string }> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const start = (page - 1) * 25;
  async function loadStores() {
    const rows: { id: string; name: string }[] = [];
    for (let offset = 0; ; offset += 1000) {
      const result = await supabase.from("stores").select("id, name").order("name").order("id").range(offset, offset + 999);
      if (result.error) return { data: rows, error: result.error };
      rows.push(...result.data);
      if (result.data.length < 1000) return { data: rows, error: null };
    }
  }
  // Plan names and the plans that can be targeted come from the catalog (service_plans).
  const { plans } = await loadServicePlans(supabase);
  const [stores, notices, templateResult] = await Promise.all([
    loadStores(),
    supabase.from("platform_notifications").select("id, title, body, category, audience, target_plan, created_at, platform_notification_recipients(count)", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(start, start + 24),
    supabase.from("platform_notification_settings").select("maintenance_title, maintenance_body, payment_title, payment_body").eq("id", true).maybeSingle(),
  ]);
  const total = notices.count ?? 0;
  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Thông báo</h1><p className="ui-page-meta">Gửi thông báo đến cửa hàng trong ứng dụng. Loại thanh toán và hết hạn cũng gửi thủ công, chưa tự phát sinh từ giao dịch.</p></div>
      {!stores.error && <div className="ui-page-actions"><FormDialog wide trigger={<><SidebarIcon name="plus" />Tạo thông báo</>} triggerClassName="ui-btn ui-btn-primary" title="Tạo thông báo" note="Thông báo hiện trong trang quản lý của các cửa hàng được chọn. Danh sách nhận chốt tại thời điểm gửi.">
        <NotificationForm key={total} stores={stores.data ?? []} plans={plans.filter((plan) => plan.status !== "draft").map(({ code, name }) => ({ code, name }))} templates={templateResult.data ?? null} />
      </FormDialog></div>}
    </header>
    {query.message && <Toast message={messages[query.message]} variant={query.message === "sent" ? "success" : "error"} />}
    {stores.error && <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách cửa hàng để chọn người nhận.</p>}
    <section className="ui-card" aria-labelledby="notices-title">
      <div className="ui-card-head"><div><h2 id="notices-title">Đã gửi</h2></div>{!notices.error && <span>{total.toLocaleString("vi-VN")} thông báo</span>}</div>
      {notices.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được thông báo. Cần chạy migration 202611180011_platform_notifications.sql.</p>
        : notices.data?.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Nội dung</th><th scope="col">Loại</th><th scope="col">Người nhận</th><th scope="col">Gửi lúc</th></tr></thead>
          <tbody>{notices.data.map((notice) => <tr key={notice.id}>
            <td className="al-notice"><b>{notice.title}</b><p className="al-text">{notice.body}</p></td>
            <td><span className={`ui-badge${tones[notice.category] ?? ""}`}>{categories[notice.category] ?? notice.category}</span></td>
            <td>{notice.audience === "all" ? "Toàn hệ thống" : notice.audience === "plan" ? `Gói ${planByCode(plans, notice.target_plan)?.name ?? notice.target_plan}` : "Một cửa hàng"}<small>{(notice.platform_notification_recipients?.[0]?.count ?? 0).toLocaleString("vi-VN")} cửa hàng</small></td>
            <td className="al-nowrap"><time dateTime={notice.created_at}>{dateFormat.format(new Date(notice.created_at))}</time></td>
          </tr>)}</tbody>
        </table></div>
        : <div className="ui-empty"><b>Chưa có thông báo nào</b><p>Thông báo bạn gửi sẽ được lưu lại ở đây.</p></div>}
      {!notices.error && <Pager page={page} pages={Math.max(page, Math.ceil(total / 25))} total={total} unit="thông báo" href={(next) => `/admin/notifications?page=${next}`} />}
    </section>
  </main>;
}
