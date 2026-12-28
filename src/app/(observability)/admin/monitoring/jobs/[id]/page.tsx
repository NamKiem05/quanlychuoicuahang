import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { monitoringReader } from "@/lib/monitoring/authorize";
import { reviewJob } from "@/app/admin/monitoring/actions";
import { runStates } from "@/app/admin/monitoring/jobs-page";
import { Pill, type Tone } from "@/app/admin/monitoring/monitor-ui";
import SidebarIcon from "@/components/ui/sidebar-icon";

/* One pg_cron run. A platform admin can mark a failed run as handled. */

const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const at = (value: string) => clock.format(new Date(value));

export default async function Job({ params }: { params: Promise<{ id: string }> }) {
  const client = await createClient();
  await monitoringReader(client);
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = createAdminClient();
  const [result, permission] = await Promise.all([db.rpc("monitor_job_detail", { run_key: id }), client.rpc("is_platform_admin")]);
  if (result.error) throw Error("Không thể đọc lịch sử pg_cron");
  const job = result.data;
  if (!job) notFound();
  const state = runStates[job.status] ?? { label: job.status, tone: "neutral" as Tone };
  const reviewer = job.actor ? (await db.auth.admin.getUserById(job.actor)).data.user : null;

  return <main className="admin-content ui-page mon">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/monitoring/jobs"><SidebarIcon name="arrowLeft" />Tác vụ nền</Link>
    <header className="ui-page-head">
      <div><h1>Lần chạy #{id}</h1><p className="ui-page-meta"><Pill tone={state.tone}>{state.label}</Pill></p></div>
      {!job.reviewed_at && job.status === "failed" && permission.data === true && <form className="ui-page-actions" action={reviewJob}>
        <input type="hidden" value={id} name="id" />
        <button className="ui-btn ui-btn-primary">Đánh dấu đã xử lý</button>
      </form>}
    </header>
    <section className="ui-card" aria-label="Thông tin lần chạy">
      <dl className="al-fields">
        <div><dt>Tác vụ pg_cron</dt><dd>#{job.jobid}</dd></div>
        <div><dt>Bắt đầu</dt><dd>{job.start_time ? at(job.start_time) : "—"}</dd></div>
        <div><dt>Kết thúc</dt><dd>{job.end_time ? at(job.end_time) : "Chưa kết thúc"}</dd></div>
        {job.reviewed_at && <div><dt>Đã xử lý</dt><dd>{at(job.reviewed_at)}, bởi {(reviewer?.user_metadata?.display_name as string | undefined) || reviewer?.email || "quản trị viên"}</dd></div>}
      </dl>
    </section>
  </main>;
}
