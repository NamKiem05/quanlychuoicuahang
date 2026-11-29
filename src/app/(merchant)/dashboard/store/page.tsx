import type { Metadata } from "next";
import { redirect } from "next/navigation";
import StoreLocationPicker from "./location-picker";
import { updateStoreOrderAcceptance, updateStoreOrderHours, updateStoreProfile } from "../actions";
import { dashboardMessages, getMerchantContext } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { formatOrderHour, type OrderHours } from "@/lib/store-order-hours";
import "./order-hours.css";
import "../order-acceptance-switch.css";

export const metadata: Metadata = { title: "Cửa hàng | Quản lý cửa hàng" };

export default async function MerchantStorePage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, membership, store }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const [{ data: locationCoordinates }, { data: schedule, error: scheduleError }] = await Promise.all([
    supabase.rpc("get_store_location_coordinates", { requested_store_id: store.id }).maybeSingle(),
    supabase.from("stores").select("order_hours").eq("id", store.id).maybeSingle(),
  ]);
  const orderHours = (schedule?.order_hours ?? null) as OrderHours | null;
  const savedLocation = locationCoordinates as unknown as { latitude: number | null; longitude: number | null } | null;
  const message = query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content">
      <div className="dashboard-kicker">THIẾT LẬP GIAN HÀNG</div>
      <h1 className="admin-page-title">Cửa hàng</h1>
      <p className="dashboard-intro">Thông tin website và vị trí bán hàng của {store.name}.</p>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <section className="store-summary-card merchant-summary-card">
        <div>
          <div className="store-summary-label">WEBSITE CỬA HÀNG</div>
          <b>{store.name}</b>
          <span>/{store.slug}</span>
        </div>
        <div className="store-summary-actions">
          <span className={"status-badge status-" + store.status}>{store.status === "active" ? "Đang hoạt động" : store.status === "suspended" ? "Đã tạm dừng" : "Chờ duyệt"}</span>
          {store.status === "active" && <a className="store-preview-link" href={"/" + store.slug}>Xem website ↗</a>}
        </div>
      </section>
      {store.status !== "active" && <p className="dashboard-help approval-note">Gian hàng đang ở trạng thái bản nháp. Admin nền tảng cần duyệt trước khi cửa hàng hiển thị công khai.</p>}

      <section className="dashboard-card merchant-order-status-card">
        <div className="dashboard-card-heading">
          <div><span className="card-number">↗</span><h2>Nhận đơn trực tuyến</h2></div>
          <p>{store.accepts_orders ? "Khách có thể đặt hàng trong giờ nhận đơn." : "Khách vẫn xem được sản phẩm nhưng chưa thể đặt hàng."}</p>
        </div>
        <div className="merchant-order-status-row">
          <span className={"status-badge " + (store.accepts_orders ? "status-active" : "status-suspended")}>
            {store.accepts_orders ? "Đang nhận đơn" : "Đang tạm ngưng"}
          </span>
          {membership.role === "owner" ? (
            <form action={updateStoreOrderAcceptance}>
              <input type="hidden" name="accepts_orders" value={store.accepts_orders ? "false" : "true"} />
              <button type="submit" role="switch" aria-checked={store.accepts_orders} aria-label="Nhận đơn trực tuyến" className="merchant-order-acceptance-switch">
                <span aria-hidden="true">{store.accepts_orders ? "ON" : "OFF"}</span>
              </button>
            </form>
          ) : (
            <span className="dashboard-help">Chỉ chủ cửa hàng mới có thể thay đổi trạng thái này.</span>
          )}
        </div>
      </section>

      <section className="dashboard-card merchant-order-hours" id="order-hours">
        <div className="dashboard-card-heading">
          <div><h2>Giờ nhận đơn tự động</h2></div>
          <p>Giờ Việt Nam. Nếu giờ đóng sớm hơn giờ mở, quán nhận đơn qua nửa đêm.</p>
        </div>
        {scheduleError ? <p className="dashboard-help" role="alert">Chưa tải được lịch nhận đơn.</p> : membership.role === "owner" ? (
          <form className="dashboard-form" action={updateStoreOrderHours}>
            <label className="merchant-hours-checkbox"><input type="checkbox" name="schedule_enabled" defaultChecked={orderHours !== null} /> Áp dụng lịch nhận đơn</label>
            <p className="dashboard-help">Bỏ chọn ngày quán nghỉ. Công tắc nhận đơn vẫn có thể tạm ngưng nhận đơn trong giờ mở cửa.</p>
            {["Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy", "Chủ nhật"].map((label, index) => {
              const day = (index + 1) % 7;
              const window = orderHours?.[day];
              return (
                <fieldset className="merchant-hours-day" key={day}>
                  <legend>{label}</legend>
                  <label className="merchant-hours-checkbox"><input type="checkbox" name={`day_${day}`} defaultChecked={!orderHours || Boolean(window)} /> Nhận đơn</label>
                  <label>Mở lúc<input type="time" name={`opens_${day}`} defaultValue={formatOrderHour(window?.[0] ?? 480)} /></label>
                  <label>Đóng lúc<input type="time" name={`closes_${day}`} defaultValue={formatOrderHour(window?.[1] ?? 1260)} /></label>
                </fieldset>
              );
            })}
            <button className="secondary-submit" type="submit">Lưu lịch nhận đơn</button>
          </form>
        ) : <p className="dashboard-help">Chỉ chủ cửa hàng mới chỉnh được lịch nhận đơn.</p>}
      </section>

      <div className="merchant-store-details">
        <section className="dashboard-card">
          <div className="dashboard-card-heading">
            <div><span className="card-number">01</span><h2>Thông tin cơ bản</h2></div>
            <p>Thông tin hiển thị cho khách hàng.</p>
          </div>
          {membership.role === "owner" ? (
            <form className="dashboard-form merchant-store-form" action={updateStoreProfile}>
              <label>Tên cửa hàng<input name="name" required minLength={2} maxLength={120} defaultValue={store.name} /></label>
              <label>Đường dẫn cửa hàng <span className="field-hint">Chỉ dùng chữ thường, số và dấu gạch ngang</span><input name="slug" required maxLength={80} defaultValue={store.slug} /></label>
              <p className="dashboard-help">Đổi đường dẫn sẽ làm thay đổi địa chỉ website hiện tại: /{store.slug}</p>
              <label>Số điện thoại<input name="phone" type="tel" maxLength={30} defaultValue={store.phone ?? ""} placeholder="090 123 4567" /></label>
              <label>Địa chỉ<input name="address" maxLength={255} defaultValue={store.address ?? ""} placeholder="Địa chỉ cửa hàng" /></label>
              <button className="secondary-submit" type="submit">Lưu thông tin</button>
            </form>
          ) : (
            <dl>
              <div><dt>Tên cửa hàng</dt><dd>{store.name}</dd></div>
              <div><dt>Địa chỉ trang</dt><dd>/{store.slug}</dd></div>
              <div><dt>Số điện thoại</dt><dd>{store.phone || "Chưa thêm"}</dd></div>
              <div><dt>Địa chỉ</dt><dd>{store.address || "Chưa thêm"}</dd></div>
              <div><dt>Vai trò của bạn</dt><dd>Nhân viên</dd></div>
            </dl>
          )}
        </section>

        <section className="dashboard-card location-card">
          <div className="dashboard-card-heading">
            <div><span className="card-number">⌖</span><h2>Vị trí cửa hàng</h2></div>
            <p>Cần tọa độ để cửa hàng xuất hiện trong tìm kiếm bán kính 5 km.</p>
          </div>
          {membership.role === "owner" ? (
            <StoreLocationPicker
              initialLatitude={savedLocation?.latitude == null ? null : Number(savedLocation.latitude)}
              initialLongitude={savedLocation?.longitude == null ? null : Number(savedLocation.longitude)}
            />
          ) : (
            <p className="dashboard-help">Chỉ chủ cửa hàng mới có thể thay đổi vị trí.</p>
          )}
        </section>

      </div>
    </main>
  );
}
