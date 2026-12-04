import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import Toast from "@/components/ui/toast";
import { recordBackup, recordRestore } from "./actions";
import "./backups.css";

export const metadata = { title: "Sao lưu & khôi phục | Quản trị" };

/*
 * A manual log: admins back up and restore with outside tools (Supabase dashboard, CLI) and record
 * the result here. The status tiles are computed from these records: how old the latest successful
 * backup of each kind is, and whether a restore was ever tested.
 */
const scopes: Record<string, string> = { database: "Cơ sở dữ liệu", images: "Ảnh cửa hàng", store_files: "Tệp cửa hàng", other: "Khác" };
const integrityLabels: Record<string, string> = { not_checked: "Chưa kiểm tra toàn vẹn", passed: "Toàn vẹn: đạt", failed: "Toàn vẹn: không đạt" };
const targetLabels: Record<string, string> = { test: "Môi trường thử nghiệm", production: "Môi trường chính", other: "Môi trường khác" };
const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  "backup-recorded": { text: "Đã ghi nhận kết quả sao lưu.", variant: "success" },
  "restore-recorded": { text: "Đã ghi nhận kết quả khôi phục.", variant: "success" },
  invalid: { text: "Thông tin chưa hợp lệ. Kiểm tra các trường và thời gian.", variant: "error" },
  "invalid-backup": { text: "Chỉ ghi nhận khôi phục từ bản sao đã sao lưu thành công.", variant: "error" },
  failed: { text: "Chưa lưu được bản ghi. Kiểm tra migration và quyền quản trị.", variant: "error" },
};
const dayMs = 86_400_000;
type Backup = { id: string; scope: string; result: string; integrity_result: string; completed_at: string; reference: string; notes: string; recorded_at: string; recorded_by: string };
type Restore = { id: string; backup_id: string; target: string; result: string; completed_at: string; notes: string; recorded_at: string; recorded_by: string; backup_records: { reference: string; scope: string } | null };
type Tone = "good" | "warning" | "critical";

function age(value: string | null, now: number) {
  if (!value) return null;
  const days = Math.floor((now - Date.parse(value)) / dayMs);
  return days <= 0 ? "Hôm nay" : days === 1 ? "Hôm qua" : `${days} ngày trước`;
}
/** A backup is fresh within a day, acceptable within a week. */
function freshness(value: string | null, now: number): Tone {
  if (!value) return "critical";
  const days = (now - Date.parse(value)) / dayMs;
  return days <= 1 ? "good" : days <= 7 ? "warning" : "critical";
}

function RecordedBy({ id, names }: { id: string; names: Map<string, string> }) {
  return <>{names.get(id) || `Admin ${id.slice(0, 8)}`}</>;
}

export default async function BackupsPage({ searchParams }: { searchParams: Promise<{ message?: string; page?: string; restore_page?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const now = new Date().getTime();
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const restorePage = typeof query.restore_page === "string" && /^[1-9]\d{0,5}$/.test(query.restore_page) ? Number(query.restore_page) : 1;
  const latestSuccess = (scopeList: string[]) => supabase.from("backup_records").select("completed_at").eq("result", "success").in("scope", scopeList).order("completed_at", { ascending: false }).limit(1).maybeSingle();

  const [backups, restores, lastDatabase, lastFiles, lastRestore] = await Promise.all([
    supabase.from("backup_records").select("id, scope, result, integrity_result, completed_at, reference, notes, recorded_at, recorded_by", { count: "exact" }).order("completed_at", { ascending: false }).order("id").range((page - 1) * 20, page * 20 - 1),
    supabase.from("backup_restore_records").select("id, backup_id, target, result, completed_at, notes, recorded_at, recorded_by, backup_records(reference, scope)", { count: "exact" }).order("completed_at", { ascending: false }).order("id").range((restorePage - 1) * 20, restorePage * 20 - 1).overrideTypes<Restore[], { merge: false }>(),
    latestSuccess(["database"]),
    latestSuccess(["images", "store_files"]),
    supabase.from("backup_restore_records").select("completed_at, target").eq("result", "success").order("completed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const rows = (backups.data ?? []) as Backup[];
  const restoreRows = restores.data ?? [];
  const recorders = [...new Set([...rows.map((r) => r.recorded_by), ...restoreRows.map((r) => r.recorded_by)])];
  const profiles = recorders.length ? await createAdminClient().from("profiles").select("id, display_name").in("id", recorders) : { data: [] };
  const names = new Map((profiles.data ?? []).map((p) => [p.id as string, p.display_name as string]));

  const databaseAt = lastDatabase.data?.completed_at ?? null;
  const filesAt = lastFiles.data?.completed_at ?? null;
  const restoreAt = lastRestore.data?.completed_at ?? null;
  const tiles: { label: string; at: string | null; tone: Tone; empty: string; note: string }[] = [
    { label: "Cơ sở dữ liệu", at: databaseAt, tone: freshness(databaseAt, now), empty: "Chưa có bản sao", note: "Bản sao thành công gần nhất" },
    { label: "Ảnh & tệp (Storage)", at: filesAt, tone: freshness(filesAt, now), empty: "Chưa có bản sao", note: "Sao lưu riêng với database" },
    { label: "Thử khôi phục", at: restoreAt, tone: restoreAt ? (now - Date.parse(restoreAt) <= 90 * dayMs ? "good" : "warning") : "critical", empty: "Chưa từng thử", note: lastRestore.data ? `Gần nhất trên ${targetLabels[lastRestore.data.target]?.toLowerCase()}` : "Bản sao chưa thử khôi phục thì chưa chắc dùng được" },
  ];
  const problem = !databaseAt ? "Chưa ghi nhận bản sao database nào"
    : freshness(databaseAt, now) === "critical" ? `Bản sao database gần nhất đã ${age(databaseAt, now)?.toLowerCase()}`
      : !restoreAt ? "Chưa từng thử khôi phục từ bản sao" : null;
  const message = query.message && Object.hasOwn(messages, query.message) ? messages[query.message] : undefined;
  const href = (nextPage: number, nextRestore: number) => `/admin/backups?${new URLSearchParams({ ...(nextPage > 1 ? { page: String(nextPage) } : {}), ...(nextRestore > 1 ? { restore_page: String(nextRestore) } : {}) })}`;

  return <main className="admin-content backups-page">
    <header className="backups-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / SAO LƯU</div>
        <h1 className="admin-page-title">Sao lưu & khôi phục</h1>
        <p>Sổ ghi nhận các lần sao lưu và khôi phục thực hiện bằng công cụ của Supabase.</p>
      </div>
      <a className="backups-primary" href="#record-backup"><span aria-hidden="true">+</span> Ghi nhận bản sao</a>
    </header>
    <Toast message={message?.text} variant={message?.variant} />
    {(backups.error || restores.error) && <p className="admin-error" role="alert">Chưa tải được lịch sử. Cần chạy migration 202611180012_backup_records.sql và kiểm tra quyền admin.</p>}

    <section className={`backups-banner${problem ? " is-problem" : ""}`} aria-live="polite">
      <span aria-hidden="true">{problem ? "!" : "✓"}</span>
      <div><b>{problem ?? "Sao lưu đang được duy trì"}</b><p>Trang này không tự sao lưu: các số liệu dưới đây dựa trên kết quả admin ghi nhận sau khi thao tác trên Supabase.</p></div>
    </section>

    <section className="backups-status" aria-label="Tình trạng sao lưu">
      {tiles.map((t) => <article key={t.label} data-tone={t.tone}>
        <small>{t.label}</small>
        <strong>{age(t.at, now) ?? t.empty}</strong>
        <span>{t.at ? `${dates.format(new Date(t.at))} · ${t.note}` : t.note}</span>
      </article>)}
    </section>

    <div className="backups-columns">
      <section className="backups-panel" aria-labelledby="backups-history">
        <header><div><h2 id="backups-history">Bản sao</h2><p>{backups.error ? "Không tải được" : `${(backups.count ?? 0).toLocaleString("vi-VN")} bản ghi · mới nhất trước`}</p></div></header>
        {!backups.error && (rows.length ? <ol className="backups-list">{rows.map((backup) => <li key={backup.id} data-result={backup.result}>
          <div className="backups-row-top">
            <div><span className="backups-kind">{scopes[backup.scope] ?? backup.scope}</span><h3>{backup.reference}</h3></div>
            <span className={`backups-result is-${backup.result}`}>{backup.result === "success" ? "Thành công" : "Thất bại"}</span>
          </div>
          <p>{dates.format(new Date(backup.completed_at))} · <span className={`backups-integrity is-${backup.integrity_result}`}>{integrityLabels[backup.integrity_result] ?? backup.integrity_result}</span></p>
          {backup.notes && <p className="backups-notes">{backup.notes}</p>}
          <small>Ghi nhận bởi <RecordedBy id={backup.recorded_by} names={names} /> · {dates.format(new Date(backup.recorded_at))}</small>
          {backup.result === "success" && <details className="backups-restore">
            <summary>Ghi nhận lần khôi phục từ bản sao này</summary>
            <form className="backups-form" action={recordRestore}>
              <input type="hidden" name="backup_id" value={backup.id} />
              <div className="backups-form-grid">
                <label>Môi trường<select name="target" defaultValue="test"><option value="test">Thử nghiệm</option><option value="production">Môi trường chính</option><option value="other">Khác</option></select></label>
                <label>Kết quả<select name="result" defaultValue="success"><option value="success">Thành công</option><option value="failed">Thất bại</option></select></label>
                <label>Hoàn tất lúc (giờ Việt Nam)<input type="datetime-local" name="completed_at" required /></label>
              </div>
              <label>Ghi chú<textarea name="notes" rows={2} maxLength={1000} placeholder="Ví dụ: khôi phục vào project Test, đã đối chiếu số đơn hàng" /></label>
              <button className="backups-primary" type="submit">Lưu lần khôi phục</button>
            </form>
          </details>}
        </li>)}</ol> : <p className="backups-empty">Chưa có bản ghi sao lưu. Sau khi sao lưu trên Supabase, ghi nhận kết quả ở biểu mẫu bên dưới.</p>)}
        {!backups.error && (page > 1 || page * 20 < (backups.count ?? 0)) && <nav className="backups-pagination" aria-label="Phân trang bản sao"><span>Trang {page}</span><div>{page > 1 && <Link href={href(page - 1, restorePage)}>← Mới hơn</Link>}{page * 20 < (backups.count ?? 0) && <Link href={href(page + 1, restorePage)}>Cũ hơn →</Link>}</div></nav>}
      </section>

      <section className="backups-panel" aria-labelledby="backups-restores">
        <header><div><h2 id="backups-restores">Lần khôi phục</h2><p>{restores.error ? "Không tải được" : `${(restores.count ?? 0).toLocaleString("vi-VN")} bản ghi · mới nhất trước`}</p></div></header>
        {!restores.error && (restoreRows.length ? <ol className="backups-list">{restoreRows.map((entry) => <li key={entry.id} data-result={entry.result}>
          <div className="backups-row-top">
            <div><span className="backups-kind">{targetLabels[entry.target] ?? entry.target}</span><h3>{entry.backup_records?.reference ?? "Không tìm thấy bản sao"}</h3></div>
            <span className={`backups-result is-${entry.result}`}>{entry.result === "success" ? "Thành công" : "Thất bại"}</span>
          </div>
          <p>{dates.format(new Date(entry.completed_at))} · {scopes[entry.backup_records?.scope ?? ""] ?? "—"}</p>
          {entry.notes && <p className="backups-notes">{entry.notes}</p>}
          <small>Ghi nhận bởi <RecordedBy id={entry.recorded_by} names={names} /> · {dates.format(new Date(entry.recorded_at))}</small>
        </li>)}</ol> : <p className="backups-empty">Chưa có lần khôi phục nào. Nên thử khôi phục định kỳ vào project Test để chắc bản sao dùng được.</p>)}
        {!restores.error && (restorePage > 1 || restorePage * 20 < (restores.count ?? 0)) && <nav className="backups-pagination" aria-label="Phân trang khôi phục"><span>Trang {restorePage}</span><div>{restorePage > 1 && <Link href={href(page, restorePage - 1)}>← Mới hơn</Link>}{restorePage * 20 < (restores.count ?? 0) && <Link href={href(page, restorePage + 1)}>Cũ hơn →</Link>}</div></nav>}
      </section>
    </div>

    <section className="backups-panel backups-create" id="record-backup" aria-labelledby="backups-create-title">
      <div className="backups-guide">
        <h2 id="backups-create-title">Ghi nhận bản sao</h2>
        <p>Sao lưu trên Supabase trước, sau đó ghi lại kết quả tại đây.</p>
        <ol>
          <li><b>Cơ sở dữ liệu:</b> Supabase tự sao lưu hằng ngày ở gói trả phí (Database → Backups), hoặc tải bản dump bằng Supabase CLI.</li>
          <li><b>Ảnh & tệp:</b> Storage không nằm trong bản sao database, cần tải riêng.</li>
          <li><b>Thử khôi phục</b> vào project Test rồi ghi nhận ở mục &ldquo;Ghi nhận lần khôi phục&rdquo; của bản sao.</li>
        </ol>
        <div className="backups-links">
          <a href="https://supabase.com/docs/guides/platform/backups" target="_blank" rel="noreferrer">Sao lưu database ↗</a>
          <a href="https://supabase.com/docs/guides/storage/management/download-objects" target="_blank" rel="noreferrer">Tải tệp Storage ↗</a>
        </div>
        <p className="backups-warning">Không nhập mật khẩu, khóa truy cập hoặc đường dẫn chứa thông tin bí mật.</p>
      </div>
      <form className="backups-form" action={recordBackup}>
        <div className="backups-form-grid is-two">
          <label>Loại dữ liệu<select name="scope" defaultValue="database"><option value="database">Cơ sở dữ liệu</option><option value="images">Ảnh cửa hàng</option><option value="store_files">Tệp cửa hàng</option><option value="other">Khác</option></select></label>
          <label>Kết quả sao lưu<select name="result" defaultValue="success"><option value="success">Thành công</option><option value="failed">Thất bại</option></select></label>
          <label>Kiểm tra toàn vẹn<select name="integrity" defaultValue="not_checked"><option value="not_checked">Chưa kiểm tra</option><option value="passed">Đạt</option><option value="failed">Không đạt</option></select></label>
          <label>Hoàn tất lúc (giờ Việt Nam)<input type="datetime-local" name="completed_at" required /></label>
        </div>
        <label>Tên hoặc mã bản sao<input name="reference" maxLength={160} required placeholder="Ví dụ: database-2026-12-04" /></label>
        <label>Ghi chú<textarea name="notes" maxLength={1000} rows={3} placeholder="Ví dụ: bản sao tự động hằng ngày của Supabase" /></label>
        <button className="backups-primary" type="submit">Lưu bản ghi</button>
      </form>
    </section>
  </main>;
}
