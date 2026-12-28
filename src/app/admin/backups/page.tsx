import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import Pager from "@/components/ui/pager";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import FormDialog from "../form-dialog";
import { recordBackup, recordRestore } from "./actions";
import "../admin-list.css";
import "./backups.css";

export const metadata = { title: "Sao lưu & khôi phục | Quản trị" };

/*
 * A log, not a tool: backups and restores run outside (scripts/backup-prod.sh, Supabase) and their
 * result is recorded here, by that script or by an admin. The figures say how old the latest successful
 * backup of each kind is, and whether a restore was ever tested.
 */
const scopes: Record<string, string> = { database: "Cơ sở dữ liệu", images: "Ảnh cửa hàng", store_files: "Tệp cửa hàng", other: "Khác" };
const integrityLabels: Record<string, string> = { not_checked: "Chưa kiểm tra", passed: "Đạt", failed: "Không đạt" };
const targetLabels: Record<string, string> = { test: "Thử nghiệm", production: "Môi trường chính", other: "Khác" };
const dates = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  "backup-recorded": { text: "Đã ghi nhận kết quả sao lưu.", variant: "success" },
  "restore-recorded": { text: "Đã ghi nhận kết quả khôi phục.", variant: "success" },
  invalid: { text: "Thông tin chưa hợp lệ. Kiểm tra các trường và thời gian.", variant: "error" },
  "invalid-backup": { text: "Chỉ ghi nhận khôi phục từ bản sao đã sao lưu thành công.", variant: "error" },
  failed: { text: "Chưa lưu được bản ghi. Kiểm tra migration và quyền quản trị.", variant: "error" },
};
const dayMs = 86_400_000;
const perPage = 10;
type Backup = { id: string; scope: string; result: string; integrity_result: string; completed_at: string; reference: string; notes: string; recorded_at: string; recorded_by: string };
type Restore = { id: string; backup_id: string; target: string; result: string; completed_at: string; notes: string; recorded_at: string; recorded_by: string; backup_records: { reference: string; scope: string } | null };
type Tone = "warning" | "danger" | undefined;

function age(value: string | null, now: number) {
  if (!value) return null;
  const days = Math.floor((now - Date.parse(value)) / dayMs);
  return days <= 0 ? "Hôm nay" : days === 1 ? "Hôm qua" : `${days} ngày trước`;
}
/** A backup is fresh within a day, acceptable within a week. */
function freshness(value: string | null, now: number): Tone {
  if (!value) return "danger";
  const days = (now - Date.parse(value)) / dayMs;
  return days <= 1 ? undefined : days <= 7 ? "warning" : "danger";
}

const Result = ({ value }: { value: string }) => <span className={`ui-badge ui-badge-${value === "success" ? "success" : "danger"}`}>{value === "success" ? "Thành công" : "Thất bại"}</span>;
const FinishedAt = () => <label className="ui-field"><span className="ui-required">Hoàn tất lúc (giờ Việt Nam)</span><input className="ui-input" type="datetime-local" name="completed_at" required /></label>;
const ResultField = () => <label className="ui-field">Kết quả<select className="ui-select" name="result" defaultValue="success"><option value="success">Thành công</option><option value="failed">Thất bại</option></select></label>;
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>);

function BackupFields() {
  return <form action={recordBackup}>
    <div className="ui-dialog-body al-dialog-form">
      <label className="ui-field"><span className="ui-required">Tên hoặc mã bản sao</span><input className="ui-input" name="reference" maxLength={160} required placeholder="Ví dụ: database-2026-12-04" /></label>
      <div className="ui-form-grid">
        <label className="ui-field">Loại dữ liệu<select className="ui-select" name="scope" defaultValue="database">{options(scopes)}</select></label>
        <FinishedAt />
        <ResultField />
        <label className="ui-field">Kiểm tra toàn vẹn<select className="ui-select" name="integrity" defaultValue="not_checked">{options(integrityLabels)}</select><span className="ui-hint">Bản sao thất bại không thể ghi là đạt.</span></label>
      </div>
      <label className="ui-field">Ghi chú<textarea className="ui-textarea" name="notes" maxLength={1000} rows={3} placeholder="Ví dụ: bản sao tự động hằng ngày của Supabase" /><span className="ui-hint">Không nhập mật khẩu, khóa truy cập hoặc đường dẫn bí mật.</span></label>
    </div>
    <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Lưu bản ghi</button></div>
  </form>;
}

function RestoreFields({ backupId }: { backupId: string }) {
  return <form action={recordRestore}>
    <input type="hidden" name="backup_id" value={backupId} />
    <div className="ui-dialog-body al-dialog-form">
      <div className="ui-form-grid">
        <label className="ui-field">Khôi phục vào<select className="ui-select" name="target" defaultValue="test">{options(targetLabels)}</select></label>
        <ResultField />
      </div>
      <FinishedAt />
      <label className="ui-field">Ghi chú<textarea className="ui-textarea" name="notes" rows={3} maxLength={1000} placeholder="Ví dụ: khôi phục vào project Test, đã đối chiếu số đơn hàng" /></label>
    </div>
    <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Lưu lần khôi phục</button></div>
  </form>;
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
    supabase.from("backup_records").select("id, scope, result, integrity_result, completed_at, reference, notes, recorded_at, recorded_by", { count: "exact" }).order("completed_at", { ascending: false }).order("id").range((page - 1) * perPage, page * perPage - 1),
    supabase.from("backup_restore_records").select("id, backup_id, target, result, completed_at, notes, recorded_at, recorded_by, backup_records(reference, scope)", { count: "exact" }).order("completed_at", { ascending: false }).order("id").range((restorePage - 1) * perPage, restorePage * perPage - 1).overrideTypes<Restore[], { merge: false }>(),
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
  const when = (value: string) => dates.format(new Date(value));
  const tiles: { label: string; at: string | null; tone: Tone; empty: string; note: string }[] = [
    { label: "Cơ sở dữ liệu", at: databaseAt, tone: freshness(databaseAt, now), empty: "Chưa có bản sao", note: databaseAt ? `Bản sao tốt gần nhất: ${when(databaseAt)}` : "Chưa ghi nhận lần nào thành công" },
    { label: "Ảnh và tệp", at: filesAt, tone: freshness(filesAt, now), empty: "Chưa có bản sao", note: filesAt ? `Bản sao tốt gần nhất: ${when(filesAt)}` : "Chỉ tính bản ghi loại ảnh hoặc tệp" },
    { label: "Thử khôi phục", at: restoreAt, tone: restoreAt ? (now - Date.parse(restoreAt) <= 90 * dayMs ? undefined : "warning") : "danger", empty: "Chưa từng thử", note: lastRestore.data ? `${when(lastRestore.data.completed_at)}, vào ${targetLabels[lastRestore.data.target]?.toLowerCase()}` : "Bản sao chưa thử khôi phục thì chưa chắc dùng được" },
  ];
  const problem = !databaseAt ? "Chưa ghi nhận bản sao cơ sở dữ liệu nào"
    : freshness(databaseAt, now) === "danger" ? `Bản sao cơ sở dữ liệu gần nhất đã ${age(databaseAt, now)?.toLowerCase()}`
      : !restoreAt ? "Chưa từng thử khôi phục từ bản sao" : null;
  const message = query.message && Object.hasOwn(messages, query.message) ? messages[query.message] : undefined;
  const href = (nextPage: number, nextRestore: number) => `/admin/backups?${new URLSearchParams({ ...(nextPage > 1 ? { page: String(nextPage) } : {}), ...(nextRestore > 1 ? { restore_page: String(nextRestore) } : {}) })}`;

  const recorder = (id: string) => names.get(id) || `Quản trị viên ${id.slice(0, 8)}`;
  const pages = (count: number | null) => Math.max(1, Math.ceil((count ?? 0) / perPage));

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Sao lưu & khôi phục</h1>
        <p className="ui-page-meta">Sổ ghi kết quả các lần sao lưu và khôi phục dữ liệu nền tảng.</p>
      </div>
      <div className="ui-page-actions"><FormDialog trigger="Ghi nhận bản sao" triggerClassName="ui-btn ui-btn-primary" title="Ghi nhận bản sao" note="Sao lưu trước, rồi ghi lại kết quả ở đây." wide><BackupFields /></FormDialog></div>
    </header>
    <Toast message={message?.text} variant={message?.variant} />
    {(backups.error || restores.error) && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được lịch sử. Cần chạy migration 202611180012_backup_records.sql và kiểm tra quyền quản trị.</p>}

    <div className={`ui-alert ${problem ? "ui-alert-warning" : "ui-alert-success"}`}>
      <p><b>{problem ?? "Sao lưu đang được duy trì"}.</b> Trang này không tự sao lưu. Kết quả do quản trị viên nhập, hoặc do lệnh <code>npm run db:backup-prod</code> tự ghi.</p>
    </div>

    <section className="ui-stats" data-count="3" aria-label="Tình trạng sao lưu">
      {tiles.map((t) => <StatCard key={t.label} label={t.label} value={age(t.at, now) ?? t.empty} tone={t.tone} note={t.note} />)}
    </section>

    <section className="ui-card" aria-labelledby="backups-history">
      <div className="ui-card-head"><h2 id="backups-history">Bản sao</h2>{!backups.error && <span>{(backups.count ?? 0).toLocaleString("vi-VN")} bản ghi, mới nhất trước</span>}</div>
      {backups.error ? <p className="ui-empty">Không tải được.</p> : rows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
        <thead><tr><th scope="col">Bản sao</th><th scope="col">Loại dữ liệu</th><th scope="col">Hoàn tất lúc</th><th scope="col">Kết quả</th><th scope="col">Toàn vẹn</th><th scope="col">Người ghi</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{rows.map((backup) => <tr key={backup.id}>
          <td className="backups-name"><b>{backup.reference}</b>{backup.notes && <small>{backup.notes}</small>}</td>
          <td className="al-nowrap">{scopes[backup.scope] ?? backup.scope}</td>
          <td className="al-nowrap">{dates.format(new Date(backup.completed_at))}</td>
          <td><Result value={backup.result} /></td>
          <td><span className={`ui-badge${backup.integrity_result === "passed" ? " ui-badge-success" : backup.integrity_result === "failed" ? " ui-badge-danger" : ""}`}>{integrityLabels[backup.integrity_result] ?? backup.integrity_result}</span></td>
          <td className="backups-by">{recorder(backup.recorded_by)}<small>{dates.format(new Date(backup.recorded_at))}</small></td>
          <td className="al-end">{backup.result === "success" && <FormDialog trigger="Ghi khôi phục" triggerClassName="ui-btn ui-btn-sm" label={`Ghi khôi phục từ ${backup.reference}`} title="Ghi nhận lần khôi phục" note={`Từ bản sao ${backup.reference}`}><RestoreFields backupId={backup.id} /></FormDialog>}</td>
        </tr>)}</tbody>
      </table></div> : <p className="ui-empty">Chưa có bản ghi nào. Sao lưu xong, bấm Ghi nhận bản sao để lưu kết quả.</p>}
      {!backups.error && <Pager page={page} pages={pages(backups.count)} total={backups.count ?? 0} unit="bản ghi" href={(next) => href(next, restorePage)} />}
    </section>

    <section className="ui-card" aria-labelledby="backups-restores">
      <div className="ui-card-head"><h2 id="backups-restores">Lần khôi phục</h2>{!restores.error && <span>{(restores.count ?? 0).toLocaleString("vi-VN")} bản ghi, mới nhất trước</span>}</div>
      {restores.error ? <p className="ui-empty">Không tải được.</p> : restoreRows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
        <thead><tr><th scope="col">Từ bản sao</th><th scope="col">Loại dữ liệu</th><th scope="col">Khôi phục vào</th><th scope="col">Hoàn tất lúc</th><th scope="col">Kết quả</th><th scope="col">Người ghi</th></tr></thead>
        <tbody>{restoreRows.map((entry) => <tr key={entry.id}>
          <td className="backups-name"><b>{entry.backup_records?.reference ?? "Không tìm thấy bản sao"}</b>{entry.notes && <small>{entry.notes}</small>}</td>
          <td className="al-nowrap">{scopes[entry.backup_records?.scope ?? ""] ?? "—"}</td>
          <td className="al-nowrap">{targetLabels[entry.target] ?? entry.target}</td>
          <td className="al-nowrap">{dates.format(new Date(entry.completed_at))}</td>
          <td><Result value={entry.result} /></td>
          <td className="backups-by">{recorder(entry.recorded_by)}<small>{dates.format(new Date(entry.recorded_at))}</small></td>
        </tr>)}</tbody>
      </table></div> : <p className="ui-empty">Chưa có lần khôi phục nào. Nên thử khôi phục định kỳ vào project Test để chắc bản sao dùng được.</p>}
      {!restores.error && <Pager page={restorePage} pages={pages(restores.count)} total={restores.count ?? 0} unit="bản ghi" href={(next) => href(page, next)} />}
    </section>

    <section className="ui-card" aria-labelledby="backups-guide">
      <div className="ui-card-head"><h2 id="backups-guide">Cách sao lưu</h2></div>
      <ol className="al-steps">
        <li><b>Cơ sở dữ liệu:</b> chạy <code>npm run db:backup-prod</code>, hoặc dùng bản sao hằng ngày của Supabase ở gói trả phí. <a className="ui-link" href="https://supabase.com/docs/guides/platform/backups" target="_blank" rel="noreferrer">Hướng dẫn của Supabase</a></li>
        <li><b>Ảnh và tệp:</b> bản sao của Supabase không gồm Storage, cần tải riêng. <a className="ui-link" href="https://supabase.com/docs/guides/storage/management/download-objects" target="_blank" rel="noreferrer">Hướng dẫn tải tệp</a></li>
        <li><b>Thử khôi phục</b> vào project Test, rồi bấm Ghi khôi phục ở dòng của bản sao đó.</li>
      </ol>
    </section>
  </main>;
}
