import Image from "next/image";
import { createStore } from "./actions";
import StoreLocationPicker from "./store/location-picker";
import StoreNameFields from "./store-name-fields";
import { storeUrlPrefix } from "@/lib/store-url";
import StoreAreaFields from "./store-area-fields";

type Category = { id: string; name: string };

/**
 * First-run screen for an account without a store: a centred welcome that rises to the top,
 * then the create-store form. `animate` is off when the page is shown again after a submit
 * (e.g. with an error message) so the intro does not replay.
 */
export default function StoreOnboarding({ platformName, faviconUrl, categories, animate }: {
  platformName: string;
  /** Platform favicon from admin settings; the same default as the root layout when unset. */
  faviconUrl: string | null;
  categories: Category[] | null;
  animate: boolean;
}) {
  const unavailable = !categories || categories.length === 0;
  return (
    <main className={`onboard${animate ? " is-animated" : ""}`}>
      <div className="onboard-intro">
        <Image className="onboard-mark" src={faviconUrl || "/default-favicon.ico"} width={64} height={64} alt="" unoptimized />
        <h1>Chào mừng đến với <span>{platformName}</span></h1>
        <p>Hãy tạo cửa hàng đầu tiên của bạn. Chỉ mất khoảng một phút.</p>
      </div>

      <div className="onboard-body">
        <ol className="onboard-steps" aria-label="Các bước bắt đầu">
          <li className="is-current" aria-current="step"><span>1</span>Tạo cửa hàng</li>
          <li><span>2</span>Chọn gói hoặc dùng thử</li>
          <li><span>3</span>Thêm món và nhận đơn</li>
        </ol>

        <form className="onboard-card" action={createStore}>
          <fieldset className="onboard-section" disabled={unavailable}>
            <legend><span>01</span>Cửa hàng của bạn</legend>
            <div className="onboard-field">
              <span className="onboard-label" id="onboard-category">Loại hình kinh doanh <b>*</b></span>
              {!categories ? (
                <p className="onboard-alert" role="alert">Không tải được ngành hàng. Hãy liên hệ quản trị viên để kiểm tra cấu hình.</p>
              ) : categories.length === 0 ? (
                <p className="onboard-alert" role="alert">Chưa có ngành hàng. Quản trị viên cần thêm ngành hàng trước khi tạo cửa hàng.</p>
              ) : (
                <div className="onboard-categories" role="radiogroup" aria-labelledby="onboard-category">
                  {categories.map((category) => (
                    <label key={category.id} className="onboard-category">
                      <input type="radio" name="business_category_id" value={category.id} required defaultChecked={categories.length === 1} />
                      <span className="onboard-category-mark" aria-hidden="true">{category.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>
                      <span className="onboard-category-name">{category.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <StoreNameFields urlPrefix={storeUrlPrefix()} />
          </fieldset>

          <fieldset className="onboard-section" disabled={unavailable}>
            <legend><span>02</span>Liên hệ</legend>
            <div className="onboard-grid">
              <StoreAreaFields fieldClassName="onboard-field" labelClassName="onboard-label" />
              <label className="onboard-field">
                <span className="onboard-label">Địa chỉ</span>
                <input name="address" maxLength={255} placeholder="Số nhà, tên đường" autoComplete="street-address" />
              </label>
              <label className="onboard-field">
                <span className="onboard-label">Số điện thoại</span>
                <input name="phone" type="tel" maxLength={30} placeholder="090 123 4567" autoComplete="tel" />
              </label>
            </div>
          </fieldset>

          <fieldset className="onboard-section" disabled={unavailable}>
            <legend><span>03</span>Vị trí trên bản đồ <small>Không bắt buộc</small></legend>
            <p className="onboard-hint">Giúp khách tìm đường đến quán và tính phí giao hàng chính xác hơn.</p>
            <StoreLocationPicker initialLatitude={null} initialLongitude={null} embedded />
          </fieldset>

          <div className="onboard-footer">
            <p>Bạn có thể đổi các thông tin này sau. Bước tiếp theo là chọn gói hoặc dùng thử để bắt đầu nhận đơn.</p>
            <button className="onboard-submit" type="submit" disabled={unavailable}>Tạo cửa hàng <span aria-hidden="true">→</span></button>
          </div>
        </form>
      </div>
    </main>
  );
}
