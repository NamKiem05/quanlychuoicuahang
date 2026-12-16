import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import {
  dataSources, layoutTypes, rankingColumns, sectionColumns, sectionState, sectionTypes, viewAllLabel, weightFields,
  type HomeSection, type RankingSettings,
} from "@/lib/mobile-home";
import { createSection, duplicateSection, moveSection, saveRanking, setSectionState } from "./actions";
import { messages, successMessages } from "./messages";
import "../content.css";
import "./mobile-home.css";

export const metadata = { title: "Trang chủ app khách hàng | Quản trị" };

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

export default async function MobileHomePage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const [sectionsResult, rankingResult, itemsResult] = await Promise.all([
    supabase.from("homepage_sections").select(sectionColumns).order("sort_order").order("code"),
    supabase.from("recommendation_settings").select(rankingColumns).eq("id", true).maybeSingle(),
    supabase.from("homepage_section_items").select("section_id"),
  ]);
  const sections = (sectionsResult.data ?? []) as HomeSection[];
  const ranking = rankingResult.data as RankingSettings | null;
  const itemCounts = new Map<string, number>();
  for (const row of (itemsResult.data ?? []) as { section_id: string }[]) itemCounts.set(row.section_id, (itemCounts.get(row.section_id) ?? 0) + 1);
  const live = sections.filter((section) => sectionState(section).state === "on").length;
  const message = query.message ? messages[query.message] : undefined;

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="mobile" /></span>
      <div><div className="dashboard-kicker">QUẢN LÝ NỘI DUNG</div><h1 className="admin-page-title">Trang chủ app khách hàng</h1>
        <p>Các mục trên trang chủ GrowDesk Mobile, theo thứ tự hiển thị. Server lọc từng mục theo lịch, khu vực, đối tượng và dữ liệu rồi mới gửi cho app; mục trống được ẩn khi bật &ldquo;Ẩn khi không có dữ liệu&rdquo;. App nhận thay đổi trong khoảng 1 phút, không cần cập nhật app.</p></div>
      <Link className="content-secondary" href="/admin/content/mobile-home/preview">Xem trước ↗</Link>
    </header>
    {message && <p className={successMessages.includes(query.message ?? "") ? "content-success" : "admin-error"} role="status">{message}</p>}
    {sectionsResult.error && <p className="admin-error" role="alert">Không tải được cấu hình. Cần chạy migration 202612170001_dynamic_homepage.sql và 202612170005_homepage_admin.sql.</p>}

    {!sectionsResult.error && <div className="content-workspace">
      <section className="content-card" aria-labelledby="sections-title">
        <div className="content-card-heading"><h2 id="sections-title">Các mục</h2><span>{live}/{sections.length} đang hiện</span></div>
        {sections.length ? <ol className="mh-list">{sections.map((section, index) => {
          const state = sectionState(section);
          const type = sectionTypes[section.section_type];
          return <li key={section.id} id={`section-${section.id}`} className="mh-row" data-state={state.state}>
            <div className="content-faq-order">
              <span>{index + 1}</span>
              <form action={moveSection}><input type="hidden" name="id" value={section.id} /><input type="hidden" name="direction" value="up" />
                <button type="submit" disabled={index === 0} aria-label={`Đưa "${section.title}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
              <form action={moveSection}><input type="hidden" name="id" value={section.id} /><input type="hidden" name="direction" value="down" />
                <button type="submit" disabled={index === sections.length - 1} aria-label={`Đưa "${section.title}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
            </div>
            <div className="mh-body">
              <div className="content-faq-title">
                <h3><Link href={`/admin/content/mobile-home/${section.id}`}>{section.title}</Link></h3>
                <span className="content-badge" data-state={state.state === "draft" ? "wait" : state.state}>{state.text}</span>
              </div>
              <p className="mh-meta">
                <code>{section.code}</code> · {type?.label ?? section.section_type} · {dataSources[section.data_source]} · {layoutTypes[section.layout_type]} · tối đa {section.item_limit}
                {type?.items ? ` · ${itemCounts.get(section.id) ?? 0} chọn tay` : ""}
              </p>
              <p className="mh-meta">
                {section.start_at || section.end_at ? `Lịch: ${section.start_at ? dateFormat.format(new Date(section.start_at)) : "ngay"} → ${section.end_at ? dateFormat.format(new Date(section.end_at)) : "không hạn"}` : "Lịch: luôn hiện"}
                {section.province_codes?.length ? ` · ${section.province_codes.length} tỉnh/thành` : ""}
                {section.requires_login ? " · cần đăng nhập" : ""}
                {section.show_view_all ? ` · Xem tất cả: ${viewAllLabel(section.settings.view_all)}` : ""}
              </p>
              <div className="mh-actions">
                <Link className="mh-link" href={`/admin/content/mobile-home/${section.id}`}>Sửa</Link>
                <form action={setSectionState}><input type="hidden" name="id" value={section.id} />
                  <input type="hidden" name="change" value={section.status === "draft" ? "publish" : "draft"} />
                  <button type="submit" className="mh-link">{section.status === "draft" ? "Xuất bản" : "Chuyển về nháp"}</button></form>
                <form action={setSectionState}><input type="hidden" name="id" value={section.id} />
                  <input type="hidden" name="change" value={section.is_active ? "off" : "on"} />
                  <button type="submit" className="mh-link">{section.is_active ? "Tắt" : "Bật"}</button></form>
                <form action={duplicateSection}><input type="hidden" name="id" value={section.id} /><button type="submit" className="mh-link">Nhân bản</button></form>
              </div>
            </div>
          </li>;
        })}</ol> : <p className="content-empty">Chưa có mục nào. App sẽ dùng trang chủ dựng sẵn.</p>}
      </section>

      <aside className="mh-side">
        <section className="content-card content-side" aria-labelledby="add-title">
          <h2 id="add-title">Thêm mục</h2>
          <p>Mục mới là bản nháp ở cuối danh sách; khách chưa thấy cho tới khi bạn xuất bản.</p>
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
          <p>Dùng cho Món nổi bật, Dành riêng cho bạn và các danh sách món tự động. Mỗi chỉ số được chuẩn hóa về 0–1 trước khi nhân trọng số. Tổng phải đúng 100%.</p>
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
            <small className="content-meta">Lưu lần cuối {dateFormat.format(new Date(ranking.updated_at))}. Thống kê bán, xem, yêu thích được tính lại mỗi 15 phút.</small>
          </form> : <p className="content-empty">Không tải được trọng số.</p>}
        </section>
      </aside>
    </div>}
  </main>;
}
