import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import StoreLocationPicker from "./location-picker";
import { updateStoreOrderHours, updateStorePreparation, updateStoreProfile } from "../actions";
import { dashboardMessages, getStoreMode, requireDashboardPage } from "../data";
import CopyStoreLink from "../copy-store-link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { loadStoreCategoryOptions } from "@/lib/mvp-store-categories";
import { storeDisplayUrl, storeHref } from "@/lib/store-url";
import { findProvince, findWard } from "@/lib/vietnam-provinces";
import StoreAreaFields from "../store-area-fields";
import type { OrderHours } from "@/lib/store-order-hours";
import OrderHoursEditor from "./order-hours-editor";
import DescriptionField from "./description-field";
import "./store-settings.css";

export const metadata: Metadata = { title: "Cửa hàng | Quản lý cửa hàng" };

const statusLabels: Record<string, string> = { active: "Đang hoạt động", suspended: "Đã tạm dừng", draft: "Chờ duyệt" };

export default async function MerchantStorePage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, membership, store }, query] = await Promise.all([requireDashboardPage("/dashboard/store"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const owner = membership.role === "owner";
  const [{ data: locationCoordinates }, { data: details, error: detailsError }, { data: social, error: socialError }, { data: provinceRow, error: provinceError }, { data: planAllowsOrders }, { data: qrLive }, categories, mode, preparation] = await Promise.all([
    supabase.rpc("get_store_location_coordinates", { requested_store_id: store.id }).maybeSingle(),
    supabase.from("stores").select("order_hours, description, logo_url, business_category_id").eq("id", store.id).maybeSingle(),
    // Separate query: before migration 202611300011 the columns are missing and only these fields hide.
    supabase.from("stores").select("zalo_url, facebook_url").eq("id", store.id).maybeSingle(),
    // Separate for the same reason (migration 202612090004).
    supabase.from("stores").select("province_code, ward_code").eq("id", store.id).maybeSingle(),
    supabase.rpc("merchant_plan_allows_orders", { target_store: store.id }),
    // QR shows to customers only while SePay is connected too (migration 202612210002).
    supabase.rpc("store_bank_transfer_available", { target_store: store.id }),
    loadStoreCategoryOptions(supabase),
    getStoreMode(store.id),
    supabase.from("stores").select("preparation_minutes").eq("id", store.id).maybeSingle(),
  ]);
  const orderHours = (details?.order_hours ?? null) as OrderHours | null;
  const savedLocation = locationCoordinates as unknown as { latitude: number | null; longitude: number | null } | null;
  const hasLocation = savedLocation?.latitude != null && savedLocation?.longitude != null;
  const province = findProvince(provinceRow?.province_code);
  const ward = findWard(province, provinceRow?.ward_code);
  const categoryName = categories.options?.find((option) => option.id === details?.business_category_id)?.name ?? null;
  const message = query.message ? dashboardMessages[query.message] : undefined;
  // The address is "quan.growdesk.vn" where stores have subdomains, "growdesk.vn/quan" elsewhere.
  const link = storeDisplayUrl(store.slug);
  const subdomain = link.startsWith(`${store.slug}.`);
  const showPreparation = mode !== "retail";
  const takingOrders = store.accepts_orders && planAllowsOrders !== false;

  const related = [
    { href: "/dashboard/payment", title: "Thanh toán", text: qrLive === true ? "Khách quét được mã QR" : "Khách chưa quét được mã QR", done: qrLive === true },
    { href: "/dashboard/shipping", title: "Giao hàng", text: store.delivery_enabled ? `Giao trong ${(store.delivery_radius_m / 1000).toLocaleString("vi-VN")} km` : "Chỉ nhận tại quán", done: Boolean(store.delivery_enabled) },
    { href: "/dashboard/appearance", title: "Logo và giao diện", text: details?.logo_url ? "Đã có logo" : "Chưa có logo", done: Boolean(details?.logo_url) },
  ];

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Cấu hình cửa hàng</h1>
          <p className="ui-page-meta">Thông tin khách thấy trên website, giờ nhận đơn và vị trí của quán.</p>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {/* Store identity */}
      <section className="ui-card shop-hero">
        <span className="shop-hero-logo">
          {details?.logo_url
            ? <Image src={details.logo_url} width={56} height={56} alt="" unoptimized />
            : <span aria-hidden="true">{store.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>}
        </span>
        <div className="shop-hero-copy">
          <h2>{store.name}</h2>
          <p>{link}</p>
          <div className="shop-badges">
            <span className={`ui-badge ui-badge-${store.status === "active" ? "success" : "warning"}`}>{statusLabels[store.status] ?? store.status}</span>
            <span className={`ui-badge${takingOrders ? " ui-badge-success" : ""}`}>{takingOrders ? "Đang nhận đơn" : "Chưa nhận đơn"}</span>
            {categoryName && <span className="ui-badge">{categoryName}</span>}
          </div>
        </div>
        <div className="shop-hero-actions">
          <CopyStoreLink path={storeHref(store.slug)} className="ui-btn" />
          {store.status === "active" && <a className="ui-btn" href={storeHref(store.slug)} target="_blank" rel="noreferrer"><SidebarIcon name="eye" />Xem website</a>}
        </div>
      </section>
      {store.status !== "active" && <p className="ui-alert ui-alert-warning">Cửa hàng đang chờ duyệt. Website hiển thị công khai sau khi GrowDesk duyệt.</p>}

      <div className="shop-layout">
        <div className="shop-main">
          {/* Store information */}
          <section className="ui-card" id="store-info">
            <div className="ui-card-head"><div><h2>Thông tin cửa hàng</h2><p>Khách thấy các thông tin này trên website của quán.</p></div></div>
            {owner ? (
              <form action={updateStoreProfile}>
                <div className="ui-form-section">
                  <h3>Nhận diện</h3>
                  <div className="ui-form-grid">
                    <label className="ui-field"><span className="ui-required">Tên cửa hàng</span>
                      <input className="ui-input" name="name" required minLength={2} maxLength={120} defaultValue={store.name} />
                    </label>
                    <label className="ui-field">Ngành hàng
                      <input className="ui-input" value={categoryName ?? "Chưa chọn"} disabled readOnly />
                      <small className="ui-hint">Liên hệ GrowDesk nếu cần đổi.</small>
                    </label>
                    <label className="ui-field ui-span-full"><span className="ui-required">Đường dẫn website</span>
                      <span className="ui-group shop-slug">
                        {!subdomain && <span>{link.slice(0, link.length - store.slug.length)}</span>}
                        <input name="slug" required maxLength={80} defaultValue={store.slug} />
                        {subdomain && <span>{link.slice(store.slug.length)}</span>}
                      </span>
                      <small className="ui-hint">Chỉ dùng chữ thường, số và dấu gạch ngang. Đổi đường dẫn thì link cũ {link} không mở được nữa, hãy gửi link mới cho khách.</small>
                    </label>
                  </div>
                </div>

                {!detailsError && <div className="ui-form-section">
                  <h3>Giới thiệu</h3>
                  <DescriptionField initial={details?.description ?? ""} />
                </div>}

                <div className="ui-form-section">
                  <h3>Liên hệ</h3>
                  <div className="ui-form-grid">
                    {!provinceError && <StoreAreaFields fieldClassName="ui-field" labelClassName="shop-area-label" selectClassName="ui-select" initialProvince={province?.code} initialWard={ward?.code} />}
                    <label className="ui-field">Số điện thoại
                      <input className="ui-input" name="phone" type="tel" maxLength={30} defaultValue={store.phone ?? ""} placeholder="090 123 4567" autoComplete="tel" />
                    </label>
                    <label className="ui-field">Địa chỉ
                      <input className="ui-input" name="address" maxLength={255} defaultValue={store.address ?? ""} placeholder="Số nhà, tên đường" autoComplete="street-address" />
                    </label>
                    {!socialError && <>
                      <label className="ui-field">Zalo
                        <input className="ui-input" name="zalo_url" maxLength={200} defaultValue={social?.zalo_url ?? ""} placeholder="0901234567" />
                        <small className="ui-hint">Số điện thoại hoặc link zalo.me. Để trống nếu không dùng.</small>
                      </label>
                      <label className="ui-field">Facebook
                        <input className="ui-input" name="facebook_url" maxLength={300} defaultValue={social?.facebook_url ?? ""} placeholder="facebook.com/tenquan" />
                        <small className="ui-hint">Link trang của quán. Để trống nếu không dùng.</small>
                      </label>
                    </>}
                  </div>
                </div>
                <div className="ui-form-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu thông tin</button></div>
              </form>
            ) : (
              <dl className="shop-readonly">
                <div><dt>Tên cửa hàng</dt><dd>{store.name}</dd></div>
                <div><dt>Đường dẫn</dt><dd>{link}</dd></div>
                <div><dt>Số điện thoại</dt><dd>{store.phone || "Chưa thêm"}</dd></div>
                {!provinceError && <div><dt>Phường/Xã, Tỉnh/Thành phố</dt><dd>{province && ward ? `${ward.name}, ${province.name}` : "Chưa chọn"}</dd></div>}
                <div><dt>Địa chỉ</dt><dd>{store.address || "Chưa thêm"}</dd></div>
                <div><dt>Giới thiệu</dt><dd>{details?.description || "Chưa thêm"}</dd></div>
                {!socialError && <div><dt>Zalo</dt><dd>{social?.zalo_url || "Chưa thêm"}</dd></div>}
                {!socialError && <div><dt>Facebook</dt><dd>{social?.facebook_url || "Chưa thêm"}</dd></div>}
              </dl>
            )}
          </section>

          {/* Order schedule */}
          <section className="ui-card" id="order-hours">
            <div className="ui-card-head"><div><h2>Giờ nhận đơn</h2><p>Giờ Việt Nam. Mỗi ngày tối đa 3 khung giờ; giờ đóng sớm hơn giờ mở nghĩa là nhận đơn qua nửa đêm.</p></div></div>
            {detailsError ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được lịch nhận đơn. Hãy tải lại trang.</p> : owner ? (
              <form action={updateStoreOrderHours}>
                <OrderHoursEditor hours={orderHours} />
                <div className="ui-form-actions shop-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu giờ nhận đơn</button></div>
              </form>
            ) : <p className="ui-note">Chỉ chủ cửa hàng mới chỉnh được giờ nhận đơn.</p>}
          </section>

          {showPreparation && (
            <section className="ui-card" id="preparation">
              <div className="ui-card-head"><div><h2>Thời gian chuẩn bị món</h2><p>Tính từ lúc quán nhận đơn đến khi món sẵn sàng, không gồm thời gian giao hàng.</p></div></div>
              {!preparation.data ? (
                <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được thời gian chuẩn bị món. Hãy tải lại trang.</p>
              ) : owner ? (
                <form action={updateStorePreparation}>
                  <input type="hidden" name="__active_store_id" value={store.id} />
                  <label className="ui-field shop-minutes">Thời gian chuẩn bị mỗi đơn
                    <span className="ui-group"><input type="number" name="preparation_minutes" min={1} max={240} step={1} inputMode="numeric"
                      placeholder="Ví dụ 20" defaultValue={preparation.data.preparation_minutes ?? ""} aria-describedby="preparation-help" /><span>phút</span></span>
                  </label>
                  <p className="ui-note shop-minutes-note" id="preparation-help">Từ 1 đến 240 phút. Để trống thì ứng dụng dùng 15 phút để ước tính thời gian giao hàng.</p>
                  <div className="ui-form-actions shop-actions"><button className="ui-btn ui-btn-primary" type="submit">Lưu thời gian chuẩn bị</button></div>
                </form>
              ) : (
                <p className="ui-note">{preparation.data.preparation_minutes ? `${preparation.data.preparation_minutes} phút mỗi đơn.` : "Chưa thiết lập."} Chỉ chủ cửa hàng mới thay đổi được.</p>
              )}
            </section>
          )}

          {/* Location */}
          <section className="ui-card shop-location" id="store-location">
            <div className="ui-card-head">
              <div><h2>Vị trí trên bản đồ</h2><p>Dùng để khách tìm quán gần họ (bán kính 5 km) và tính khoảng cách giao hàng.</p></div>
              <span className={`ui-badge ui-badge-${hasLocation ? "success" : "warning"}`}>{hasLocation ? "Đã ghim" : "Chưa ghim"}</span>
            </div>
            {owner ? (
              <StoreLocationPicker
                initialLatitude={savedLocation?.latitude == null ? null : Number(savedLocation.latitude)}
                initialLongitude={savedLocation?.longitude == null ? null : Number(savedLocation.longitude)}
              />
            ) : <p className="ui-note">Chỉ chủ cửa hàng mới thay đổi được vị trí.</p>}
          </section>
        </div>

        <aside className="shop-side">
          {/* Related settings */}
          <section className="ui-card">
            <div className="ui-card-head"><div><h2>Thiết lập liên quan</h2><p>Các phần khách sẽ gặp khi đặt món.</p></div></div>
            <ul className="shop-links">
              {related.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>
                    <span><b>{item.title}</b><small data-done={item.done}>{item.text}</small></span>
                    <SidebarIcon name="arrowRight" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {/* In-page navigation */}
          <nav className="ui-card shop-toc" aria-label="Đi tới phần">
            <h2>Trên trang này</h2>
            <a href="#store-info">Thông tin cửa hàng</a>
            <a href="#order-hours">Giờ nhận đơn</a>
            {showPreparation && <a href="#preparation">Thời gian chuẩn bị món</a>}
            <a href="#store-location">Vị trí trên bản đồ</a>
          </nav>
        </aside>
      </div>
    </main>
  );
}
