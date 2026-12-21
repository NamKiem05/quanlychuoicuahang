import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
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

function RowAction({ theme, action, label }: { theme: SeasonalThemeRow; action: string; label: string }) {
  return <form action={seasonalThemeAction}>
    <input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} /><input type="hidden" name="action" value={action} />
    <button type="submit" className="ui-btn ui-btn-outline ui-btn-sm">{label}</button>
  </form>;
}

/** When the theme shows, in plain words ("— → —" told admins nothing). */
function schedule(theme: SeasonalThemeRow): string {
  if (theme.activation === "manual") return theme.manual_active ? "Bật thủ công · đang bật" : "Bật thủ công · đang tắt";
  if (theme.starts_at && theme.ends_at) return `${when(theme.starts_at)} → ${when(theme.ends_at)}`;
  if (theme.starts_at) return `Từ ${when(theme.starts_at)}`;
  if (theme.ends_at) return `Đến ${when(theme.ends_at)}`;
  return "Chưa đặt lịch";
}

const PALETTE = ["primary", "secondary", "accent", "background"] as const;
const isHex = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** The theme's draft colours, for the cover and the swatch strip. Only hex values reach a style attribute. */
function palette(theme: SeasonalThemeRow | undefined): string[] {
  const colors = theme?.draft.colors ?? {};
  return PALETTE.map((key) => colors[key]).filter(isHex);
}

function NowCard({ label, name, theme }: { label: string; name: string | undefined; theme: SeasonalThemeRow | undefined }) {
  const color = palette(theme)[0];
  return <div className="st-now-card" data-live={name ? true : undefined}>
    <span className="st-now-dot" style={color ? { background: color } : undefined} aria-hidden />
    <div>
      <span>{label}</span>
      <b>{name ?? "Giao diện thường"}</b>
      <small>{name ? "Khách đang thấy chủ đề này" : "Không có chủ đề nào đang chạy"}</small>
    </div>
    {theme ? <Link className="st-now-link" href={`/admin/content/seasonal-themes/${theme.id}`}>Mở</Link> : null}
  </div>;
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
  const byId = new Map(themes.map((theme) => [theme.id, theme]));
  const appTheme = appLive.data?.theme?.id ? byId.get(appLive.data.theme.id) : undefined;
  const storesTheme = storesLive.data?.theme?.id ? byId.get(storesLive.data.theme.id) : undefined;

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
      <NowCard label="App GrowFood" name={appLive.data?.theme?.name} theme={appTheme} />
      <NowCard label="Website cửa hàng (quán tham gia)" name={storesLive.data?.theme?.name} theme={storesTheme} />
    </section>

    <div className="content-workspace st-workspace">
      <section className="content-card" aria-labelledby="st-list-title">
        <div className="content-card-heading"><h2 id="st-list-title">Danh sách chủ đề</h2><span>{themes.length} chủ đề</span></div>
        {themesResult.error ? <p className="content-empty" role="alert">Không tải được danh sách. Kiểm tra migration 202612210004_seasonal_themes.sql.</p>
          : !themes.length ? <p className="content-empty">Chưa có chủ đề nào. Tạo chủ đề đầu tiên ở khung bên phải.</p>
          : <ul className="st-list">{themes.map((theme) => {
            const status = seasonalStatus(theme);
            const shown = shownIds.has(theme.id);
            const outranked = status.key === "live" && !shown;
            const clash = overlaps.get(theme.id);
            const colors = palette(theme);
            const thumbnail = seasonalAssetUrl(theme.draft.images?.thumbnail ?? theme.draft.images?.illustration ?? theme.draft.images?.banner);
            const href = `/admin/content/seasonal-themes/${theme.id}`;
            const editor = names.get(theme.updated_by ?? "") ?? names.get(theme.created_by ?? "") ?? "Quản trị viên";
            return <li key={theme.id} className="st-item" data-shown={shown ? true : undefined}>
              <Link href={href} className="st-cover" tabIndex={-1} aria-hidden
                style={colors.length ? { background: `linear-gradient(135deg, ${colors[0]}, ${colors[1] ?? colors[0]})` } : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Public Supabase storage URL; next/image would need the host allow-listed. */}
                {thumbnail ? <img src={thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{seasonalKinds[theme.kind]}</span>}
              </Link>

              <div className="st-body">
                <div className="st-title">
                  <Link href={href}>{theme.name}</Link>
                  <span className="content-badge" data-state={status.tone === "on" ? undefined : status.tone}>{status.label}</span>
                  {shown ? <span className="st-flag">Khách đang thấy</span> : null}
                </div>
                <p className="st-meta">{seasonalKinds[theme.kind]} · <code>{theme.code}</code> · Ưu tiên {theme.priority}</p>
                <dl className="st-facts">
                  <div><dt>Thời gian</dt><dd data-empty={schedule(theme) === "Chưa đặt lịch" ? true : undefined}>{schedule(theme)}</dd></div>
                  <div><dt>Áp dụng cho</dt><dd>{seasonalAudiences[theme.audience]}</dd></div>
                  <div><dt>Cập nhật</dt><dd>{when(theme.updated_at)} · {editor}</dd></div>
                </dl>
                {colors.length ? <div className="st-palette" aria-label="Bảng màu">{colors.map((color) => <i key={color} style={{ background: color }} title={color} />)}</div> : null}
                {!theme.published ? <p className="st-alert">Chưa xuất bản: khách chưa thấy chủ đề này.</p>
                  : hasUnpublishedSeasonalChanges(theme) ? <p className="st-alert">Có thay đổi chưa xuất bản.</p> : null}
                {outranked ? <p className="st-alert">Đang bị chủ đề có độ ưu tiên cao hơn che.</p> : null}
                {clash ? <p className="st-alert" data-tone="danger">Trùng lịch với: {clash.join(", ")}</p> : null}
              </div>

              <div className="st-item-actions">
                <Link className="ui-btn ui-btn-primary ui-btn-sm" href={href}>Sửa & xem trước</Link>
                {theme.activation === "manual" && theme.published && !theme.paused
                  ? <RowAction theme={theme} action={theme.manual_active ? "deactivate" : "activate"} label={theme.manual_active ? "Tắt" : "Kích hoạt"} /> : null}
                {theme.published ? <RowAction theme={theme} action={theme.paused ? "resume" : "pause"} label={theme.paused ? "Tiếp tục" : "Tạm dừng"} /> : null}
                <RowAction theme={theme} action="duplicate" label="Nhân bản" />
                <details className="st-delete"><summary className="ui-btn ui-btn-ghost ui-btn-sm">Xóa</summary>
                  <form action={seasonalThemeAction}>
                    <input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} /><input type="hidden" name="action" value="delete" />
                    <label><input type="checkbox" name="confirm" required /> Xóa hẳn “{theme.name}” và các phiên bản của nó</label>
                    <button type="submit" className="ui-btn ui-btn-danger ui-btn-sm">Xóa chủ đề</button>
                  </form>
                </details>
              </div>
            </li>;
          })}</ul>}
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
