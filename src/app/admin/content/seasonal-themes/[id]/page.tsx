import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import Toast from "@/components/ui/toast";
import {
  SEASONAL_THEME_COLUMNS, hasUnpublishedSeasonalChanges, seasonalAssetUrl, seasonalBoxedSectionTypes, seasonalImageKeys, seasonalSectionSlots, seasonalStatus, sectionImageKey,
  type SeasonalImageKey, type SeasonalSection, type SeasonalSectionSlot, type SeasonalThemeRow,
} from "@/lib/seasonal-themes";
import { seasonalThemeAction } from "../actions";
import { messages, successMessages } from "../messages";
import ThemeEditor from "./theme-editor";
import "../../content.css";
import "../seasonal-themes.css";

export const metadata = { title: "Sửa chủ đề theo mùa | Quản trị" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

export default async function SeasonalThemeEditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [{ id }, { message }] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const [{ data, error }, { data: versions }, { data: sectionRows }] = await Promise.all([
    supabase.from("seasonal_themes").select(SEASONAL_THEME_COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("seasonal_theme_versions").select("revision, published_at").eq("theme_id", id).order("revision", { ascending: false }).limit(20),
    supabase.from("homepage_sections").select("code, title, section_type, is_active")
      .in("section_type", [...seasonalBoxedSectionTypes]).order("sort_order"),
  ]);
  if (error) throw new Error("Không tải được chủ đề.");
  if (!data) notFound();
  const theme = data as SeasonalThemeRow;
  const status = seasonalStatus(theme);
  const imageUrls = Object.fromEntries(seasonalImageKeys.map((key) => [key, seasonalAssetUrl(theme.draft.images?.[key])])) as Record<SeasonalImageKey, string | null>;
  const sections: SeasonalSection[] = (sectionRows ?? []).map((row) => ({ code: row.code, title: row.title, type: row.section_type, active: row.is_active }));
  // Keyed by form key: box-<code>, cornerl-<code>, cornerr-<code>.
  const sectionUrls = Object.fromEntries(sections.flatMap((section) => (Object.keys(seasonalSectionSlots) as SeasonalSectionSlot[]).map((slot) =>
    [sectionImageKey(section.code, slot), seasonalAssetUrl(theme.draft[seasonalSectionSlots[slot]]?.[section.code])])));
  const notice = message ? messages[message] : undefined;

  return <main className="admin-content content-page st-page">
    <header className="content-heading">
      <div>
        <p className="dashboard-kicker"><Link href="/admin/content/seasonal-themes">CHỦ ĐỀ THEO MÙA</Link> / SỬA</p>
        <h1 className="admin-page-title">{theme.name}</h1>
        <p>
          <span className="content-badge" data-state={status.tone === "on" ? undefined : status.tone}>{status.label}</span>{" "}
          {theme.revision ? `Phiên bản ${theme.revision}, xuất bản ${dateFormat.format(new Date(theme.published_at!))}.` : "Chưa xuất bản lần nào."}
          {theme.published && hasUnpublishedSeasonalChanges(theme) ? " Bản nháp có thay đổi chưa xuất bản." : ""}
        </p>
      </div>
    </header>
    <Toast message={notice} variant={message && successMessages.includes(message) ? "success" : "error"} />

    <ThemeEditor key={theme.updated_at} theme={theme} imageUrls={imageUrls} sections={sections} sectionUrls={sectionUrls} />

    <section className="content-card st-versions" aria-labelledby="st-versions-title">
      <h2 id="st-versions-title">Phiên bản đã xuất bản</h2>
      {versions?.length ? <ul>{versions.map((version) => <li key={version.revision}>
        <span>Phiên bản {version.revision}<small>{dateFormat.format(new Date(version.published_at))}</small></span>
        {version.revision === theme.revision ? <span className="content-badge">Đang dùng</span> : <form action={seasonalThemeAction}>
          <input type="hidden" name="id" value={theme.id} /><input type="hidden" name="label" value={theme.name} />
          <input type="hidden" name="action" value="restore" /><input type="hidden" name="revision" value={version.revision} />
          <input type="hidden" name="from" value="editor" />
          <button type="submit" className="content-secondary st-small">Đưa vào bản nháp</button>
        </form>}
      </li>)}</ul> : <p className="content-empty">Chưa có phiên bản nào. Bấm Xuất bản để tạo phiên bản đầu tiên.</p>}
      <small className="content-meta">Khôi phục chỉ thay bản nháp; bấm Xuất bản để khách thấy lại phiên bản đó.</small>
    </section>
  </main>;
}
