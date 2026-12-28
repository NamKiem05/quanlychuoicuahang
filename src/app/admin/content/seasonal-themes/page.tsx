import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import {
  SEASONAL_THEME_COLUMNS, hasUnpublishedSeasonalChanges, seasonalAssetUrl, seasonalAudiences, seasonalKinds, seasonalOverlaps, seasonalStatus,
  type SeasonalThemeRow,
} from "@/lib/seasonal-themes";
import { createSeasonalTheme, seasonalThemeAction } from "./actions";
import { messages, successMessages } from "./messages";
import FormDialog from "../../form-dialog";
import RowMenu from "../../row-menu";
import "../../admin-list.css";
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

/** Hidden fields every row action needs. */
function ActionFields({ theme, action }: { theme: SeasonalThemeRow; action: string }) {
  return <><input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} /><input type="hidden" name="action" value={action} /></>;
}

function RowAction({ theme, action, label, className }: { theme: SeasonalThemeRow; action: string; label: string; className?: string }) {
  return <form action={seasonalThemeAction}>
    <ActionFields theme={theme} action={action} />
    <button type="submit" className={className}>{label}</button>
  </form>;
}

/** When the theme shows, in plain words. */
function schedule(theme: SeasonalThemeRow): string {
  if (theme.activation === "manual") return theme.manual_active ? "Bật thủ công, đang bật" : "Bật thủ công, đang tắt";
  if (theme.starts_at && theme.ends_at) return `${when(theme.starts_at)} đến ${when(theme.ends_at)}`;
  if (theme.starts_at) return `Từ ${when(theme.starts_at)}`;
  if (theme.ends_at) return `Đến ${when(theme.ends_at)}`;
  return "Chưa đặt lịch";
}

const statusTones = { on: " ui-badge-success", wait: " ui-badge-info", off: "" } as const;
const PALETTE = ["primary", "secondary", "accent", "background"] as const;
const isHex = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** The theme's draft colours, for the cover and the swatches. Only hex values reach a style attribute. */
function palette(theme: SeasonalThemeRow | undefined): string[] {
  const colors = theme?.draft.colors ?? {};
  return PALETTE.map((key) => colors[key]).filter(isHex);
}

function NowCard({ label, name, theme }: { label: string; name: string | undefined; theme: SeasonalThemeRow | undefined }) {
  const color = palette(theme)[0];
  return <StatCard label={label} value={<span className="st-now">{color && <i style={{ background: color }} aria-hidden="true" />}{name ?? "Giao diện thường"}</span>}
    note={name ? <>Khách đang thấy chủ đề này.{theme && <> <Link className="ui-link" href={`/admin/content/seasonal-themes/${theme.id}`}>Mở chủ đề</Link></>}</> : "Không có chủ đề nào đang chạy."} />;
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

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Chủ đề theo mùa</h1>
        <p className="ui-page-meta">Đổi màu, ảnh và hiệu ứng của app GrowFood theo dịp lễ. Chủ đề tự bật, tự tắt đúng lịch; khách chỉ thấy bản đã xuất bản.</p>
      </div>
      <div className="ui-page-actions">
        <FormDialog trigger={<><SidebarIcon name="plus" />Tạo chủ đề</>} triggerClassName="ui-btn ui-btn-primary" title="Tạo chủ đề"
          note="Chủ đề mới là bản nháp, bắt đầu từ bộ màu và hiệu ứng mẫu của dịp bạn chọn.">
          <form action={createSeasonalTheme}>
            <div className="ui-dialog-body al-dialog-form">
              <label className="ui-field">Dịp<select className="ui-select" name="kind" required defaultValue="tet">
                {Object.entries(seasonalKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label className="ui-field"><span className="ui-required">Tên chủ đề</span><input className="ui-input" name="name" required maxLength={80} placeholder="Ví dụ: Tết Bính Ngọ 2026" /></label>
              <label className="ui-field"><span className="ui-required">Mã chủ đề</span><input className="ui-input" name="code" required maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="tet-2026" title="Chữ thường, số và dấu gạch ngang" />
                <span className="ui-hint">Chữ thường, số và dấu gạch ngang.</span></label>
            </div>
            <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Tạo và chỉnh sửa</button></div>
          </form>
        </FormDialog>
      </div>
    </header>
    <Toast message={notice} variant={message && successMessages.includes(message) ? "success" : "error"} />

    <section className="ui-stats" data-count="2" aria-label="Đang hiển thị">
      <NowCard label="App GrowFood" name={appLive.data?.theme?.name} theme={appTheme} />
      <NowCard label="Website cửa hàng (quán tham gia)" name={storesLive.data?.theme?.name} theme={storesTheme} />
    </section>

    <section className="ui-card" aria-labelledby="st-list-title">
      <header className="ui-card-head"><h2 id="st-list-title">Danh sách chủ đề</h2><span>{themes.length} chủ đề</span></header>
      {themesResult.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách. Kiểm tra migration 202612210004_seasonal_themes.sql.</p>
        : !themes.length ? <div className="ui-empty"><b>Chưa có chủ đề nào</b><p>Bấm Tạo chủ đề để bắt đầu từ bộ màu mẫu của một dịp lễ.</p></div>
        : <ul className="st-list">{themes.map((theme) => {
          const status = seasonalStatus(theme);
          const shown = shownIds.has(theme.id);
          const outranked = status.key === "live" && !shown;
          const clash = overlaps.get(theme.id);
          const colors = palette(theme);
          const thumbnail = seasonalAssetUrl(theme.draft.images?.thumbnail ?? theme.draft.images?.illustration ?? theme.draft.images?.banner);
          const href = `/admin/content/seasonal-themes/${theme.id}`;
          const editor = names.get(theme.updated_by ?? "") ?? names.get(theme.created_by ?? "") ?? "Quản trị viên";
          const planned = schedule(theme);
          return <li key={theme.id} className="st-item" data-shown={shown ? true : undefined}>
            <Link href={href} className="st-cover" tabIndex={-1} aria-hidden style={colors.length ? { background: colors[0] } : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Public Supabase storage URL; next/image would need the host allow-listed. */}
              {thumbnail ? <img src={thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{seasonalKinds[theme.kind]}</span>}
            </Link>

            <div className="st-body">
              <div className="st-title">
                <h3><Link href={href}>{theme.name}</Link></h3>
                <span className={`ui-badge${statusTones[status.tone]}`}>{status.label}</span>
                {shown ? <span className="ui-badge ui-badge-success">Khách đang thấy</span> : null}
                {!theme.published ? null : hasUnpublishedSeasonalChanges(theme) ? <span className="ui-badge ui-badge-warning">Có thay đổi chưa xuất bản</span> : null}
              </div>
              <p className="st-meta">{seasonalKinds[theme.kind]}, mã {theme.code}, ưu tiên {theme.priority}</p>
              <dl className="st-facts">
                <div><dt>Thời gian</dt><dd data-empty={planned === "Chưa đặt lịch" ? true : undefined}>{planned}</dd></div>
                <div><dt>Áp dụng cho</dt><dd>{seasonalAudiences[theme.audience]}</dd></div>
                <div><dt>Cập nhật</dt><dd>{when(theme.updated_at)}, {editor}</dd></div>
              </dl>
              {colors.length ? <div className="st-palette" role="img" aria-label="Bảng màu">{colors.map((color, index) => <i key={index} style={{ background: color }} title={color} />)}</div> : null}
              {outranked ? <p className="st-warn">Đang bị chủ đề có độ ưu tiên cao hơn che.</p> : null}
              {clash ? <p className="st-warn" data-tone="danger">Trùng lịch với: {clash.join(", ")}</p> : null}
            </div>

            <div className="st-item-actions">
              {theme.activation === "manual" && theme.published && !theme.paused
                ? <RowAction theme={theme} action={theme.manual_active ? "deactivate" : "activate"} label={theme.manual_active ? "Tắt" : "Kích hoạt"} className="ui-btn ui-btn-sm" /> : null}
              <Link className="ui-btn ui-btn-sm" href={href}>Sửa</Link>
              <RowMenu label={`Thao tác khác với ${theme.name}`}>
                {theme.published ? <RowAction theme={theme} action={theme.paused ? "resume" : "pause"} label={theme.paused ? "Tiếp tục chạy" : "Tạm dừng"} /> : null}
                <RowAction theme={theme} action="duplicate" label="Nhân bản" />
                <form action={seasonalThemeAction}>
                  <ActionFields theme={theme} action="delete" /><input type="hidden" name="confirm" value="on" />
                  <ConfirmSubmit className="is-danger" danger confirmLabel="Xóa chủ đề"
                    message={`Xóa hẳn chủ đề này? “${theme.name}” và các phiên bản của nó sẽ bị xóa, không khôi phục được.${shown ? " Khách đang thấy chủ đề này." : ""}`}>Xóa</ConfirmSubmit>
                </form>
              </RowMenu>
            </div>
          </li>;
        })}</ul>}
    </section>
  </main>;
}
