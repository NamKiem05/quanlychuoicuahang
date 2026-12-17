import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { actionLabel } from "@/lib/admin/activity-labels";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { HomepageVersion } from "@/lib/mobile-home";
import { restoreVersion } from "../actions";
import "../../content.css";
import "../mobile-home.css";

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

  return <main className="admin-content content-page">
    <Link className="mh-back" href="/admin/content/mobile-home"><SidebarIcon name="arrowLeft" />Trang chủ app khách hàng</Link>
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="history" /></span>
      <div><div className="dashboard-kicker">QUẢN LÝ NỘI DUNG</div><h1 className="admin-page-title">Lịch sử phiên bản</h1>
        <p>Mỗi lần xuất bản lưu lại một bản chụp đầy đủ của trang chủ. Khôi phục một bản cũ sẽ chép nó vào bản nháp; khách chỉ thấy sau khi xuất bản lại.</p></div>
    </header>
    {(versionsResult.error || activityResult.error) && <p className="admin-error" role="alert">Không tải được lịch sử. Cần chạy migration 202612170007.</p>}

    <div className="content-workspace">
      <section className="content-card" aria-labelledby="versions-title">
        <div className="content-card-head"><div><h2 id="versions-title">Phiên bản</h2><p>{versions.length ? `${versions.length} phiên bản gần nhất` : "Chưa xuất bản lần nào."}</p></div></div>
        <ol className="mh-versions">
          {versions.map((version) => <li key={version.id} data-status={version.status}>
            <span className="mh-version-no">v{version.version_no}</span>
            <div className="mh-version-body">
              <div className="mh-title"><h3>{version.note || `Phiên bản ${version.version_no}`}</h3>
                <span className="content-badge" data-state={version.status === "published" ? "on" : "off"}>{version.status === "published" ? "Đang xuất bản" : "Lưu trữ"}</span></div>
              <small>{when(version.published_at)}{version.published_by_name ? ` · ${version.published_by_name}` : " · hệ thống"} · {version.section_count} mục · {version.item_count} nội dung chọn tay{version.restored_from_no ? ` · khôi phục từ v${version.restored_from_no}` : ""}</small>
            </div>
            <details className="mh-publish-dialog">
              <summary className="content-secondary"><SidebarIcon name="history" />Khôi phục</summary>
              <form action={restoreVersion} className="content-form">
                <input type="hidden" name="version_id" value={version.id} />
                <p>Bản nháp hiện tại sẽ bị thay bằng v{version.version_no}. Món hoặc quán đã bị xóa khỏi hệ thống sẽ được bỏ qua. Khách chưa thấy gì cho tới khi bạn xuất bản.</p>
                <label className="content-check"><input type="checkbox" name="confirm_restore" value="yes" required /> Thay bản nháp bằng phiên bản này</label>
                <div className="mh-dialog-actions"><button type="submit" className="content-primary">Khôi phục vào nháp</button></div>
              </form>
            </details>
          </li>)}
        </ol>
      </section>

      <aside className="content-card" aria-labelledby="activity-title">
        <div className="content-card-head"><div><h2 id="activity-title">Thao tác gần đây</h2><p>Ai đã sửa gì trên trang chủ app.</p></div></div>
        {activity.length ? <ul className="mh-activity">
          {activity.map((row, index) => <li key={`${row.occurred_at}-${index}`}>
            <b>{row.actor_name ?? "Không rõ"}</b> · {actionLabel(row.action)}{row.target_label ? <> · <span>{row.target_label}</span></> : null}
            <small>{when(row.occurred_at)}</small>
          </li>)}
        </ul> : <p className="mh-empty">Chưa có thao tác nào.</p>}
      </aside>
    </div>
  </main>;
}
