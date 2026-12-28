import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import {
  dataSources, hasUnpublishedChanges, layoutTypes, rankingColumns, sectionColumns, sectionState, sectionTypes, viewAllLabel, weightFields,
  type HomeSection, type HomepageConfig, type HomepageVersion, type RankingSettings,
} from "@/lib/mobile-home";
import { createSection, publishHomepage, saveRanking } from "./actions";
import { messages, successMessages } from "./messages";
import SectionList, { type SectionRow } from "./section-list";
import FormDialog from "../../form-dialog";
import "../../admin-list.css";
import "./mobile-home.css";

export const metadata = { title: "Trang chủ app khách hàng | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const when = (value: string | null | undefined) => value ? dateFormat.format(new Date(value)) : "chưa có";

function rowOf(section: HomeSection, picked: number): SectionRow {
  const type = sectionTypes[section.section_type];
  const facts = [dataSources[section.data_source], layoutTypes[section.layout_type], `tối đa ${section.item_limit} mục`];
  if (type?.items) facts.push(`${picked} ${type.items === "promotion" ? "chiến dịch" : "chọn tay"}`);
  if (section.show_view_all) facts.push(`Xem tất cả mở ${viewAllLabel(section.settings.view_all)}`);
  const limits = [];
  if (section.start_at || section.end_at) limits.push(`Hiện từ ${section.start_at ? when(section.start_at) : "khi xuất bản"}${section.end_at ? ` đến ${when(section.end_at)}` : ", không hạn"}`);
  if (section.province_codes?.length) limits.push(`chỉ ${section.province_codes.length} tỉnh/thành`);
  if (section.requires_login) limits.push("cần đăng nhập");
  const limited = limits.join(", ");
  return {
    id: section.id, title: section.title, code: section.code, typeLabel: type?.label ?? section.section_type, kind: type?.kind ?? "store",
    state: sectionState(section), isActive: section.is_active, isDraft: section.status === "draft",
    facts: facts.join(", "), limits: limited.charAt(0).toUpperCase() + limited.slice(1),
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
  const live = rows.filter((row) => row.state.state === "on").length;
  const held = rows.filter((row) => row.state.state === "draft").length;
  const message = query.message === "settings" ? query.detail : query.message ? messages[query.message] : undefined;

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Trang chủ app khách hàng</h1>
        <p className="ui-page-meta">Sửa bản nháp, xem trước rồi xuất bản. App chỉ đọc phiên bản đang xuất bản và nhận thay đổi trong khoảng 1 phút.</p>
      </div>
      <div className="ui-page-actions">
        <Link className="ui-btn" href="/admin/content/mobile-home/versions"><SidebarIcon name="history" />Lịch sử</Link>
        <Link className="ui-btn" href="/admin/content/mobile-home/preview"><SidebarIcon name="mobile" />Xem trước</Link>
        {!sectionsResult.error && <FormDialog trigger="Xuất bản" triggerClassName="ui-btn ui-btn-primary" title="Xuất bản trang chủ app?"
          note="Phiên bản đang xuất bản chuyển vào lưu trữ và có thể khôi phục.">
          <form action={publishHomepage}>
            <input type="hidden" name="expected_change" value={config?.draft_changed_at ?? ""} /><input type="hidden" name="confirm_publish" value="yes" />
            <div className="ui-dialog-body al-dialog-form">
              <p>Khách sẽ thấy đúng bản nháp hiện tại: {live} mục đang hiện{held ? `, ${held} mục nháp được giữ lại` : ""}. Hãy xem trước nếu bạn chưa xem.</p>
              <label className="ui-field">Ghi chú phiên bản<input className="ui-input" name="note" maxLength={200} placeholder="Ví dụ: Banner Tết, thêm Khuyến mãi hôm nay" /></label>
            </div>
            <div className="ui-dialog-actions">
              <Link className="ui-btn" href="/admin/content/mobile-home/preview">Xem trước</Link>
              <button type="submit" className="ui-btn ui-btn-primary">Xuất bản</button>
            </div>
          </form>
        </FormDialog>}
      </div>
    </header>
    {message && <Toast message={message} variant={successMessages.includes(query.message ?? "") ? "success" : "error"} />}
    {(sectionsResult.error || configResult.error) && <p className="ui-alert ui-alert-danger" role="alert">Không tải được cấu hình. Cần chạy migration 202612170001 đến 202612170007 (trang chủ app).</p>}

    {!sectionsResult.error && <>
      <section className="ui-stats" id="publish" aria-label="Tổng quan">
        <StatCard label="Bản nháp" value={pending ? "Có thay đổi" : "Đã xuất bản hết"} tone={pending ? "warning" : undefined} note={`Sửa lần cuối ${when(config?.draft_changed_at)}`} />
        <StatCard label="Khách đang thấy" value={current ? `Phiên bản ${current.version_no}` : "Chưa có"}
          note={current ? `${when(current.published_at)}${current.published_by_name ? `, ${current.published_by_name}` : ""}` : "App dùng trang chủ dựng sẵn"} />
        <StatCard label="Mục đang hiện" value={live} note={`Trong ${sections.length} mục, ${held} mục nháp`} />
        <StatCard label="Banner đang bật" value={banners.filter((row) => row.is_active).length} note={`Trong ${banners.length} banner`} />
      </section>

      <section className="ui-card" id="sections" aria-labelledby="sections-title">
        <header className="ui-card-head">
          <div><h2 id="sections-title">Bố cục trang chủ</h2><p>Kéo tay nắm hoặc bấm mũi tên để đổi thứ tự.</p></div>
          <FormDialog trigger={<><SidebarIcon name="plus" />Thêm mục</>} triggerClassName="ui-btn" title="Thêm mục"
            note="Mục mới ở cuối danh sách, dạng nháp. Khách chưa thấy cho tới khi bạn đánh dấu sẵn sàng và xuất bản.">
            <form action={createSection}>
              <div className="ui-dialog-body al-dialog-form">
                <label className="ui-field">Loại mục<select className="ui-select" name="section_type" required defaultValue="featured_products">
                  {Object.entries(sectionTypes).map(([value, type]) => <option key={value} value={value}>{type.label}</option>)}
                </select></label>
                <label className="ui-field"><span className="ui-required">Tiêu đề</span><input className="ui-input" name="title" required maxLength={80} placeholder="Ví dụ: Ưu đãi cuối tuần" /></label>
              </div>
              <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Thêm mục</button></div>
            </form>
          </FormDialog>
        </header>
        {sections.length ? <SectionList rows={rows} /> : <div className="ui-empty"><b>Chưa có mục nào</b><p>App sẽ dùng trang chủ dựng sẵn.</p></div>}
      </section>

      <section className="ui-card" id="ranking" aria-labelledby="ranking-title">
        <header className="ui-card-head"><div><h2 id="ranking-title">Trọng số xếp hạng</h2>
          <p>Dùng cho Món nổi bật, Dành riêng cho bạn và các danh sách món tự động. Áp dụng ngay, không cần xuất bản. Tổng phải đúng 100%.</p></div></header>
        {ranking ? <form className="mh-ranking" action={saveRanking}>
          <div className="ui-form-grid al-form-3">{weightFields.map(([field, label]) =>
            <label key={field} className="ui-field">{label}<span className="ui-group" data-align="end"><input name={field} type="number" min={0} max={100} step={0.1} required defaultValue={Math.round(Number(ranking[field]) * 1000) / 10} /><span>%</span></span></label>)}</div>
          <div className="ui-form-grid mh-limits-grid">
            <label className="ui-field">Món tối đa mỗi quán<input className="ui-input" name="per_store_cap" type="number" min={1} max={10} required defaultValue={ranking.per_store_cap} /></label>
            <label className="ui-field">Bán kính mặc định (km)<input className="ui-input" name="default_radius_km" type="number" min={0.5} max={50} step={0.5} required defaultValue={ranking.default_radius_m / 1000} /></label>
            <label className="ui-field">Quán mới trong (ngày)<input className="ui-input" name="new_store_days" type="number" min={1} max={365} required defaultValue={ranking.new_store_days} /></label>
            <label className="ui-field">Quán đã xem tối đa<input className="ui-input" name="recent_store_limit" type="number" min={1} max={50} required defaultValue={ranking.recent_store_limit} /></label>
          </div>
          <div className="mh-ranking-foot"><button type="submit" className="ui-btn">Lưu trọng số</button>
            <p className="ui-note">Lưu lần cuối {when(ranking.updated_at)}. Thống kê bán, xem, yêu thích được tính lại mỗi 15 phút.</p></div>
        </form> : <p className="ui-alert ui-alert-danger" role="alert">Không tải được trọng số.</p>}
      </section>
    </>}
  </main>;
}
