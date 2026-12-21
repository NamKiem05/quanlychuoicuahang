import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import StoreLocationPicker from "./location-picker";
import { updateStoreOrderAcceptance, updateStoreOrderHours, updateStorePreparation, updateStoreProfile } from "../actions";
import { dashboardMessages, getStoreMode, requireDashboardPage } from "../data";
import CopyStoreLink from "../copy-store-link";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { loadStoreCategoryOptions } from "@/lib/mvp-store-categories";
import { storeDisplayUrl, storeHref, storeUrlPrefix } from "@/lib/store-url";
import { findProvince, findWard } from "@/lib/vietnam-provinces";
import StoreAreaFields from "../store-area-fields";
import type { OrderHours } from "@/lib/store-order-hours";
import OrderHoursEditor from "./order-hours-editor";
import DescriptionField from "./description-field";
import "./order-hours.css";
import "../order-acceptance-switch.css";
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
  const prefix = storeUrlPrefix();
  const takingOrders = store.accepts_orders && planAllowsOrders !== false;

  const related = [
    { href: "/dashboard/payment", title: "Thanh toán", text: qrLive === true ? "Khách quét được mã QR" : "Khách chưa quét được mã QR", done: qrLive === true },
    { href: "/dashboard/shipping", title: "Giao hàng", text: store.delivery_enabled ? `Giao trong ${(store.delivery_radius_m / 1000).toLocaleString("vi-VN")} km` : "Chỉ nhận tại quán", done: Boolean(store.delivery_enabled) },
    { href: "/dashboard/appearance", title: "Logo và giao diện", text: details?.logo_url ? "Đã có logo" : "Chưa có logo", done: Boolean(details?.logo_url) },
  ];

  return (
    <main className="admin-content shop-page">
      <header className="shop-header">
        <div className="dashboard-kicker">CỬA HÀNG / CẤU HÌNH</div>
        <h1 className="admin-page-title">Cấu hình cửa hàng</h1>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {/* Store identity */}
      <section className="shop-hero">
        <span className="shop-hero-logo">
          {details?.logo_url
            ? <Image src={details.logo_url} width={64} height={64} alt="" unoptimized />
            : <span aria-hidden="true">{store.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>}
        </span>
        <div className="shop-hero-copy">
          <h2>{store.name}</h2>
          <p className="shop-hero-link">{storeDisplayUrl(store.slug)}</p>
          <div className="shop-badges">
            <span className={`shop-badge is-${store.status === "active" ? "good" : "warn"}`}>{statusLabels[store.status] ?? store.status}</span>
            <span className={`shop-badge is-${takingOrders ? "good" : "muted"}`}>{takingOrders ? "Đang nhận đơn" : "Chưa nhận đơn"}</span>
            {categoryName && <span className="shop-badge">{categoryName}</span>}
          </div>
        </div>
        <div className="shop-hero-actions">
          <CopyStoreLink path={storeHref(store.slug)} />
          {store.status === "active" && <a className="shop-button" href={storeHref(store.slug)} target="_blank" rel="noreferrer">Xem website ↗</a>}
        </div>
      </section>
      {store.status !== "active" && <p className="shop-alert">Cửa hàng đang chờ duyệt. Admin nền tảng cần duyệt trước khi website hiển thị công khai.</p>}

      <div className="shop-layout">
        <div className="shop-main">
          {/* Store information */}
          <section className="shop-card" id="store-info">
            <div className="shop-card-heading"><div><h2>Thông tin cửa hàng</h2><p>Khách thấy các thông tin này trên website của quán.</p></div></div>
            {owner ? (
              <form className="shop-form" action={updateStoreProfile}>
                <h3 className="shop-group shop-wide">Nhận diện</h3>
                <label className="shop-field">
                  <span className="shop-label">Tên cửa hàng</span>
                  <input name="name" required minLength={2} maxLength={120} defaultValue={store.name} />
                </label>
                <label className="shop-field">
                  <span className="shop-label">Ngành hàng <small>Liên hệ quản trị viên nếu cần đổi</small></span>
                  <input value={categoryName ?? "Chưa chọn"} readOnly />
                </label>
                <label className="shop-field shop-wide">
                  <span className="shop-label">Đường dẫn website <small>Chữ thường, số và dấu gạch ngang</small></span>
                  <span className="shop-slug">{prefix && <span>{prefix}</span>}<input name="slug" required maxLength={80} defaultValue={store.slug} /></span>
                  <span className="shop-hint">Đổi đường dẫn thì link cũ /{store.slug} sẽ không mở được nữa. Hãy gửi lại link mới cho khách.</span>
                </label>

                {!detailsError && <>
                  <h3 className="shop-group shop-wide">Giới thiệu</h3>
                  <DescriptionField initial={details?.description ?? ""} />
                </>}

                <h3 className="shop-group shop-wide">Liên hệ</h3>
                {!provinceError && <StoreAreaFields fieldClassName="shop-field" labelClassName="shop-label" initialProvince={province?.code} initialWard={ward?.code} />}
                <label className="shop-field">
                  <span className="shop-label">Số điện thoại</span>
                  <input name="phone" type="tel" maxLength={30} defaultValue={store.phone ?? ""} placeholder="090 123 4567" autoComplete="tel" />
                </label>
                <label className="shop-field">
                  <span className="shop-label">Địa chỉ</span>
                  <input name="address" maxLength={255} defaultValue={store.address ?? ""} placeholder="Số nhà, tên đường" autoComplete="street-address" />
                </label>
                {!socialError && <>
                  <label className="shop-field">
                    <span className="shop-label">Zalo <small>Số điện thoại hoặc link zalo.me</small></span>
                    <input name="zalo_url" maxLength={200} defaultValue={social?.zalo_url ?? ""} placeholder="0901234567" />
                  </label>
                  <label className="shop-field">
                    <span className="shop-label">Facebook <small>Link trang của quán</small></span>
                    <input name="facebook_url" maxLength={300} defaultValue={social?.facebook_url ?? ""} placeholder="facebook.com/tenquan" />
                  </label>
                  <span className="shop-hint shop-wide">Khách bấm vào để nhắn Zalo hoặc mở trang Facebook của quán. Để trống nếu không dùng.</span>
                </>}
                <div className="shop-form-footer shop-wide"><button className="shop-primary" type="submit">Lưu thông tin</button></div>
              </form>
            ) : (
              <dl className="shop-readonly">
                <div><dt>Tên cửa hàng</dt><dd>{store.name}</dd></div>
                <div><dt>Đường dẫn</dt><dd>/{store.slug}</dd></div>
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
          <section className="shop-card merchant-order-hours" id="order-hours">
            <div className="shop-card-heading"><div><h2>Giờ nhận đơn</h2><p>Giờ Việt Nam. Mỗi ngày tối đa 3 khung giờ; giờ đóng sớm hơn giờ mở nghĩa là nhận đơn qua nửa đêm.</p></div></div>
            {detailsError ? <p className="shop-alert" role="alert">Chưa tải được lịch nhận đơn.</p> : owner ? (
              <form className="dashboard-form" action={updateStoreOrderHours}>
                <OrderHoursEditor hours={orderHours} />
                <div className="shop-form-footer"><button className="shop-primary" type="submit">Lưu giờ nhận đơn</button></div>
              </form>
            ) : <p className="shop-muted">Chỉ chủ cửa hàng mới chỉnh được giờ nhận đơn.</p>}
          </section>

          {mode !== "retail" && (
            <section className="shop-card" id="preparation">
              <div className="shop-card-heading">
                <div>
                  <h2>Thời gian chuẩn bị món</h2>
                  <p>Tính từ lúc quán nhận đơn đến khi món sẵn sàng. Không tính thời gian giao hàng.</p>
                </div>
              </div>
              {!preparation.data ? (
                <p className="shop-alert" role="alert">Chưa tải được thời gian chuẩn bị món.</p>
              ) : owner ? (
                <form className="dashboard-form" action={updateStorePreparation}>
                  <input type="hidden" name="__active_store_id" value={store.id} />
                  <label className="shop-field">
                    <span className="shop-label">Số phút chuẩn bị mỗi đơn</span>
                    <input type="number" name="preparation_minutes" min={1} max={240} step={1} inputMode="numeric"
                      placeholder="Ví dụ 20" defaultValue={preparation.data.preparation_minutes ?? ""} aria-describedby="preparation-help" />
                  </label>
                  <p className="shop-muted" id="preparation-help">Nhập từ 1 đến 240 phút. Nếu để trống, ứng dụng dùng 15 phút để ước tính thời gian giao hàng.</p>
                  <div className="shop-form-footer"><button className="shop-primary" type="submit">Lưu thời gian chuẩn bị</button></div>
                </form>
              ) : (
                <p className="shop-muted">{preparation.data.preparation_minutes ? `${preparation.data.preparation_minutes} phút mỗi đơn.` : "Chưa thiết lập."} Chỉ chủ cửa hàng mới có thể thay đổi.</p>
              )}
            </section>
          )}

          {/* Location */}
          <section className="shop-card shop-location" id="store-location">
            <div className="shop-card-heading">
              <div><h2>Vị trí trên bản đồ</h2><p>Dùng để khách tìm quán gần họ (bán kính 5 km) và tính khoảng cách giao hàng.</p></div>
              <span className={`shop-badge is-${hasLocation ? "good" : "warn"}`}>{hasLocation ? "Đã ghim" : "Chưa ghim"}</span>
            </div>
            {owner ? (
              <StoreLocationPicker
                initialLatitude={savedLocation?.latitude == null ? null : Number(savedLocation.latitude)}
                initialLongitude={savedLocation?.longitude == null ? null : Number(savedLocation.longitude)}
              />
            ) : <p className="shop-muted">Chỉ chủ cửa hàng mới thay đổi được vị trí.</p>}
          </section>
        </div>

        <aside className="shop-side">
          {/* Online ordering */}
          <section className="shop-card">
            <div className="shop-card-heading">
              <div>
                <h2>Nhận đơn trực tuyến</h2>
                <p>{store.accepts_orders ? "Khách đặt được món trong giờ nhận đơn." : "Khách vẫn xem được thực đơn nhưng chưa đặt được món."}</p>
              </div>
              {owner ? (
                <form action={updateStoreOrderAcceptance}>
                  <input type="hidden" name="accepts_orders" value={store.accepts_orders ? "false" : "true"} />
                  <button type="submit" role="switch" aria-checked={store.accepts_orders} aria-label="Nhận đơn trực tuyến" className="merchant-order-acceptance-switch">
                    <span aria-hidden="true">{store.accepts_orders ? "ON" : "OFF"}</span>
                  </button>
                </form>
              ) : <span className={`shop-badge is-${store.accepts_orders ? "good" : "muted"}`}>{store.accepts_orders ? "Đang bật" : "Đang tắt"}</span>}
            </div>
            {planAllowsOrders === false && (
              <p className="shop-alert">Cửa hàng chưa có gói dịch vụ còn hiệu lực nên chưa nhận được đơn, kể cả khi công tắc đang bật. {owner && <Link href="/merchant-plan">Chọn gói hoặc dùng thử →</Link>}</p>
            )}
            {!owner && <p className="shop-muted">Chỉ chủ cửa hàng mới thay đổi được trạng thái này.</p>}
          </section>

          {/* Related settings */}
          <section className="shop-card">
            <div className="shop-card-heading"><div><h2>Thiết lập liên quan</h2><p>Các phần khách sẽ gặp khi đặt món.</p></div></div>
            <ul className="shop-links">
              {related.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>
                    <span className={`shop-link-dot${item.done ? " is-done" : ""}`} aria-hidden="true" />
                    <span><b>{item.title}</b><small>{item.text}</small></span>
                    <span aria-hidden="true" className="shop-link-arrow">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {/* In-page navigation */}
          <nav className="shop-card shop-toc" aria-label="Đi tới phần">
            <span>Trên trang này</span>
            <a href="#store-info">Thông tin cửa hàng</a>
            <a href="#order-hours">Giờ nhận đơn</a>
            <a href="#store-location">Vị trí trên bản đồ</a>
          </nav>
        </aside>
      </div>
    </main>
  );
}
