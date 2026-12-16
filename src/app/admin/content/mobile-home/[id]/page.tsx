import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { vietnamProvinces } from "@/lib/vietnam-provinces";
import {
  appRoutes, audiences, categoryIcons, dataSources, inputTime, itemColumns, layoutsFor, layoutTypes, sectionColumns,
  sectionState, sectionTypes, sourcesFor, specialPart, specialSettings, targetTypes,
  type HomeSection, type HomeSectionItem,
} from "@/lib/mobile-home";
import { changeItem, deleteSection, saveItem, saveSection } from "../actions";
import { messages, successMessages } from "../messages";
import "../../content.css";
import "../mobile-home.css";

export const metadata = { title: "Sửa mục trang chủ app | Quản trị" };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = new Intl.NumberFormat("vi-VN");

type Search = { message?: string; detail?: string; q?: string };

function viewAllValue(value: unknown) {
  const view = value as { type?: string; value?: string } | undefined;
  if (!view?.type) return "";
  return view.type === "section" ? "section" : `${view.type}:${view.value}`;
}

/** Banner or category fields, for adding one or editing it. */
function ItemFields({ kind, item }: { kind: "banner" | "category"; item?: HomeSectionItem }) {
  return <>
    <label>Tiêu đề<input name="title" required maxLength={80} defaultValue={item?.title ?? ""} placeholder={kind === "banner" ? "Giảm 30% cuối tuần" : "Đồ ăn"} /></label>
    {kind === "banner" ? <>
      <label>Ảnh (https://)<input name="image_url" required maxLength={1000} defaultValue={item?.image_url ?? ""} placeholder="https://…/banner.jpg" /><small>Ảnh ngang tỉ lệ khoảng 2:1.</small></label>
      <div className="content-pair">
        <label>Dòng phụ<input name="subtitle" maxLength={160} defaultValue={item?.subtitle ?? ""} /></label>
        <label>Nhãn nhỏ<input name="tag" maxLength={30} defaultValue={item?.tag ?? ""} placeholder="Hôm nay" /></label>
      </div>
    </> : <div className="content-pair">
      <label>Biểu tượng<select name="icon" defaultValue={item?.icon ?? "food"}>{Object.entries(categoryIcons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Màu biểu tượng / nền<span className="mh-unit"><input name="tint" maxLength={7} defaultValue={item?.tint ?? ""} placeholder="#2563EB" /><input name="soft" maxLength={7} defaultValue={item?.soft ?? ""} placeholder="#E8F0FE" /></span></label>
    </div>}
    <div className="content-pair">
      <label>Bấm vào thì<select name="target_type" defaultValue={item?.target_type ?? (kind === "category" ? "search" : "")}>
        <option value="">Không làm gì</option>
        {Object.entries(targetTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Đích đến<input name="target_value" maxLength={500} defaultValue={item?.target_value ?? ""} placeholder="food-and-drink, phở, https://…" />
        <small>Cửa hàng: slug của quán. Món: slug-quán/id-món. Tìm kiếm, danh mục: từ khóa (để trống là mở trang tìm kiếm).</small></label>
    </div>
    <div className="content-pair">
      <label>Hiện từ<input type="datetime-local" name="start_at" defaultValue={inputTime(item?.start_at ?? null)} /></label>
      <label>Đến<input type="datetime-local" name="end_at" defaultValue={inputTime(item?.end_at ?? null)} /></label>
    </div>
  </>;
}

export default async function MobileHomeSectionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  await connection();
  const [supabase, { id }, query] = await Promise.all([createClient(), params, searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  if (!uuid.test(id)) notFound();
  const [{ data: row }, { data: itemRows }] = await Promise.all([
    supabase.from("homepage_sections").select(sectionColumns).eq("id", id).maybeSingle(),
    supabase.from("homepage_section_items").select(itemColumns).eq("section_id", id).order("sort_order").order("created_at"),
  ]);
  if (!row) notFound();
  const section = row as HomeSection;
  const items = (itemRows ?? []) as HomeSectionItem[];
  const type = sectionTypes[section.section_type];
  const kind = type?.items ?? null;
  const state = sectionState(section);
  const special = specialPart(section.settings);
  const specialKeys = specialSettings[section.section_type] ?? {};
  const message = query.message === "settings" ? query.detail : query.message ? messages[query.message] : undefined;

  // Names of picked products and stores; and products or stores found by the search box.
  const productIds = items.flatMap((item) => item.product_id ? [item.product_id] : []);
  const storeIds = items.flatMap((item) => item.store_id ? [item.store_id] : []);
  const term = (query.q ?? "").trim().slice(0, 60);
  const [products, stores, found] = await Promise.all([
    productIds.length ? supabase.from("products").select("id, name, price_vnd, status").in("id", productIds) : Promise.resolve({ data: [] }),
    storeIds.length ? supabase.from("stores").select("id, name, slug, status").in("id", storeIds) : Promise.resolve({ data: [] }),
    term && kind === "product"
      ? supabase.from("products").select("id, name, price_vnd, stores!inner(name, slug, status)").eq("status", "active").eq("stores.status", "active").ilike("name", `%${term.replace(/[%_,()]/g, " ")}%`).limit(20)
      : term && kind === "store"
        ? supabase.from("stores").select("id, name, slug").eq("status", "active").ilike("name", `%${term.replace(/[%_,()]/g, " ")}%`).limit(20)
        : Promise.resolve({ data: [] }),
  ]);
  const productName = new Map((products.data ?? []).map((p) => [p.id as string, p as { name: string; price_vnd: number; status: string }]));
  const storeName = new Map((stores.data ?? []).map((s) => [s.id as string, s as { name: string; slug: string; status: string }]));

  return <main className="admin-content content-page">
    <header className="content-heading">
      <span className="content-heading-icon"><SidebarIcon name="mobile" /></span>
      <div><div className="dashboard-kicker"><Link href="/admin/content/mobile-home">TRANG CHỦ APP</Link> · {type?.label ?? section.section_type}</div>
        <h1 className="admin-page-title">{section.title}</h1>
        <p>{type?.note}</p></div>
      <span className="content-badge" data-state={state.state === "draft" ? "wait" : state.state}>{state.text}</span>
    </header>
    {message && <p className={successMessages.includes(query.message ?? "") ? "content-success" : "admin-error"} role="status">{message}</p>}

    <div className="content-workspace">
      <section className="content-card" aria-labelledby="edit-title">
        <h2 id="edit-title">Thông tin mục</h2>
        <form className="content-form mh-form" action={saveSection}>
          <input type="hidden" name="id" value={section.id} />
          <fieldset><legend>Hiển thị</legend>
            <div className="content-pair">
              <label>Tiêu đề<input name="title" required maxLength={80} defaultValue={section.title} /></label>
              <label>Mã mục<input name="code" required pattern="[a-z][a-z0-9_]{1,59}" maxLength={60} defaultValue={section.code} /><small>Chữ thường, số và _; app dùng mã này cho &ldquo;Xem tất cả&rdquo; và thống kê.</small></label>
            </div>
            <label>Dòng phụ<input name="subtitle" maxLength={160} defaultValue={section.subtitle} /></label>
            <label>Mô tả nội bộ<textarea name="description" rows={2} maxLength={500} defaultValue={section.description} /></label>
            <div className="content-pair">
              <label>Kiểu hiển thị<select name="layout_type" defaultValue={section.layout_type}>
                {layoutsFor[type.kind].map((value) => <option key={value} value={value}>{layoutTypes[value]}</option>)}</select></label>
              <label>Nguồn dữ liệu<select name="data_source" defaultValue={section.data_source}>
                {sourcesFor[section.section_type].map((value) => <option key={value} value={value}>{dataSources[value]}</option>)}</select></label>
            </div>
            <div className="content-pair">
              <label>Số mục tối đa<input name="item_limit" type="number" min={1} max={100} required defaultValue={section.item_limit} /></label>
              <label>Số mục tối thiểu để hiện<input name="minimum_items" type="number" min={0} max={100} required defaultValue={section.minimum_items} /></label>
            </div>
            <div className="content-pair">
              <label>Màu nền<span className="mh-unit"><input name="background_color" maxLength={7} defaultValue={section.background_color ?? ""} placeholder="#EEF4FF" /></span></label>
              <label>Màu chữ<span className="mh-unit"><input name="text_color" maxLength={7} defaultValue={section.text_color ?? ""} placeholder="#0F172A" /></span></label>
            </div>
            <label>Biểu tượng (tên lucide, không bắt buộc)<input name="icon" maxLength={40} defaultValue={section.icon ?? ""} placeholder="flame" /></label>
            <label>Chữ khi không có dữ liệu<input name="empty_text" maxLength={160} defaultValue={String(section.settings.empty_text ?? "")} placeholder="Chưa có cửa hàng nào quanh bạn." /><small>Chỉ hiện khi tắt &ldquo;Ẩn khi không có dữ liệu&rdquo;.</small></label>
            <label className="content-check"><input type="checkbox" name="hide_if_empty" defaultChecked={section.hide_if_empty} /> Ẩn khi không có dữ liệu</label>
            <label className="content-check"><input type="checkbox" name="show_view_all" defaultChecked={section.show_view_all} /> Có nút &ldquo;Xem tất cả&rdquo;</label>
            <label>&ldquo;Xem tất cả&rdquo; mở<select name="view_all" defaultValue={viewAllValue(section.settings.view_all)}>
              <option value="">(không có)</option>
              <option value="section">Trang riêng của mục (tải thêm)</option>
              {type.kind === "store" && <><option value="all_stores:near">Danh sách quán · Gần tôi</option><option value="all_stores:rating">Danh sách quán · Đánh giá</option><option value="all_stores:sales">Danh sách quán · Bán chạy</option></>}
              {Object.entries(appRoutes).map(([value, label]) => <option key={value} value={`route:${value}`}>{label}</option>)}
            </select></label>
          </fieldset>

          <fieldset><legend>Ai thấy, khi nào</legend>
            <div className="content-pair">
              <label>Hiện từ<input type="datetime-local" name="start_at" defaultValue={inputTime(section.start_at)} /></label>
              <label>Đến<input type="datetime-local" name="end_at" defaultValue={inputTime(section.end_at)} /></label>
            </div>
            <small className="content-meta">Giờ Việt Nam. Để trống là luôn hiện.</small>
            <label>Đối tượng<select name="audience" defaultValue={section.audience}>
              {Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="content-check"><input type="checkbox" name="requires_login" defaultChecked={section.requires_login} /> Chỉ khách đã đăng nhập</label>
            <label>Khu vực (giữ Ctrl để chọn nhiều; không chọn là toàn quốc)<select name="province_codes" multiple size={6} defaultValue={(section.province_codes ?? []).map(String)}>
              {vietnamProvinces.map((province) => <option key={province.code} value={province.code}>{province.label}</option>)}</select>
              <small>App chưa gửi tỉnh/thành của khách: mục có chọn khu vực chỉ hiện khi app gửi đúng mã tỉnh.</small></label>
          </fieldset>

          <fieldset><legend>Dữ liệu</legend>
            <div className="content-pair">
              <label>Bán kính riêng (km)<input name="radius_km" type="number" min={0.5} max={50} step={0.5} defaultValue={typeof section.settings.radius_m === "number" ? section.settings.radius_m / 1000 : ""} placeholder="Mặc định" /></label>
              <label className="content-check mh-check-low"><input type="checkbox" name="dedupe" defaultChecked={section.settings.dedupe === true} /> Không lặp món đã có ở mục phía trên</label>
            </div>
            {Object.keys(specialKeys).length > 0 && <label>Cài đặt riêng (JSON)<textarea name="special_settings" rows={Object.hasOwn(specialKeys, "slots") ? 12 : 3} className="mh-code" defaultValue={Object.keys(special).length ? JSON.stringify(special, null, 2) : ""} placeholder="{}" />
              <small>{Object.entries(specialKeys).map(([key, help]) => <span key={key} className="mh-key"><code>{key}</code>: {help}</span>)}</small></label>}
          </fieldset>

          <fieldset><legend>Trạng thái</legend>
            <label className="content-check"><input type="checkbox" name="is_active" defaultChecked={section.is_active} /> Bật</label>
            <label className="content-check"><input type="radio" name="status" value="draft" defaultChecked={section.status === "draft"} /> Bản nháp (khách chưa thấy)</label>
            <label className="content-check"><input type="radio" name="status" value="published" defaultChecked={section.status === "published"} /> Xuất bản</label>
          </fieldset>
          <div className="mh-actions"><button type="submit" className="content-primary">Lưu</button>
            <Link className="content-secondary" href={`/admin/content/mobile-home/preview?drafts=1`}>Xem trước có bản nháp</Link></div>
        </form>
      </section>

      <aside className="mh-side">
        {kind && <section className="content-card content-side" id="items" aria-labelledby="items-title">
          <h2 id="items-title">{kind === "product" ? "Món chọn tay" : kind === "store" ? "Cửa hàng chọn tay" : kind === "banner" ? "Banner" : "Danh mục"}</h2>
          <p>{kind === "product" || kind === "store"
            ? section.data_source === "automatic" ? "Nguồn dữ liệu đang là Tự động nên danh sách này chưa dùng. Chọn Thủ công hoặc Kết hợp." : "Hiện trước, theo thứ tự dưới đây; món hết hàng, quán ngừng hoạt động hoặc ngoài bán kính tự ẩn."
            : "Theo thứ tự dưới đây; mục tắt hoặc ngoài lịch không hiện."}</p>
          {items.length ? <ol className="mh-items">{items.map((item, index) => {
            const product = item.product_id ? productName.get(item.product_id) : undefined;
            const store = item.store_id ? storeName.get(item.store_id) : undefined;
            const label = kind === "product" ? product?.name ?? "(món đã xóa)" : kind === "store" ? store?.name ?? "(quán đã xóa)" : item.title;
            return <li key={item.id} data-off={item.is_active ? undefined : "true"}>
              <div className="mh-item-head">
                <b>{index + 1}. {label}</b>
                <span>{kind === "product" && product ? `${money.format(product.price_vnd)} ₫` : kind === "store" && store ? store.slug : item.target_type ? targetTypes[item.target_type].split(" (")[0] : ""}{item.is_active ? "" : " · đang ẩn"}</span>
              </div>
              <div className="mh-actions">
                {(["up", "down"] as const).map((change) => <form key={change} action={changeItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="change" value={change} />
                  <button type="submit" className="mh-link" disabled={change === "up" ? index === 0 : index === items.length - 1}>{change === "up" ? "Lên" : "Xuống"}</button></form>)}
                <form action={changeItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="change" value={item.is_active ? "off" : "on"} />
                  <button type="submit" className="mh-link">{item.is_active ? "Ẩn" : "Hiện"}</button></form>
                <form action={changeItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="change" value="delete" />
                  <button type="submit" className="mh-link mh-danger">Gỡ</button></form>
              </div>
              {(kind === "banner" || kind === "category") && <details className="content-edit"><summary>Sửa</summary>
                <form className="content-form" action={saveItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} />
                  <input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} />
                  <ItemFields kind={kind} item={item} /><button type="submit" className="content-primary">Lưu</button></form></details>}
            </li>;
          })}</ol> : <p className="content-empty">Chưa có.</p>}

          {(kind === "product" || kind === "store") ? <>
            <form className="content-form mh-search" method="get" action="#items">
              <label>Tìm {kind === "product" ? "món" : "cửa hàng"} để thêm<input name="q" defaultValue={term} maxLength={60} placeholder={kind === "product" ? "Tên món" : "Tên quán"} /></label>
              <button type="submit" className="content-secondary">Tìm</button>
            </form>
            {term && (found.data?.length ? <ul className="mh-found">{(found.data as Record<string, unknown>[]).map((hit) => {
              const store = hit.stores as { name: string; slug: string } | undefined;
              return <li key={String(hit.id)}><span><b>{String(hit.name)}</b>{kind === "product" ? ` · ${store?.name ?? ""} · ${money.format(Number(hit.price_vnd))} ₫` : ` · ${String(hit.slug)}`}</span>
                <form action={saveItem}><input type="hidden" name="section_id" value={section.id} />
                  {kind === "product" ? <input type="hidden" name="product_id" value={String(hit.id)} /> : <input type="hidden" name="store_slug" value={String(hit.slug)} />}
                  <button type="submit" className="mh-link">Thêm</button></form></li>;
            })}</ul> : <p className="content-empty">Không tìm thấy &ldquo;{term}&rdquo; trong các {kind === "product" ? "món đang bán" : "quán đang hoạt động"}.</p>)}
          </> : <details className="content-edit" open={!items.length}><summary>Thêm {kind === "banner" ? "banner" : "danh mục"}</summary>
            <form className="content-form" action={saveItem}><input type="hidden" name="section_id" value={section.id} /><ItemFields kind={kind} />
              <button type="submit" className="content-primary">Thêm</button></form></details>}
        </section>}

        <section className="content-card content-side" aria-labelledby="delete-title">
          <h2 id="delete-title">Xóa mục</h2>
          <p>Muốn tạm ẩn thì bỏ chọn &ldquo;Bật&rdquo;. Xóa sẽ xóa luôn danh sách chọn tay của mục.</p>
          <details className="content-delete"><summary>Xóa mục này</summary><form action={deleteSection}><input type="hidden" name="id" value={section.id} />
            <label><input type="checkbox" name="confirm_delete" value="yes" required /> Xóa hẳn mục &ldquo;{section.title}&rdquo;</label>
            <button type="submit">Xác nhận xóa</button></form></details>
          <small className="content-meta">Sửa lần cuối {new Date(section.updated_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</small>
        </section>
      </aside>
    </div>
  </main>;
}
