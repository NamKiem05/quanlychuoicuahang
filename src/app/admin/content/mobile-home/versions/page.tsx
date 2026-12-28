import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { actionLabel } from "@/lib/admin/activity-labels";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { HomepageVersion } from "@/lib/mobile-home";
import { restoreVersion } from "../actions";
import "../../../admin-list.css";

export const metadata = { title: "Lịch sử trang chủ app | Quản trị" };

type Activity = { occurred_at: string; actor_name: string | null; action: string; target_label: string | null };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const when = (value: string) => dateFormat.format(new Date(value));

export default async function HomepageVersionsPage() {
  await connection();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const [versionsResult, activityResult] = await Promise.all([
    supabase.rpc("admin_homepage_versions", { p_limit: 50 }),
    supabase.rpc("admin_homepage_activity", { p_limit: 40 }),
  ]);
  const versions = (versionsResult.data ?? []) as HomepageVersion[];
  const activity = (activityResult.data ?? []) as Activity[];

  return <main className="admin-content ui-page">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/content/mobile-home"><SidebarIcon name="arrowLeft" />Trang chủ app khách hàng</Link>
    <header className="ui-page-head"><div>
      <h1>Lịch sử phiên bản</h1>
      <p className="ui-page-meta">Mỗi lần xuất bản lưu lại một bản đầy đủ của trang chủ. Khôi phục một bản cũ sẽ chép nó vào bản nháp; khách chỉ thấy sau khi xuất bản lại.</p>
    </div></header>
    {(versionsResult.error || activityResult.error) && <p className="ui-alert ui-alert-danger" role="alert">Không tải được lịch sử. Cần chạy migration 202612170007.</p>}

    <div className="al-columns">
      <div>
        <section className="ui-card" aria-labelledby="versions-title">
          <header className="ui-card-head"><h2 id="versions-title">Phiên bản</h2><span>{versions.length ? `${versions.length} phiên bản gần nhất` : ""}</span></header>
          {versions.length ? <ul className="al-rows">{versions.map((version) => <li key={version.id}>
            <div>
              <b>Phiên bản {version.version_no}{version.note ? `: ${version.note}` : ""}</b>
              <small>{when(version.published_at)}, {version.published_by_name ?? "hệ thống"}</small>
              <small>{version.section_count} mục, {version.item_count} nội dung chọn tay{version.restored_from_no ? `, khôi phục từ phiên bản ${version.restored_from_no}` : ""}</small>
            </div>
            <div>
              {version.status === "published" && <span className="ui-badge ui-badge-success">Đang xuất bản</span>}
              <form action={restoreVersion}>
                <input type="hidden" name="version_id" value={version.id} /><input type="hidden" name="confirm_restore" value="yes" />
                <ConfirmSubmit className="ui-btn ui-btn-sm" confirmLabel="Thay bản nháp" label={`Khôi phục phiên bản ${version.version_no}`}
                  message={`Đưa phiên bản ${version.version_no} vào bản nháp? Bản nháp hiện tại sẽ bị thay. Món hoặc quán đã bị xóa khỏi hệ thống sẽ được bỏ qua. Khách chưa thấy gì cho tới khi bạn xuất bản.`}>Khôi phục</ConfirmSubmit>
              </form>
            </div>
          </li>)}</ul> : <div className="ui-empty"><b>Chưa xuất bản lần nào</b><p>Phiên bản đầu tiên có ở đây sau khi bạn bấm Xuất bản.</p></div>}
        </section>
      </div>
      <div>
        <section className="ui-card" aria-labelledby="activity-title">
          <header className="ui-card-head"><h2 id="activity-title">Thao tác gần đây</h2></header>
          {activity.length ? <ul className="al-rows">{activity.map((row, index) => <li key={`${row.occurred_at}-${index}`}>
            <div>{actionLabel(row.action)}{row.target_label ? <>: <b>{row.target_label}</b></> : null}<small>{row.actor_name ?? "Không rõ"}, {when(row.occurred_at)}</small></div>
          </li>)}</ul> : <div className="ui-empty"><b>Chưa có thao tác nào</b></div>}
        </section>
      </div>
    </div>
  </main>;
}
