import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { layoutTypes, type LayoutType } from "@/lib/mobile-home";
import "../../content.css";
import "../mobile-home.css";

export const metadata = { title: "Xem trước trang chủ app | Quản trị" };

const places = {
  hanoi: { label: "Hà Nội (Hoàn Kiếm)", lat: 21.0278, lng: 105.8342 },
  taymo: { label: "Hà Nội (Tây Mỗ)", lat: 21.0047, lng: 105.7466 },
  hcm: { label: "TP. Hồ Chí Minh (Quận 1)", lat: 10.7769, lng: 106.7009 },
  none: { label: "Chưa chọn vị trí", lat: null, lng: null },
} as const;
const reasons: Record<string, string> = { rules: "không áp dụng (lịch, khu vực, đối tượng hoặc cần đăng nhập)", empty: "không đủ dữ liệu nên bị ẩn", error: "lỗi khi lấy dữ liệu nên bị bỏ qua" };
const money = new Intl.NumberFormat("vi-VN");

type Item = Record<string, unknown>;
type PreviewSection = {
  id: string; code: string; title: string; subtitle: string | null; type: string; layout: LayoutType;
  draft: boolean; local: boolean; has_more: boolean; show_view_all: boolean; background_color: string | null; items: Item[];
};

export default async function MobileHomePreviewPage({ searchParams }: { searchParams: Promise<{ place?: string; source?: string; as?: string; device?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const placeKey = (Object.hasOwn(places, query.place ?? "") ? query.place : "taymo") as keyof typeof places;
  const place = places[placeKey];
  const source = query.source === "published" ? "published" : "draft";
  const asGuest = query.as !== "me";
  const device = query.device === "android" ? "android" : "iphone";
  const { data, error } = await supabase.rpc("admin_preview_mobile_homepage", {
    p_lat: place.lat, p_lng: place.lng, p_province_code: null, p_source: source, p_as_guest: asGuest,
  });
  const result = (data ?? {}) as { sections?: PreviewSection[]; skipped?: { code: string; reason: string }[] };
  const sections = result.sections ?? [];

  // Store names for store items and for the store line of dishes.
  const storeIds = [...new Set(sections.flatMap((section) => section.items.flatMap((item) => typeof item.store_id === "string" ? [item.store_id] : [])))];
  const { data: storeRows } = storeIds.length ? await supabase.from("stores").select("id, name").in("id", storeIds) : { data: [] };
  const storeName = new Map((storeRows ?? []).map((row) => [row.id as string, row.name as string]));

  function label(section: PreviewSection, item: Item) {
    switch (section.type) {
      case "store": return { title: storeName.get(String(item.store_id)) ?? "Cửa hàng", tag: typeof item.badge === "string" ? item.badge : null, line: [item.open === false ? "Đóng cửa" : "Đang mở", typeof item.distance_m === "number" ? `${(item.distance_m / 1000).toFixed(1).replace(".", ",")} km` : null, item.is_new ? "Mới" : null, item.pinned ? "Chọn tay" : null].filter(Boolean).join(" · ") };
      case "product": return { title: String(item.name ?? ""), line: [storeName.get(String(item.store_id)), `${money.format(Number(item.sale_price_vnd ?? item.variant_price_vnd ?? item.price_vnd ?? 0))} ₫`, item.pinned ? "Chọn tay" : null, typeof item.score === "number" ? `điểm ${item.score}` : null].filter(Boolean).join(" · "), image: typeof item.image_url === "string" ? item.image_url : null };
      case "voucher": return item.source === "growdesk"
        ? { title: String(item.title ?? ""), line: String(item.subtitle ?? ""), tag: "GrowDesk", image: typeof item.image_url === "string" ? item.image_url : null }
        : { title: String(item.code ?? ""), line: String(item.store_name ?? ""), tag: "Của quán" };
      case "content": return { title: String(item.body ?? ""), line: item.button_label ? `[${String(item.button_label)}]` : "", image: typeof item.image_url === "string" ? item.image_url : null };
      case "category":
      case "banner": return { title: String(item.title ?? ""), line: String(item.subtitle ?? ""), image: typeof item.image_url === "string" ? item.image_url : null };
      default: return { title: String(item.title ?? ""), line: "" };
    }
  }

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="eye" /></span>
      <div><div className="dashboard-kicker"><Link href="/admin/content/mobile-home">TRANG CHỦ APP</Link></div><h1 className="admin-page-title">Xem trước</h1>
        <p>Trang chủ như server gửi cho app ở vị trí đã chọn, cùng quy tắc lọc. Bản nháp là những gì khách sẽ thấy sau khi xuất bản. Xem trước không ghi lượt xem hay sự kiện nào.</p></div>
    </header>

    <div className="content-workspace">
      <section className="content-card" aria-label="Màn hình app">
        <form className="mh-preview-form" method="get">
          <label>Vị trí<select name="place" defaultValue={placeKey}>{Object.entries(places).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}</select></label>
          <label>Xem như<select name="as" defaultValue={asGuest ? "guest" : "me"}><option value="guest">Khách chưa đăng nhập</option><option value="me">Tài khoản của tôi</option></select></label>
          <label>Phiên bản<select name="source" defaultValue={source}><option value="draft">Bản nháp (sắp xuất bản)</option><option value="published">Đang xuất bản (khách đang thấy)</option></select></label>
          <label>Thiết bị<select name="device" defaultValue={device}><option value="iphone">iPhone</option><option value="android">Android</option></select></label>
          <button type="submit" className="content-primary">Xem</button>
        </form>
        {error ? <p className="admin-error" role="alert">Không tải được bản xem trước. Cần chạy migration 202612170006_homepage_cms.sql.</p>
          : <div className="mh-device" data-device={device}><div className="mh-device-screen">
            <div className="mh-device-status"><span>9:41</span>{device === "iphone" ? <i className="mh-device-island" /> : <i className="mh-device-camera" />}<span>●●● ▮</span></div>
            <div className="mh-app-head">
              <div><small>Giao đến</small><b>{place.lat === null ? "Chọn địa chỉ giao hàng" : place.label} ▾</b></div>
              <span className="mh-app-bell"><SidebarIcon name="bell" /></span>
            </div>
            <div className="mh-app-search"><SidebarIcon name="search" />Tìm món ăn, sản phẩm hoặc cửa hàng…</div>
            <div className="mh-phone">{sections.length ? sections.map((section) => <div key={section.id} className="mh-phone-section" style={section.background_color ? { background: section.background_color } : undefined}>
            <div className="mh-phone-head">
              <b>{section.title}</b>
              {section.draft && <span className="content-badge" data-state="wait">Nháp</span>}
              {section.show_view_all && <span className="mh-phone-more">Xem tất cả ›</span>}
            </div>
            {section.subtitle && <small>{section.subtitle}</small>}
            <small className="mh-phone-layout">{layoutTypes[section.layout] ?? section.layout} · {section.items.length} mục{section.has_more ? ", còn nữa" : ""}</small>
            {section.local ? <p className="mh-phone-local">Khách chưa đăng nhập: app lấy dữ liệu trên máy.</p>
              : <div className="mh-phone-items" data-layout={section.layout}>{section.items.slice(0, 12).map((item, index) => {
                const shown = label(section, item);
                return <div key={index} className="mh-phone-item">
                  {"image" in shown && shown.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- ảnh từ nhiều nguồn ngoài, chỉ để xem trước
                    <img src={shown.image} alt="" loading="lazy" />
                  ) : null}
                  {"tag" in shown && shown.tag ? <em>{shown.tag}</em> : null}
                  <b>{shown.title}</b>{shown.line && <span>{shown.line}</span>}
                </div>;
              })}</div>}
          </div>) : <p className="content-empty">Không có mục nào được hiện. App sẽ dùng trang chủ dựng sẵn.</p>}</div>
            <nav className="mh-app-tabs" aria-hidden="true">{["Trang chủ", "Yêu thích", "Giỏ hàng", "Đơn hàng", "Tài khoản"].map((tab, index) => <span key={tab} data-on={index === 0 || undefined}>{tab}</span>)}</nav>
          </div></div>}
      </section>

      <aside className="content-card content-side" aria-labelledby="skipped-title">
        <h2 id="skipped-title">Mục không hiện</h2>
        <p>Mục đang bật nhưng không có trong bản xem trước này, và lý do.</p>
        {result.skipped?.length ? <ul className="mh-skipped">{result.skipped.map((item) => <li key={item.code}><code>{item.code}</code>: {reasons[item.reason] ?? item.reason}</li>)}</ul>
          : <p className="content-empty">Không có.</p>}
        <div className="content-tip"><b>Mục tắt và bản nháp</b><p>Mục đang tắt không có trong danh sách này. Ở bản nháp, mục đánh dấu &ldquo;Nháp&rdquo; vẫn hiện để xem, nhưng sẽ bị giữ lại khi xuất bản.</p></div>
      </aside>
    </div>
  </main>;
}
