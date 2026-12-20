import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";
import { vietnamProvinces } from "@/lib/vietnam-provinces";
import {
  appRoutes, audiences, dataSources, inputTime, itemColumns, layoutsFor, layoutTypes, sectionColumns,
  sectionState, sectionTypes, sourcesFor, specialPart, specialSettings, targetTypes,
  type HomeSection, type HomeSectionItem,
} from "@/lib/mobile-home";
import { changeItem, deleteSection, saveItem, saveSection } from "../actions";
import { messages, successMessages } from "../messages";
import BannerManager from "../banner-manager";
import "../banner-manager.css";
import CategoryEditor from "../category-editor";
import "../../content.css";
import "../mobile-home.css";
import "../category-editor.css";

export const metadata = { title: "Sửa mục trang chủ app | Quản trị" };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = new Intl.NumberFormat("vi-VN");
const kindIcons: Record<string, SidebarIconName> = { banner: "image", category: "layers", product: "menu", store: "store", voucher: "gift", content: "text" };

type Search = { message?: string; detail?: string; q?: string };

function viewAllValue(value: unknown) {
  const view = value as { type?: string; value?: string } | undefined;
  if (!view?.type) return "";
  return view.type === "section" ? "section" : `${view.type}:${view.value}`;
}

type BusinessCategory = { name: string; slug: string };

/** Image: a file uploaded to platform-assets, or an https link. */
function ImageField({ value }: { value?: string | null }) {
  return <div className="mh-image-field">
    {value ? <span className="mh-image-now" style={{ backgroundImage: `url("${value.replace(/["\\]/g, "")}")` }} /> : null}
    <div>
      <label>Tải ảnh lên<input type="file" name="image_file" accept="image/png,image/jpeg,image/webp" />
        <small>PNG, JPG hoặc WebP, tối đa 2 MB, rộng từ 800 px, ảnh ngang (3:2 đến 4:1).</small></label>
      <label>Hoặc link ảnh (https://)<input name="image_url" maxLength={1000} defaultValue={value ?? ""} placeholder="https://…/banner.jpg" /></label>
    </div>
  </div>;
}

/** Where tapping goes: a type and a value (slug, keyword, link…). */
function TargetFields({ type, value, categories, fallback }: { type?: string | null; value?: string | null; categories: BusinessCategory[]; fallback: string }) {
  return <div className="content-pair">
    <label>Bấm vào thì<select name="target_type" defaultValue={type ?? fallback}>
      <option value="">Không làm gì</option>
      {Object.entries(targetTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>Đích đến<input name="target_value" maxLength={500} defaultValue={value ?? ""} list="mh-business-categories" placeholder="food-and-drink, phở, https://…" />
      <small>Cửa hàng: slug quán. Món: slug-quán/id-món. Ngành hàng: chọn từ danh sách gợi ý{categories.length ? ` (${categories.length} ngành)` : ""}. Tìm kiếm, danh mục: từ khóa.</small></label>
  </div>;
}

/** GrowDesk campaign fields, for adding one or editing it. */
function PromotionFields({ item, categories }: { item?: HomeSectionItem; categories: BusinessCategory[] }) {
  return <>
    <label>Tiêu đề<input name="title" required maxLength={80} defaultValue={item?.title ?? ""} placeholder={"Freeship mọi đơn từ 99k"} /></label>
    <ImageField value={item?.image_url} />
    <div className="content-pair">
      <label>Mô tả<input name="subtitle" maxLength={160} defaultValue={item?.subtitle ?? ""} placeholder={"Áp dụng tại các quán tham gia"} /></label>
      <label>Nhãn (ví dụ mã hoặc HSD)<input name="tag" maxLength={30} defaultValue={item?.tag ?? ""} placeholder={"Đến 31/12"} /></label>
    </div>
    <TargetFields type={item?.target_type} value={item?.target_value} categories={categories} fallback="promotion" />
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
  const published = kind === "banner" ? await supabase.from("homepage_published_items")
    .select(itemColumns).eq("section_id", id).eq("item_type", "banner") : null;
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
  const { data: categoryRows } = await supabase.from("business_categories").select("name, slug").order("name");
  const categories = (categoryRows ?? []) as BusinessCategory[];
  const productName = new Map((products.data ?? []).map((p) => [p.id as string, p as { name: string; price_vnd: number; status: string }]));
  const storeName = new Map((stores.data ?? []).map((s) => [s.id as string, s as { name: string; slug: string; status: string }]));

  const itemsTitle = kind === "product" ? "Món chọn tay" : kind === "store" ? "Cửa hàng chọn tay" : kind === "promotion" ? "Chiến dịch GrowDesk" : "Danh mục";
  const isContent = section.section_type === "custom_content";
  const content = section.settings as { body?: string; image_url?: string; button_label?: string; target_type?: string; target_value?: string };
  const swatch = (color: string | null) => color && /^#[0-9a-f]{6}$/i.test(color) ? { background: color } : undefined;

  return <main className="admin-content content-page mh-edit" data-module={kind ?? undefined}>
    <Link className="mh-back" href={`/admin/content/mobile-home#section-${section.id}`}><SidebarIcon name="arrowLeft" />Trang chủ app khách hàng</Link>
    <header className="mh-edit-head">
      <span className="mh-kind" data-kind={type?.kind ?? "store"}><SidebarIcon name={kindIcons[type?.kind ?? "store"] ?? "layers"} /></span>
      <div className="mh-edit-title">
        <div className="mh-title"><h1>{section.title}</h1><span className="content-badge" data-state={state.state}>{state.text}</span></div>
        <p>{type?.label ?? section.section_type} <code>{section.code}</code></p>
        {type?.note && <p className="mh-note">{type.note}</p>}
      </div>
      <Link className="content-secondary mh-preview-link" href="/admin/content/mobile-home/preview"><SidebarIcon name="mobile" />Xem trước</Link>
    </header>
    {kind === "banner" && <BannerManager section={section} items={items} categories={categories}
      published={published?.error ? null : (published?.data ?? []) as HomeSectionItem[]}
      saveAction={saveItem} changeAction={changeItem} message={message} success={successMessages.includes(query.message ?? "")} />}
    {kind !== "category" && kind !== "banner" && message && <p className={successMessages.includes(query.message ?? "") ? "content-success" : "admin-error"} role="status">{message}{query.message === "saved" && <> <Link href="/admin/content/mobile-home#publish">Đi tới Xuất bản</Link></>}</p>}
    <datalist id="mh-business-categories">{categories.map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}</datalist>

    <div className="mh-edit-layout">
      <div className="mh-edit-main">
          {kind && kind !== "banner" && <section className="mh-panel" id="items" aria-labelledby="items-title">
            {kind === "category" && message && (successMessages.includes(query.message ?? "")
              ? <p className="content-success" role="status">{message} <Link href="/admin/content/mobile-home#publish">Xuất bản để cập nhật trên app</Link></p>
              : <p className="admin-error" role="alert">{message}</p>)}
            <div className="mh-panel-head">
              <span className="mh-kind" data-kind={type?.kind ?? "store"}><SidebarIcon name={kindIcons[type?.kind ?? "store"] ?? "layers"} /></span>
              <div><h2 id="items-title">{itemsTitle} <span className="mh-count">{items.length}</span></h2><p>{kind === "product" || kind === "store"
              ? section.data_source === "automatic" ? "Nguồn dữ liệu đang là Tự động nên danh sách này chưa dùng. Chọn Thủ công hoặc Kết hợp." : "Hiện trước, theo thứ tự dưới đây; món hết hàng, quán ngừng hoạt động hoặc ngoài bán kính tự ẩn."
              : kind === "promotion" ? "Hiện trước mã của các quán, có nhãn GrowDesk. Chỉ để hiển thị: không tạo mã giảm giá áp dụng được."
              : "Theo thứ tự dưới đây; mục ẩn hoặc ngoài lịch không hiện."}</p></div>
            </div>
            {items.length ? <ol className="mh-entries">{items.map((item, index) => {
              const product = item.product_id ? productName.get(item.product_id) : undefined;
              const store = item.store_id ? storeName.get(item.store_id) : undefined;
              const label = kind === "product" ? product?.name ?? "(món đã xóa)" : kind === "store" ? store?.name ?? "(quán đã xóa)" : item.title;
              const detail = kind === "product" && product ? `${money.format(product.price_vnd)} ₫` : kind === "store" && store ? store.slug : item.target_type ? `${targetTypes[item.target_type].split(" (")[0]}${item.target_value ? `: ${item.target_value}` : ""}` : "Không bấm được";
              const hidden = (change: string) => <><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="change" value={change} /></>;
              return <li key={item.id} className="mh-entry" data-off={item.is_active ? undefined : "true"}>
                <div className="mh-entry-row">
                  <span className="mh-num">{index + 1}</span>
                  {kind === "promotion" || (kind === "category" && item.image_url) ? <span className="mh-entry-thumb" data-wide={kind !== "category" ? true : undefined} style={item.image_url ? { backgroundImage: `url("${item.image_url.replace(/["\\]/g, "")}")` } : undefined}>{item.image_url ? null : <SidebarIcon name="image" />}</span>
                    : kind === "category" ? <span className="mh-entry-thumb" style={swatch(item.soft)}><SidebarIcon name="layers" /></span> : null}
                  <div className="mh-entry-body"><b>{label}</b>
                    {kind === "promotion" && item.subtitle ? <small>{item.subtitle}</small> : null}
                    <ul className="mh-chips">
                      <li>{detail}</li>
                      {item.tag ? <li data-tone="blue">{item.tag}</li> : null}
                      {item.start_at || item.end_at ? <li data-tone="amber"><SidebarIcon name="calendar" />{item.start_at ? inputTime(item.start_at).replace("T", " ") : "Ngay"} → {item.end_at ? inputTime(item.end_at).replace("T", " ") : "không hạn"}</li> : null}
                      {item.is_active ? null : <li data-tone="muted">Đang ẩn</li>}
                    </ul></div>
                  <div className="mh-icons">
                    <form action={changeItem}>{hidden("up")}<button type="submit" disabled={index === 0} aria-label={`Đưa "${label}" lên`} title="Lên"><SidebarIcon name="arrowUp" /></button></form>
                    <form action={changeItem}>{hidden("down")}<button type="submit" disabled={index === items.length - 1} aria-label={`Đưa "${label}" xuống`} title="Xuống"><SidebarIcon name="arrowDown" /></button></form>
                    <form action={changeItem}>{hidden(item.is_active ? "off" : "on")}<button type="submit" aria-label={`${item.is_active ? "Ẩn" : "Hiện"} "${label}"`} title={item.is_active ? "Ẩn" : "Hiện"}><SidebarIcon name={item.is_active ? "eyeOff" : "eye"} /></button></form>
                    <form action={changeItem}>{hidden("delete")}<button type="submit" data-danger aria-label={`Gỡ "${label}"`} title="Gỡ"><SidebarIcon name="trash" /></button></form>
                  </div>
                </div>
                {(kind === "product" || kind === "store") && <details className="mh-entry-edit"><summary><SidebarIcon name="calendar" />{item.start_at || item.end_at ? `Lịch: ${item.start_at ? inputTime(item.start_at).replace("T", " ") : "ngay"} → ${item.end_at ? inputTime(item.end_at).replace("T", " ") : "không hạn"}` : "Đặt lịch hiển thị"}</summary>
                  <form className="content-form" action={saveItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} />
                    <input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} />
                    <div className="content-pair">
                      <label>Hiện từ<input type="datetime-local" name="start_at" defaultValue={inputTime(item.start_at)} /></label>
                      <label>Đến<input type="datetime-local" name="end_at" defaultValue={inputTime(item.end_at)} /></label>
                    </div>
                    <button type="submit" className="content-primary">Lưu lịch</button></form></details>}
                {kind === "category" && <CategoryEditor sectionId={section.id} item={item} categories={categories} saveAction={saveItem} />}
                {kind === "promotion" && <details className="mh-entry-edit"><summary><SidebarIcon name="pencil" />Sửa</summary>
                  <form className="content-form" action={saveItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} />
                    <input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} />
                    <PromotionFields item={item} categories={categories} /><button type="submit" className="content-primary">Lưu</button></form></details>}
              </li>;
            })}</ol> : <div className="mh-empty-state"><SidebarIcon name={kindIcons[type?.kind ?? "store"] ?? "layers"} /><b>Chưa có {kind === "product" ? "món" : kind === "store" ? "quán" : kind === "promotion" ? "chiến dịch" : "danh mục"} nào</b><span>{kind === "product" || kind === "store" ? "Tìm và thêm ở ô bên dưới." : "Bấm \u201cThêm\u201d bên dưới để tạo."}</span></div>}
  
            {(kind === "product" || kind === "store") ? <>
              <div className="mh-picker"><form className="content-form mh-search" method="get" action="#items">
                <label>Tìm {kind === "product" ? "món" : "cửa hàng"} để thêm<input name="q" defaultValue={term} maxLength={60} placeholder={kind === "product" ? "Tên món" : "Tên quán"} /></label>
                <button type="submit" className="content-secondary"><SidebarIcon name="search" />Tìm</button>
              </form>
              {term && (found.data?.length ? <ul className="mh-found">{(found.data as Record<string, unknown>[]).map((hit) => {
                const store = hit.stores as { name: string; slug: string } | undefined;
                return <li key={String(hit.id)}><span><b>{String(hit.name)}</b><small>{kind === "product" ? `${store?.name ?? ""} · ${money.format(Number(hit.price_vnd))} ₫` : String(hit.slug)}</small></span>
                  <form action={saveItem}><input type="hidden" name="section_id" value={section.id} />
                    {kind === "product" ? <input type="hidden" name="product_id" value={String(hit.id)} /> : <input type="hidden" name="store_slug" value={String(hit.slug)} />}
                    <button type="submit" className="mh-add"><SidebarIcon name="plus" />Thêm</button></form></li>;
              })}</ul> : <p className="mh-empty">Không tìm thấy &ldquo;{term}&rdquo; trong các {kind === "product" ? "món đang bán" : "quán đang hoạt động"}.</p>)}
            </div></> : kind === "category" ? <CategoryEditor sectionId={section.id} categories={categories} saveAction={saveItem} /> : <details className="mh-entry-new" open={!items.length}><summary><SidebarIcon name="plus" />Thêm {kind === "promotion" ? "chiến dịch" : "danh mục"}</summary>
              <form className="content-form" action={saveItem}><input type="hidden" name="section_id" value={section.id} /><PromotionFields categories={categories} />
                <button type="submit" className="content-primary">Thêm</button></form></details>}
          </section>}

      <form id="section-form" className="content-form mh-form" action={saveSection} aria-label="Thông tin mục">
        <input type="hidden" name="id" value={section.id} />
        <section className="mh-block">
          <div className="mh-block-head"><span><SidebarIcon name="text" /></span><div><h2>Nội dung</h2><p>Tiêu đề và chữ khách nhìn thấy trên app.</p></div></div>
          <div className="content-pair">
            <label>Tiêu đề<input name="title" required maxLength={80} defaultValue={section.title} /></label>
            <label>Mã mục<input name="code" required pattern="[a-z][a-z0-9_]{1,59}" maxLength={60} defaultValue={section.code} className="mh-code" /><small>Chữ thường, số và _. Dùng cho &ldquo;Xem tất cả&rdquo; và thống kê.</small></label>
          </div>
          <label>Dòng phụ<input name="subtitle" maxLength={160} defaultValue={section.subtitle} placeholder="Hiện dưới tiêu đề, không bắt buộc" /></label>
          <div className="content-pair">
            <label>Biểu tượng<input name="icon" maxLength={40} defaultValue={section.icon ?? ""} placeholder="flame" /><small>Tên biểu tượng lucide, không bắt buộc.</small></label>
            <label>Chữ khi không có dữ liệu<input name="empty_text" maxLength={160} defaultValue={String(section.settings.empty_text ?? "")} placeholder="Chưa có cửa hàng nào quanh bạn." /><small>Chỉ hiện khi tắt &ldquo;Ẩn khi không có dữ liệu&rdquo;.</small></label>
          </div>
          <label>Ghi chú nội bộ<textarea name="description" rows={2} maxLength={500} defaultValue={section.description} placeholder="Chỉ admin thấy" /></label>
        </section>

        {isContent && <section className="mh-block">
          <div className="mh-block-head"><span><SidebarIcon name="pages" /></span><div><h2>Khối nội dung</h2><p>Chữ thuần (không HTML), một ảnh và một nút. Cần chữ hoặc ảnh.</p></div></div>
          <label>Nội dung<textarea name="body" rows={4} maxLength={600} defaultValue={content.body ?? ""} placeholder="Ví dụ: GrowDesk tặng bạn mã giảm 20k cho đơn đầu tiên ở các quán mới." /><small>Tối đa 600 ký tự. Xuống dòng được giữ nguyên.</small></label>
          <ImageField value={content.image_url} />
          <label>Chữ trên nút<input name="button_label" maxLength={30} defaultValue={content.button_label ?? ""} placeholder="Xem ngay" /><small>Để trống là không có nút. Có nút thì cần chọn đích đến.</small></label>
          <TargetFields type={content.target_type} value={content.target_value} categories={categories} fallback="" />
        </section>}

        <section className="mh-block">
          <div className="mh-block-head"><span><SidebarIcon name="layoutTop" /></span><div><h2>Giao diện</h2><p>Cách mục được vẽ trên trang chủ.</p></div></div>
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
            <label>Màu nền<span className="mh-color"><i style={swatch(section.background_color)} /><input name="background_color" maxLength={7} defaultValue={section.background_color ?? ""} placeholder="#EEF4FF" /></span></label>
            <label>Màu chữ<span className="mh-color"><i style={swatch(section.text_color)} /><input name="text_color" maxLength={7} defaultValue={section.text_color ?? ""} placeholder="#0F172A" /></span></label>
          </div>
          <div className="mh-switches">
            <label className="mh-switch"><input type="checkbox" name="hide_if_empty" defaultChecked={section.hide_if_empty} /><span><b>Ẩn khi không có dữ liệu</b><small>Không để lại khoảng trống trên app.</small></span></label>
            <label className="mh-switch"><input type="checkbox" name="show_view_all" defaultChecked={section.show_view_all} /><span><b>Nút &ldquo;Xem tất cả&rdquo;</b><small>Hiện ở góc phải tiêu đề mục.</small></span></label>
          </div>
          <label>&ldquo;Xem tất cả&rdquo; mở<select name="view_all" defaultValue={viewAllValue(section.settings.view_all)}>
            <option value="">(không có)</option>
            <option value="section">Trang riêng của mục (tải thêm)</option>
            {type.kind === "store" && <><option value="all_stores:near">Danh sách quán · Gần tôi</option><option value="all_stores:rating">Danh sách quán · Đánh giá</option><option value="all_stores:sales">Danh sách quán · Bán chạy</option></>}
            {Object.entries(appRoutes).map(([value, label]) => <option key={value} value={`route:${value}`}>{label}</option>)}
          </select></label>
        </section>

        <section className="mh-block">
          <div className="mh-block-head"><span><SidebarIcon name="calendar" /></span><div><h2>Ai thấy, khi nào</h2><p>Giờ Việt Nam. Để trống lịch là luôn hiện.</p></div></div>
          <div className="content-pair">
            <label>Hiện từ<input type="datetime-local" name="start_at" defaultValue={inputTime(section.start_at)} /></label>
            <label>Đến<input type="datetime-local" name="end_at" defaultValue={inputTime(section.end_at)} /></label>
          </div>
          <div className="content-pair">
            <label>Đối tượng<select name="audience" defaultValue={section.audience}>
              {Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="mh-switch mh-switch-inline"><input type="checkbox" name="requires_login" defaultChecked={section.requires_login} /><span><b>Chỉ khách đã đăng nhập</b></span></label>
          </div>
          <label>Khu vực<select name="province_codes" multiple size={6} defaultValue={(section.province_codes ?? []).map(String)}>
            {vietnamProvinces.map((province) => <option key={province.code} value={province.code}>{province.label}</option>)}</select>
            <small>Giữ Ctrl để chọn nhiều; không chọn là toàn quốc. App chưa gửi tỉnh/thành của khách, nên mục có chọn khu vực chỉ hiện khi app gửi đúng mã tỉnh.</small></label>
        </section>

        <section className="mh-block">
          <div className="mh-block-head"><span><SidebarIcon name="database" /></span><div><h2>Dữ liệu</h2><p>Phạm vi tìm và cài đặt riêng của loại mục.</p></div></div>
          <div className="content-pair">
            <label>Bán kính riêng (km)<input name="radius_km" type="number" min={0.5} max={50} step={0.5} defaultValue={typeof section.settings.radius_m === "number" ? section.settings.radius_m / 1000 : ""} placeholder="Mặc định" /></label>
            <label className="mh-switch mh-switch-inline"><input type="checkbox" name="dedupe" defaultChecked={section.settings.dedupe === true} /><span><b>Không lặp món</b><small>Bỏ món đã có ở mục phía trên.</small></span></label>
          </div>
          {Object.keys(specialKeys).length > 0 && <label>Cài đặt riêng (JSON)<textarea name="special_settings" rows={Object.hasOwn(specialKeys, "slots") ? 12 : 3} className="mh-code" defaultValue={Object.keys(special).length ? JSON.stringify(special, null, 2) : ""} placeholder="{}" />
            <small className="mh-keys">{Object.entries(specialKeys).map(([key, help]) => <span key={key} className="mh-key"><code>{key}</code> {help}</span>)}</small></label>}
        </section>


        <div className="mh-form-foot"><button type="submit" className="content-primary">Lưu thay đổi</button></div>
      </form>
      </div>

      <aside className="mh-side mh-summary-side">
        <section className="mh-summary content-form" aria-labelledby="summary-title">
          <h2 id="summary-title">Trạng thái mục</h2>
          <div className="mh-summary-state"><span className="content-badge" data-state={state.state}>{state.text}</span><small>Sửa lần cuối {new Date(section.updated_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</small></div>
          <div className="mh-segment" role="radiogroup" aria-label="Trạng thái">
            <label><input form="section-form" type="radio" name="status" value="published" defaultChecked={section.status === "published"} /><span><b>Sẵn sàng</b><small>Lên app ở lần xuất bản tới</small></span></label>
            <label><input form="section-form" type="radio" name="status" value="draft" defaultChecked={section.status === "draft"} /><span><b>Nháp</b><small>Giữ lại, khách chưa thấy</small></span></label>
          </div>
          <label className="mh-switch"><input form="section-form" type="checkbox" name="is_active" defaultChecked={section.is_active} /><span><b>Bật mục</b><small>Tắt để tạm ẩn mà không xóa.</small></span></label>
          <div className="mh-summary-actions">
            <button type="submit" form="section-form" className="content-primary">Lưu thay đổi</button>
            <Link className="content-secondary" href="/admin/content/mobile-home">Hủy</Link>
          </div>
          <p className="mh-summary-note">Lưu chỉ đổi bản nháp. Khách thấy sau khi xuất bản trang chủ.</p>
          <Link className="mh-summary-link" href="/admin/content/mobile-home#publish"><SidebarIcon name="megaphone" />Xuất bản trang chủ</Link>
          <Link className="mh-summary-link" href="/admin/content/mobile-home/preview"><SidebarIcon name="mobile" />Xem trước bản nháp</Link>
        </section>


        <section className="content-card content-side mh-danger-card" aria-labelledby="delete-title">
          <h2 id="delete-title">Xóa mục</h2>
          <p>Muốn tạm ẩn thì tắt &ldquo;Bật mục&rdquo;. Xóa sẽ xóa luôn danh sách chọn tay của mục.</p>
          <details className="content-delete"><summary>Xóa mục này</summary><form action={deleteSection}><input type="hidden" name="id" value={section.id} />
            <label><input type="checkbox" name="confirm_delete" value="yes" required /> Xóa hẳn mục &ldquo;{section.title}&rdquo;</label>
            <button type="submit">Xác nhận xóa</button></form></details>
        </section>
      </aside>
    </div>
  </main>;
}
