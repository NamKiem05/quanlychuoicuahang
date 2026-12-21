import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { ImagePreview } from "@/components/ui/image-field";
import Toast from "@/components/ui/toast";
import {
  SEASONAL_THEME_COLUMNS, hasUnpublishedSeasonalChanges, seasonalAssetUrl, seasonalAudiences, seasonalKinds, seasonalOverlaps, seasonalStatus,
  type SeasonalThemeRow,
} from "@/lib/seasonal-themes";
import { createSeasonalTheme, seasonalThemeAction } from "./actions";
import { messages, successMessages } from "./messages";
import "../content.css";
import "./seasonal-themes.css";

export const metadata = { title: "Chủ đề theo mùa | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const when = (value: string | null | undefined) => (value ? dateFormat.format(new Date(value)) : "—");

/** Display names of the staff who created or edited themes (profiles are not readable across accounts). */
async function staffNames(ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  try {
    const { data } = await createAdminClient().from("profiles").select("id, display_name").in("id", ids);
    for (const row of data ?? []) if (row.display_name?.trim()) names.set(row.id, row.display_name.trim());
  } catch {
    // Names are a convenience; the list still works without them.
  }
  return names;
}

function RowAction({ theme, action, label, tone }: { theme: SeasonalThemeRow; action: string; label: string; tone?: "danger" }) {
  return <form action={seasonalThemeAction}>
    <input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} /><input type="hidden" name="action" value={action} />
    <button type="submit" className="st-link" data-tone={tone}>{label}</button>
  </form>;
}

export default async function SeasonalThemesPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  await connection();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const [{ message }, themesResult, appLive, storesLive] = await Promise.all([
    searchParams,
    supabase.from("seasonal_themes").select(SEASONAL_THEME_COLUMNS).order("starts_at", { ascending: false, nullsFirst: true }),
    supabase.rpc("get_active_seasonal_theme", { requested_audience: "app" }),
    supabase.rpc("get_active_seasonal_theme", { requested_audience: "stores" }),
  ]);
  const themes = (themesResult.data ?? []) as SeasonalThemeRow[];
  const shownIds = new Set([appLive.data?.theme?.id, storesLive.data?.theme?.id].filter(Boolean));
  const overlaps = seasonalOverlaps(themes);
  const names = await staffNames([...new Set(themes.flatMap((theme) => [theme.created_by, theme.updated_by]).filter((id): id is string => Boolean(id)))]);
  const notice = message ? messages[message] : undefined;

  return <main className="admin-content content-page st-page">
    <header className="content-heading">
      <div>
        <p className="dashboard-kicker">NỘI DUNG</p>
        <h1 className="admin-page-title">Chủ đề theo mùa</h1>
        <p>Đổi màu, ảnh và hiệu ứng của app GrowFood theo dịp lễ. Chủ đề tự bật và tự tắt đúng lịch; khách chỉ thấy bản đã xuất bản. Quy trình đặt món không thay đổi.</p>
      </div>
    </header>
    <Toast message={notice} variant={message && successMessages.includes(message) ? "success" : "error"} />

    <section className="st-now" aria-label="Đang hiển thị">
      <div><span>App GrowFood đang dùng</span><b>{appLive.data?.theme?.name ?? "Giao diện thường"}</b></div>
      <div><span>Website cửa hàng (quán tham gia)</span><b>{storesLive.data?.theme?.name ?? "Giao diện thường"}</b></div>
    </section>

    <div className="content-workspace st-workspace">
      <section className="content-card" aria-labelledby="st-list-title">
        <div className="content-card-heading"><h2 id="st-list-title">Danh sách chủ đề</h2><span>{themes.length} chủ đề</span></div>
        {themesResult.error ? <p className="content-empty" role="alert">Không tải được danh sách. Kiểm tra migration 202612210004_seasonal_themes.sql.</p>
          : !themes.length ? <p className="content-empty">Chưa có chủ đề nào. Tạo chủ đề đầu tiên ở khung bên phải.</p>
          : <div className="ui-table-wrap"><table className="ui-table st-table">
            <thead><tr><th>Chủ đề</th><th>Trạng thái</th><th>Thời gian</th><th>Áp dụng cho</th><th>Cập nhật</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{themes.map((theme) => {
              const status = seasonalStatus(theme);
              const outranked = status.key === "live" && !shownIds.has(theme.id);
              const clash = overlaps.get(theme.id);
              const thumbnail = seasonalAssetUrl(theme.draft.images?.thumbnail ?? theme.draft.images?.banner);
              return <tr key={theme.id}>
                <td><div className="st-name">
                  <div className="st-thumb"><ImagePreview src={thumbnail} ratio="16 / 9" empty={<span className="st-thumb-swatch" style={{ background: theme.draft.colors?.primary ?? "#e2e8f0" }} />} /></div>
                  <div><Link href={`/admin/content/seasonal-themes/${theme.id}`}><b>{theme.name}</b></Link>
                    <small>{seasonalKinds[theme.kind]} · <code>{theme.code}</code> · ưu tiên {theme.priority}</small>
                    {clash ? <small className="content-note">Trùng lịch với: {clash.join(", ")}</small> : null}</div>
                </div></td>
                <td><span className="content-badge" data-state={status.tone === "on" ? undefined : status.tone}>{status.label}</span>
                  {shownIds.has(theme.id) ? <small className="st-sub">Đang hiển thị</small> : outranked ? <small className="st-sub">Bị chủ đề ưu tiên hơn che</small> : null}
                  {theme.published && hasUnpublishedSeasonalChanges(theme) ? <small className="st-sub">Có thay đổi chưa xuất bản</small> : null}</td>
                <td>{theme.activation === "manual" ? <small>Thủ công</small> : <small>{when(theme.starts_at)}<br />→ {when(theme.ends_at)}</small>}</td>
                <td><small>{seasonalAudiences[theme.audience]}</small></td>
                <td><small>{when(theme.updated_at)}<br />{names.get(theme.updated_by ?? "") ?? names.get(theme.created_by ?? "") ?? "Quản trị viên"}</small></td>
                <td><div className="st-row-actions">
                  <Link className="st-link" href={`/admin/content/seasonal-themes/${theme.id}`}>Sửa & xem trước</Link>
                  {theme.activation === "manual" && theme.published && !theme.paused
                    ? <RowAction theme={theme} action={theme.manual_active ? "deactivate" : "activate"} label={theme.manual_active ? "Tắt" : "Kích hoạt"} /> : null}
                  {theme.published ? <RowAction theme={theme} action={theme.paused ? "resume" : "pause"} label={theme.paused ? "Tiếp tục" : "Tạm dừng"} /> : null}
                  <RowAction theme={theme} action="duplicate" label="Nhân bản" />
                  <details className="st-delete"><summary className="st-link" data-tone="danger">Xóa</summary>
                    <form action={seasonalThemeAction}>
                      <input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} /><input type="hidden" name="action" value="delete" />
                      <label><input type="checkbox" name="confirm" required /> Xóa hẳn “{theme.name}” và các phiên bản của nó</label>
                      <button type="submit" className="ui-btn ui-btn-danger ui-btn-sm">Xóa chủ đề</button>
                    </form>
                  </details>
                </div></td>
              </tr>;
            })}</tbody>
          </table></div>}
      </section>

      <aside className="content-card content-side" aria-labelledby="st-create-title">
        <h2 id="st-create-title">Tạo chủ đề</h2>
        <p>Chủ đề mới là bản nháp, bắt đầu từ bộ màu và hiệu ứng mẫu của dịp bạn chọn.</p>
        <form className="content-form" action={createSeasonalTheme}>
          <label>Dịp<select name="kind" required defaultValue="tet">
            {Object.entries(seasonalKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Tên chủ đề<input name="name" required maxLength={80} placeholder="Ví dụ: Tết Bính Ngọ 2026" /></label>
          <label>Mã chủ đề<input name="code" required maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="tet-2026" title="Chữ thường, số và dấu gạch ngang" /></label>
          <button type="submit" className="content-primary">Tạo và chỉnh sửa</button>
        </form>
      </aside>
    </div>
  </main>;
}
