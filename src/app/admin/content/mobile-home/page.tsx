import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import {
  dataSources, hasUnpublishedChanges, layoutTypes, rankingColumns, sectionColumns, sectionState, sectionTypes, viewAllLabel, weightFields,
  type HomeSection, type HomepageConfig, type HomepageVersion, type RankingSettings,
} from "@/lib/mobile-home";
import { createSection, publishHomepage, saveRanking } from "./actions";
import { messages, successMessages } from "./messages";
import SectionList, { type SectionRow } from "./section-list";
import "../content.css";
import "./mobile-home.css";

export const metadata = { title: "Trang chủ app khách hàng | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const when = (value: string | null | undefined) => value ? dateFormat.format(new Date(value)) : "—";

function rowOf(section: HomeSection, picked: number): SectionRow {
  const state = sectionState(section);
  const type = sectionTypes[section.section_type];
  const chips: SectionRow["chips"] = [
    { text: dataSources[section.data_source] }, { text: layoutTypes[section.layout_type] }, { text: `Tối đa ${section.item_limit}` },
  ];
  if (type?.items) chips.push({ text: `${picked} ${type.items === "promotion" ? "chiến dịch" : "chọn tay"}`, tone: "blue" });
  const scheduled = Boolean(section.start_at || section.end_at);
  chips.push({ text: scheduled ? `${section.start_at ? when(section.start_at) : "Ngay"} → ${section.end_at ? when(section.end_at) : "không hạn"}` : "Luôn hiện", tone: scheduled ? "amber" : undefined, icon: "calendar" });
  if (section.province_codes?.length) chips.push({ text: `${section.province_codes.length} tỉnh/thành` });
  if (section.requires_login) chips.push({ text: "Cần đăng nhập", icon: "lock" });
  if (section.show_view_all) chips.push({ text: `Xem tất cả: ${viewAllLabel(section.settings.view_all)}` });
  return {
    id: section.id, title: section.title, code: section.code, typeLabel: type?.label ?? section.section_type, kind: type?.kind ?? "store",
    state: state.state, stateText: state.text, isActive: section.is_active, isDraft: section.status === "draft", chips,
  };
}

export default async function MobileHomePage({ searchParams }: { searchParams: Promise<{ message?: string; detail?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const [sectionsResult, rankingResult, itemsResult, configResult, versionsResult] = await Promise.all([
    supabase.from("homepage_sections").select(sectionColumns).order("sort_order").order("code"),
    supabase.from("recommendation_settings").select(rankingColumns).eq("id", true).maybeSingle(),
    supabase.from("homepage_section_items").select("section_id, item_type, is_active"),
    supabase.from("homepage_config").select("draft_changed_at, published_version_id, published_at").eq("id", true).maybeSingle(),
    supabase.rpc("admin_homepage_versions", { p_limit: 1 }),
  ]);
  const sections = (sectionsResult.data ?? []) as HomeSection[];
  const ranking = rankingResult.data as RankingSettings | null;
  const items = (itemsResult.data ?? []) as { section_id: string; item_type: string; is_active: boolean }[];
  const config = configResult.data as HomepageConfig | null;
  const current = ((versionsResult.data ?? []) as HomepageVersion[]).find((version) => version.status === "published");
  const pending = hasUnpublishedChanges(config);

  const itemCounts = new Map<string, number>();
  for (const row of items) itemCounts.set(row.section_id, (itemCounts.get(row.section_id) ?? 0) + 1);
  const bannerSections = new Set(sections.filter((section) => section.section_type === "banners").map((section) => section.id));
  const banners = items.filter((row) => row.item_type === "banner" && bannerSections.has(row.section_id));
  const rows = sections.map((section) => rowOf(section, itemCounts.get(section.id) ?? 0));
  const live = rows.filter((row) => row.state === "on").length;
  const held = rows.filter((row) => row.state === "draft").length;
  const message = query.message === "settings" ? query.detail : query.message ? messages[query.message] : undefined;

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="mobile" /></span>
      <div><div className="dashboard-kicker">QUẢN LÝ NỘI DUNG</div><h1 className="admin-page-title">Trang chủ app khách hàng</h1>
        <p>Sửa bản nháp, xem trước rồi xuất bản. App khách hàng chỉ đọc phiên bản đang xuất bản và nhận thay đổi trong khoảng 1 phút.</p></div>
      <nav className="mh-head-actions" aria-label="Công cụ trang chủ app">
        <Link className="mh-head-link" href="/admin/content/search-keywords">Từ khóa tìm kiếm</Link>
        <Link className="mh-head-link" href="/admin/content/flash-sale">Flash Sale</Link>
        <span className="mh-head-sep" aria-hidden="true" />
        <Link className="content-secondary mh-preview-link" href="/admin/content/mobile-home/versions"><SidebarIcon name="history" />Lịch sử</Link>
        <Link className="content-secondary mh-preview-link" href="/admin/content/mobile-home/preview"><SidebarIcon name="mobile" />Xem trước App</Link>
      </nav>
    </header>
    {message && <Toast message={message} variant={successMessages.includes(query.message ?? "") ? "success" : "error"} />}
    {(sectionsResult.error || configResult.error) && <p className="admin-error" role="alert">Không tải được cấu hình. Cần chạy migration 202612170001 … 202612170007 (trang chủ app).</p>}

    {!sectionsResult.error && <>
      <section className="mh-overview" aria-label="Tổng quan">
        <div className="mh-publish" id="publish" data-pending={pending || undefined}>
          <div className="mh-publish-state">
            <span className="mh-dot" aria-hidden="true" />
            <div>
              <b>{pending ? "Có thay đổi chưa xuất bản" : "Bản nháp trùng với bản đang xuất bản"}</b>
              <small>Nháp sửa lần cuối {when(config?.draft_changed_at)}</small>
            </div>
          </div>
          <div className="mh-publish-live">
            <small>Đang xuất bản</small>
            <b>{current ? `Phiên bản ${current.version_no}` : "Chưa có"}</b>
            <small>{current ? `${when(current.published_at)}${current.published_by_name ? ` · ${current.published_by_name}` : ""}` : "App dùng trang chủ dựng sẵn"}</small>
          </div>
          <div className="mh-publish-actions">
            <a className="content-secondary" href="#sections">Chỉnh sửa trang chủ</a>
            <details className="mh-publish-dialog">
              <summary className="content-primary"><SidebarIcon name="megaphone" />Xuất bản</summary>
              <form action={publishHomepage} className="content-form">
                <input type="hidden" name="expected_change" value={config?.draft_changed_at ?? ""} />
                <p>Khách sẽ thấy đúng bản nháp hiện tại: {live} mục đang hiện{held ? `, ${held} mục nháp được giữ lại` : ""}. Phiên bản đang xuất bản chuyển vào lưu trữ và có thể khôi phục.</p>
                <label>Ghi chú phiên bản<input name="note" maxLength={200} placeholder="Ví dụ: Banner Tết, thêm Khuyến mãi hôm nay" /></label>
                <label className="content-check"><input type="checkbox" name="confirm_publish" value="yes" required /> Tôi đã xem trước và muốn xuất bản</label>
                <div className="mh-dialog-actions">
                  <Link className="content-secondary" href="/admin/content/mobile-home/preview">Xem trước</Link>
                  <button type="submit" className="content-primary">Xác nhận xuất bản</button>
                </div>
              </form>
            </details>
          </div>
        </div>
        <ul className="mh-stats" aria-label="Số liệu">
          <li><b>{banners.filter((row) => row.is_active).length}</b>Banner<small>{banners.length} tất cả</small></li>
          <li><b>{sections.length}</b>Khu vực nội dung<small>{held} nháp</small></li>
          <li data-state="on"><b>{live}</b>Đang hoạt động<small>trong bản nháp</small></li>
          <li data-state={pending ? "wait" : undefined}><b>{current?.version_no ?? 0}</b>Phiên bản<small>{pending ? "có thay đổi mới" : "đã cập nhật"}</small></li>
        </ul>
      </section>

      <div className="content-workspace">
        <section className="content-card" id="sections" aria-labelledby="sections-title">
          <div className="content-card-heading"><h2 id="sections-title">Bố cục trang chủ</h2><span>Kéo ⠿ hoặc bấm ↑ ↓ để đổi thứ tự</span></div>
          {sections.length ? <SectionList rows={rows} /> : <p className="mh-empty">Chưa có mục nào. App sẽ dùng trang chủ dựng sẵn.</p>}
        </section>

        <aside className="mh-side">
          <section className="content-card content-side" aria-labelledby="add-title">
            <h2 id="add-title">Thêm mục</h2>
            <p>Mục mới ở cuối danh sách, dạng nháp: không được xuất bản cho tới khi bạn bấm &ldquo;Sẵn sàng&rdquo;.</p>
            <form className="content-form" action={createSection}>
              <label>Loại mục<select name="section_type" required defaultValue="featured_products">
                {Object.entries(sectionTypes).map(([value, type]) => <option key={value} value={value}>{type.label}</option>)}
              </select></label>
              <label>Tiêu đề<input name="title" required maxLength={80} placeholder="Ví dụ: Ưu đãi cuối tuần" /></label>
              <button type="submit" className="content-primary">Thêm mục</button>
            </form>
          </section>

          <section className="content-card content-side" id="ranking" aria-labelledby="ranking-title">
            <h2 id="ranking-title">Trọng số xếp hạng</h2>
            <p>Dùng cho Món nổi bật, Dành riêng cho bạn và các danh sách món tự động. Áp dụng ngay, không cần xuất bản. Tổng phải đúng 100%.</p>
            {ranking ? <form className="content-form" action={saveRanking}>
              <div className="mh-weights">{weightFields.map(([field, label]) =>
                <label key={field}>{label}<span className="mh-unit"><input name={field} type="number" min={0} max={100} step={0.1} required defaultValue={Math.round(Number(ranking[field]) * 1000) / 10} />%</span></label>)}</div>
              <div className="content-pair">
                <label>Món tối đa mỗi quán<input name="per_store_cap" type="number" min={1} max={10} required defaultValue={ranking.per_store_cap} /></label>
                <label>Bán kính mặc định (km)<input name="default_radius_km" type="number" min={0.5} max={50} step={0.5} required defaultValue={ranking.default_radius_m / 1000} /></label>
              </div>
              <div className="content-pair">
                <label>Quán mới trong (ngày)<input name="new_store_days" type="number" min={1} max={365} required defaultValue={ranking.new_store_days} /></label>
                <label>Quán đã xem tối đa<input name="recent_store_limit" type="number" min={1} max={50} required defaultValue={ranking.recent_store_limit} /></label>
              </div>
              <button type="submit" className="content-primary">Lưu trọng số</button>
              <small className="content-meta">Lưu lần cuối {when(ranking.updated_at)}. Thống kê bán, xem, yêu thích được tính lại mỗi 15 phút.</small>
            </form> : <p className="mh-empty">Không tải được trọng số.</p>}
          </section>
        </aside>
      </div>
    </>}
  </main>;
}
