import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { ImageField as SharedImageField } from "@/components/ui/image-field";
import { ColorField } from "../color-field";
import { vietnamProvinces } from "@/lib/vietnam-provinces";
import Toast from "@/components/ui/toast";
import {
  appRoutes, audiences, dataSources, inputTime, itemColumns, layoutsFor, layoutTypes, sectionColumns,
  sectionState, sectionTypes, sourcesFor, specialPart, specialSettings, targetTypes,
  type HomeSection, type HomeSectionItem,
} from "@/lib/mobile-home";
import { changeItem, deleteSection, saveItem, saveSection } from "../actions";
import { messages, successMessages } from "../messages";
import BannerManager from "../banner-manager";
import CategoryEditor from "../category-editor";
import FormDialog from "../../../form-dialog";
import RowMenu from "../../../row-menu";
import KindIcon from "../kind-icon";
import StateBadge from "../state-badge";
import "../../../admin-list.css";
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

type BusinessCategory = { name: string; slug: string };

/** Schedule of a hand-picked item, in words. */
function itemSchedule(item: HomeSectionItem) {
  const at = (value: string) => { const [date, hour] = inputTime(value).split("T"); return `${hour} ${date.split("-").reverse().join("/")}`; };
  if (!item.start_at && !item.end_at) return "";
  return `Hiện từ ${item.start_at ? at(item.start_at) : "khi xuất bản"}${item.end_at ? ` đến ${at(item.end_at)}` : ", không hạn"}`;
}

/** Image: a file uploaded to platform-assets, or an https link. */
function ImageField({ value }: { value?: string | null }) {
  return <SharedImageField label="Ảnh" fileName="image_file" urlName="image_url" defaultUrl={value} ratio="2 / 1" urlPlaceholder="https://…/banner.jpg"
    hint="PNG, JPG hoặc WebP, tối đa 3 MB, rộng từ 800 px, ảnh ngang (3:2 đến 4:1)." />;
}

/** Where tapping goes: a type and a value (slug, keyword, link…). */
function TargetFields({ type, value, categories, fallback }: { type?: string | null; value?: string | null; categories: BusinessCategory[]; fallback: string }) {
  return <div className="ui-form-grid">
    <label className="ui-field">Bấm vào thì<select className="ui-select" name="target_type" defaultValue={type ?? fallback}>
      <option value="">Không làm gì</option>
      {Object.entries(targetTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label className="ui-field">Đích đến<input className="ui-input" name="target_value" maxLength={500} defaultValue={value ?? ""} list="mh-business-categories" placeholder="food-and-drink, phở, https://…" />
      <small className="ui-hint">Cửa hàng: slug quán. Món: slug-quán/id-món. Ngành hàng: chọn từ danh sách gợi ý{categories.length ? ` (${categories.length} ngành)` : ""}. Tìm kiếm, danh mục: từ khóa.</small></label>
  </div>;
}

/** GrowDesk campaign fields, for adding one or editing it. */
function PromotionFields({ item, categories }: { item?: HomeSectionItem; categories: BusinessCategory[] }) {
  return <>
    <label className="ui-field">Tiêu đề<input className="ui-input" name="title" required maxLength={80} defaultValue={item?.title ?? ""} placeholder={"Freeship mọi đơn từ 99k"} /></label>
    <ImageField value={item?.image_url} />
    <div className="ui-form-grid">
      <label className="ui-field">Mô tả<input className="ui-input" name="subtitle" maxLength={160} defaultValue={item?.subtitle ?? ""} placeholder={"Áp dụng tại các quán tham gia"} /></label>
      <label className="ui-field">Nhãn (ví dụ mã hoặc HSD)<input className="ui-input" name="tag" maxLength={30} defaultValue={item?.tag ?? ""} placeholder={"Đến 31/12"} /></label>
    </div>
    <TargetFields type={item?.target_type} value={item?.target_value} categories={categories} fallback="promotion" />
    <div className="ui-form-grid">
      <label className="ui-field">Hiện từ<input className="ui-input" type="datetime-local" name="start_at" defaultValue={inputTime(item?.start_at ?? null)} /></label>
      <label className="ui-field">Đến<input className="ui-input" type="datetime-local" name="end_at" defaultValue={inputTime(item?.end_at ?? null)} /></label>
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

  const itemWord = kind === "product" ? "món" : kind === "store" ? "quán" : kind === "promotion" ? "chiến dịch" : "danh mục";

  return <main className="admin-content ui-page">
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href={`/admin/content/mobile-home#section-${section.id}`}><SidebarIcon name="arrowLeft" />Trang chủ app khách hàng</Link>
    <header className="ui-page-head">
      <div>
        <h1>{section.title}</h1>
        <p className="ui-page-meta"><StateBadge {...state} /><span>{type?.label ?? section.section_type}, mã {section.code}</span></p>
        {type?.note && <p className="ui-page-meta">{type.note}</p>}
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/content/mobile-home/preview"><SidebarIcon name="mobile" />Xem trước</Link></div>
    </header>
    {kind !== "banner" && message && <Toast message={successMessages.includes(query.message ?? "") ? `${message} Xuất bản để cập nhật trên app.` : message} variant={successMessages.includes(query.message ?? "") ? "success" : "error"} />}
    <datalist id="mh-business-categories">{categories.map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}</datalist>
    {kind === "banner" && <BannerManager section={section} items={items} categories={categories}
      published={published?.error ? null : (published?.data ?? []) as HomeSectionItem[]}
      saveAction={saveItem} changeAction={changeItem} message={message} success={successMessages.includes(query.message ?? "")} />}

    <div className="mh-edit">
      <div className="mh-edit-main">
        {kind && kind !== "banner" && <section className="ui-card" id="items" aria-labelledby="items-title">
          <header className="ui-card-head">
            <div><h2 id="items-title">{itemsTitle} <span className="ui-count">{items.length}</span></h2><p>{kind === "product" || kind === "store"
              ? section.data_source === "automatic" ? "Nguồn dữ liệu đang là Tự động nên danh sách này chưa dùng. Chọn Thủ công hoặc Kết hợp." : "Hiện trước, theo thứ tự dưới đây. Món hết hàng, quán ngừng hoạt động hoặc ngoài bán kính tự ẩn."
              : kind === "promotion" ? "Hiện trước mã của các quán, có nhãn GrowDesk. Chỉ để hiển thị: không tạo mã giảm giá áp dụng được."
              : "Theo thứ tự dưới đây. Mục ẩn hoặc ngoài lịch không hiện."}</p></div>
            {kind === "category" ? <CategoryEditor sectionId={section.id} categories={categories} saveAction={saveItem} />
              : kind === "promotion" ? <FormDialog wide trigger={<><SidebarIcon name="plus" />Thêm chiến dịch</>} triggerClassName="ui-btn" title="Thêm chiến dịch">
                <form action={saveItem}><input type="hidden" name="section_id" value={section.id} />
                  <div className="ui-dialog-body al-dialog-form"><PromotionFields categories={categories} /></div>
                  <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Thêm chiến dịch</button></div></form>
              </FormDialog> : null}
          </header>
          {items.length ? <ol className="mh-list">{items.map((item, index) => {
            const product = item.product_id ? productName.get(item.product_id) : undefined;
            const store = item.store_id ? storeName.get(item.store_id) : undefined;
            const label = kind === "product" ? product?.name ?? "(món đã xóa)" : kind === "store" ? store?.name ?? "(quán đã xóa)" : item.title;
            const detail = kind === "product" && product ? `${money.format(product.price_vnd)} ₫` : kind === "store" && store ? store.slug : item.target_type ? `${targetTypes[item.target_type].split(" (")[0]}${item.target_value ? `: ${item.target_value}` : ""}` : "Không bấm được";
            const time = itemSchedule(item);
            const hidden = (change: string) => <><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="change" value={change} /></>;
            const picture = item.image_url ? { backgroundImage: `url("${item.image_url.replace(/["\\]/g, "")}")` } : undefined;
            return <li key={item.id} className="mh-row" data-muted={item.is_active ? undefined : true}>
              <div className="mh-order">
                <form action={changeItem}>{hidden("up")}<button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" disabled={index === 0} aria-label={`Đưa "${label}" lên trên`}><SidebarIcon name="arrowUp" /></button></form>
                <span>{index + 1}</span>
                <form action={changeItem}>{hidden("down")}<button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" disabled={index === items.length - 1} aria-label={`Đưa "${label}" xuống dưới`}><SidebarIcon name="arrowDown" /></button></form>
              </div>
              {kind === "promotion" ? <span className="mh-entry-thumb" data-wide style={picture}>{picture ? null : <SidebarIcon name="image" />}</span>
                : kind === "category" ? <span className="mh-entry-thumb" style={picture ?? swatch(item.soft)}>{picture ? null : <KindIcon kind="category" />}</span> : null}
              <div className="mh-body">
                <div className="mh-title"><h3>{label}</h3>{item.tag ? <span className="ui-badge ui-badge-info">{item.tag}</span> : null}{item.is_active ? null : <span className="ui-badge">Đang ẩn</span>}</div>
                {kind === "promotion" && item.subtitle ? <p>{item.subtitle}</p> : null}
                <p>{detail}</p>
                {time && <p className="mh-limits">{time}</p>}
              </div>
              <div className="mh-tools">
                <form action={changeItem}>{hidden(item.is_active ? "off" : "on")}<button type="submit" className="ui-btn ui-btn-ghost ui-btn-sm" aria-label={`${item.is_active ? "Ẩn" : "Hiện"} "${label}"`}>{item.is_active ? "Ẩn" : "Hiện"}</button></form>
                {kind === "category" ? <CategoryEditor sectionId={section.id} item={item} categories={categories} saveAction={saveItem} />
                  : <FormDialog key={`${item.start_at}${item.end_at}`} wide={kind === "promotion"} trigger={kind === "promotion" ? "Sửa" : "Đặt lịch"} label={`${kind === "promotion" ? "Sửa" : "Đặt lịch"} "${label}"`} triggerClassName="ui-btn ui-btn-sm"
                    title={kind === "promotion" ? "Sửa chiến dịch" : "Lịch hiển thị"} note={kind === "promotion" ? undefined : `${label}. Giờ Việt Nam, để trống là luôn hiện.`}>
                    <form action={saveItem}><input type="hidden" name="section_id" value={section.id} /><input type="hidden" name="item_id" value={item.id} />
                      <input type="hidden" name="is_active" value={item.is_active ? "on" : "off"} />
                      <div className="ui-dialog-body al-dialog-form">{kind === "promotion" ? <PromotionFields item={item} categories={categories} /> : <div className="ui-form-grid">
                        <label className="ui-field">Hiện từ<input className="ui-input" type="datetime-local" name="start_at" defaultValue={inputTime(item.start_at)} /></label>
                        <label className="ui-field">Đến<input className="ui-input" type="datetime-local" name="end_at" defaultValue={inputTime(item.end_at)} /></label>
                      </div>}</div>
                      <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">{kind === "promotion" ? "Lưu thay đổi" : "Lưu lịch"}</button></div>
                    </form>
                  </FormDialog>}
                <RowMenu label={`Thao tác khác với ${label}`}>
                  <form action={changeItem}>{hidden("delete")}<ConfirmSubmit className="is-danger" danger confirmLabel={`Gỡ ${itemWord}`}
                    message={`Gỡ ${itemWord} này khỏi mục? “${label}” chỉ mất trên app sau khi bạn xuất bản.${kind === "product" || kind === "store" ? ` ${kind === "product" ? "Món" : "Quán"} gốc không bị xóa.` : ""}`}>Gỡ khỏi mục</ConfirmSubmit></form>
                </RowMenu>
              </div>
            </li>;
          })}</ol> : <div className="ui-empty"><b>Chưa có {itemWord} nào</b><p>{kind === "product" || kind === "store" ? "Tìm và thêm ở ô bên dưới." : `Bấm Thêm ${itemWord} để tạo.`}</p></div>}

          {(kind === "product" || kind === "store") && <div className="mh-picker">
            <form method="get" action="#items">
              <label className="ui-field">Tìm {kind === "product" ? "món" : "cửa hàng"} để thêm<input className="ui-input" name="q" defaultValue={term} maxLength={60} placeholder={kind === "product" ? "Tên món" : "Tên quán"} /></label>
              <button type="submit" className="ui-btn">Tìm</button>
            </form>
            {term && (found.data?.length ? <ul className="al-rows">{(found.data as Record<string, unknown>[]).map((hit) => {
              const store = hit.stores as { name: string; slug: string } | undefined;
              return <li key={String(hit.id)}><div><b>{String(hit.name)}</b><small>{kind === "product" ? `${store?.name ?? ""}, ${money.format(Number(hit.price_vnd))} ₫` : String(hit.slug)}</small></div>
                <div><form action={saveItem}><input type="hidden" name="section_id" value={section.id} />
                  {kind === "product" ? <input type="hidden" name="product_id" value={String(hit.id)} /> : <input type="hidden" name="store_slug" value={String(hit.slug)} />}
                  <button type="submit" className="ui-btn ui-btn-sm" aria-label={`Thêm "${String(hit.name)}"`}>Thêm</button></form></div></li>;
            })}</ul> : <p className="ui-note">Không tìm thấy &ldquo;{term}&rdquo; trong các {kind === "product" ? "món đang bán" : "quán đang hoạt động"}.</p>)}
          </div>}
        </section>}

      <form id="section-form" className="mh-form" action={saveSection} aria-label="Thông tin mục">
        <input type="hidden" name="id" value={section.id} />
        <section className="ui-card">
          <header className="ui-card-head"><div><h2>Nội dung</h2><p>Tiêu đề và chữ khách nhìn thấy trên app.</p></div></header>
          <div className="ui-form-grid">
            <label className="ui-field">Tiêu đề<input className="ui-input" name="title" required maxLength={80} defaultValue={section.title} /></label>
            <label className="ui-field">Mã mục<input className="ui-input mh-code" name="code" required pattern="[a-z][a-z0-9_]{1,59}" maxLength={60} defaultValue={section.code} /><small className="ui-hint">Chữ thường, số và _. Dùng cho &ldquo;Xem tất cả&rdquo; và thống kê.</small></label>
          </div>
          <label className="ui-field">Dòng phụ<input className="ui-input" name="subtitle" maxLength={160} defaultValue={section.subtitle} placeholder="Hiện dưới tiêu đề, không bắt buộc" /></label>
          <div className="ui-form-grid">
            <label className="ui-field">Biểu tượng<input className="ui-input" name="icon" maxLength={40} defaultValue={section.icon ?? ""} placeholder="flame" /><small className="ui-hint">Tên biểu tượng lucide, không bắt buộc.</small></label>
            <label className="ui-field">Chữ khi không có dữ liệu<input className="ui-input" name="empty_text" maxLength={160} defaultValue={String(section.settings.empty_text ?? "")} placeholder="Chưa có cửa hàng nào quanh bạn." /><small className="ui-hint">Chỉ hiện khi tắt &ldquo;Ẩn khi không có dữ liệu&rdquo;.</small></label>
          </div>
          <label className="ui-field">Ghi chú nội bộ<textarea className="ui-textarea" name="description" rows={2} maxLength={500} defaultValue={section.description} placeholder="Chỉ admin thấy" /></label>
        </section>

        {isContent && <section className="ui-card">
          <header className="ui-card-head"><div><h2>Khối nội dung</h2><p>Chữ thuần (không HTML), một ảnh và một nút. Cần chữ hoặc ảnh.</p></div></header>
          <label className="ui-field">Nội dung<textarea className="ui-textarea" name="body" rows={4} maxLength={600} defaultValue={content.body ?? ""} placeholder="Ví dụ: GrowDesk tặng bạn mã giảm 20k cho đơn đầu tiên ở các quán mới." /><small className="ui-hint">Tối đa 600 ký tự. Xuống dòng được giữ nguyên.</small></label>
          <ImageField value={content.image_url} />
          <label className="ui-field">Chữ trên nút<input className="ui-input" name="button_label" maxLength={30} defaultValue={content.button_label ?? ""} placeholder="Xem ngay" /><small className="ui-hint">Để trống là không có nút. Có nút thì cần chọn đích đến.</small></label>
          <TargetFields type={content.target_type} value={content.target_value} categories={categories} fallback="" />
        </section>}

        <section className="ui-card">
          <header className="ui-card-head"><div><h2>Giao diện</h2><p>Cách mục được vẽ trên trang chủ.</p></div></header>
          <div className="ui-form-grid">
            <label className="ui-field">Kiểu hiển thị<select className="ui-select" name="layout_type" defaultValue={section.layout_type}>
              {layoutsFor[type.kind].map((value) => <option key={value} value={value}>{layoutTypes[value]}</option>)}</select></label>
            <label className="ui-field">Nguồn dữ liệu<select className="ui-select" name="data_source" defaultValue={section.data_source}>
              {sourcesFor[section.section_type].map((value) => <option key={value} value={value}>{dataSources[value]}</option>)}</select></label>
          </div>
          <div className="ui-form-grid">
            <label className="ui-field">Số mục tối đa<input className="ui-input" name="item_limit" type="number" min={1} max={100} required defaultValue={section.item_limit} /><small className="ui-hint">App hiện nhiều nhất bấy nhiêu mục.</small></label>
            <label className="ui-field">Số mục tối thiểu để hiện<input className="ui-input" name="minimum_items" type="number" min={0} max={100} required defaultValue={section.minimum_items} /><small className="ui-hint">Ít hơn số này thì mục được ẩn.</small></label>
          </div>
          <div className="ui-form-grid">
            <ColorField label="Màu nền" name="background_color" defaultValue={section.background_color} placeholder="#EEF4FF" />
            <ColorField label="Màu chữ" name="text_color" defaultValue={section.text_color} placeholder="#0F172A" />
          </div>
          <div className="ui-form-grid">
            <label className="ui-switch"><input type="checkbox" name="hide_if_empty" defaultChecked={section.hide_if_empty} /><i aria-hidden="true" /><span>Ẩn khi không có dữ liệu<small>Không để lại khoảng trống trên app.</small></span></label>
            <label className="ui-switch"><input type="checkbox" name="show_view_all" defaultChecked={section.show_view_all} /><i aria-hidden="true" /><span>Nút &ldquo;Xem tất cả&rdquo;<small>Hiện ở góc phải tiêu đề mục.</small></span></label>
          </div>
          <label className="ui-field">&ldquo;Xem tất cả&rdquo; mở<select className="ui-select" name="view_all" defaultValue={viewAllValue(section.settings.view_all)}>
            <option value="">(không có)</option>
            <option value="section">Trang riêng của mục (tải thêm)</option>
            {type.kind === "store" && <><option value="all_stores:near">Danh sách quán, Gần tôi</option><option value="all_stores:rating">Danh sách quán, Đánh giá</option><option value="all_stores:sales">Danh sách quán, Bán chạy</option></>}
            {Object.entries(appRoutes).map(([value, label]) => <option key={value} value={`route:${value}`}>{label}</option>)}
          </select></label>
        </section>

        <section className="ui-card">
          <header className="ui-card-head"><div><h2>Ai thấy, khi nào</h2><p>Giờ Việt Nam. Để trống lịch là luôn hiện.</p></div></header>
          <div className="ui-form-grid">
            <label className="ui-field">Hiện từ<input className="ui-input" type="datetime-local" name="start_at" defaultValue={inputTime(section.start_at)} /></label>
            <label className="ui-field">Đến<input className="ui-input" type="datetime-local" name="end_at" defaultValue={inputTime(section.end_at)} /></label>
          </div>
          <div className="ui-form-grid">
            <label className="ui-field">Đối tượng<select className="ui-select" name="audience" defaultValue={section.audience}>
              {Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="ui-switch mh-switch-inline"><input type="checkbox" name="requires_login" defaultChecked={section.requires_login} /><i aria-hidden="true" /><span>Chỉ khách đã đăng nhập</span></label>
          </div>
          <label className="ui-field">Khu vực<select className="ui-select" name="province_codes" multiple data-tall size={6} defaultValue={(section.province_codes ?? []).map(String)}>
            {vietnamProvinces.map((province) => <option key={province.code} value={province.code}>{province.label}</option>)}</select>
            <small className="ui-hint">Giữ Ctrl để chọn nhiều; không chọn là toàn quốc. App chưa gửi tỉnh/thành của khách, nên mục có chọn khu vực chỉ hiện khi app gửi đúng mã tỉnh.</small></label>
        </section>

        <section className="ui-card">
          <header className="ui-card-head"><div><h2>Dữ liệu</h2><p>Phạm vi tìm và cài đặt riêng của loại mục.</p></div></header>
          <div className="ui-form-grid">
            <label className="ui-field">Bán kính riêng (km)<input className="ui-input" name="radius_km" type="number" min={0.5} max={50} step={0.5} defaultValue={typeof section.settings.radius_m === "number" ? section.settings.radius_m / 1000 : ""} placeholder="Mặc định" /></label>
            <label className="ui-switch mh-switch-inline"><input type="checkbox" name="dedupe" defaultChecked={section.settings.dedupe === true} /><i aria-hidden="true" /><span>Không lặp món<small>Bỏ món đã có ở mục phía trên.</small></span></label>
          </div>
          {Object.keys(specialKeys).length > 0 && <label className="ui-field">Cài đặt riêng (JSON)<textarea className="ui-textarea mh-code" name="special_settings" rows={Object.hasOwn(specialKeys, "slots") ? 12 : 3} defaultValue={Object.keys(special).length ? JSON.stringify(special, null, 2) : ""} placeholder="{}" />
            <small className="ui-hint mh-keys">{Object.entries(specialKeys).map(([key, help]) => <span key={key}><code>{key}</code> {help}</span>)}</small></label>}
        </section>
      </form>
      </div>

      <aside className="mh-side">
        <section className="ui-card" aria-labelledby="summary-title">
          <header className="ui-card-head"><h2 id="summary-title">Lưu và trạng thái</h2></header>
          <div className="mh-summary">
            <div className="mh-choices" role="radiogroup" aria-label="Trạng thái">
              <label><input form="section-form" type="radio" name="status" value="published" defaultChecked={section.status === "published"} /><span><b>Sẵn sàng</b>Lên app ở lần xuất bản tới</span></label>
              <label><input form="section-form" type="radio" name="status" value="draft" defaultChecked={section.status === "draft"} /><span><b>Nháp</b>Giữ lại, khách chưa thấy</span></label>
            </div>
            <label className="ui-switch"><input form="section-form" type="checkbox" name="is_active" defaultChecked={section.is_active} /><i aria-hidden="true" /><span>Bật mục<small>Tắt để tạm ẩn mà không xóa.</small></span></label>
            <button type="submit" form="section-form" className="ui-btn ui-btn-primary">Lưu thay đổi</button>
            <p className="ui-note">Lưu chỉ đổi bản nháp. Khách thấy sau khi bạn <Link className="ui-link" href="/admin/content/mobile-home#publish">xuất bản trang chủ</Link>. Sửa lần cuối {new Date(section.updated_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}.</p>
          </div>
        </section>

        <section className="ui-card" aria-labelledby="delete-title">
          <header className="ui-card-head"><div><h2 id="delete-title">Xóa mục</h2><p>Muốn tạm ẩn thì tắt &ldquo;Bật mục&rdquo;.</p></div></header>
          <form action={deleteSection}><input type="hidden" name="id" value={section.id} /><input type="hidden" name="confirm_delete" value="yes" />
            <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger confirmLabel="Xóa mục" message={`Xóa hẳn mục này? “${section.title}” và danh sách chọn tay của mục sẽ bị xóa khỏi bản nháp. Khách vẫn thấy cho tới khi bạn xuất bản.`}>Xóa mục này</ConfirmSubmit></form>
        </section>
      </aside>
    </div>
  </main>;
}
