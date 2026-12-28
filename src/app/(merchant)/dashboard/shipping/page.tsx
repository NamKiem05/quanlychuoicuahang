import Link from "next/link";
import { Suspense } from "react";
import AccountConfiguration from "./account-configuration";
import { redirect } from "next/navigation";
import { dashboardMessages, requireDashboardPage } from "../data";
import { updateStoreDeliverySettings } from "../actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import PackagingProfiles from "./packaging-form";
import type { PackagingProfile } from "@/lib/shipping/packaging";
import GhnConnectionForm from "./connection-form";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import "./shipping.css";
import { featureEnabled } from "@/lib/mvp-features";
export const metadata = {title:"Vận chuyển | Quản lý cửa hàng"};
export const instant = false;
export default async function ShippingPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const {store,membership}=await requireDashboardPage("/dashboard/shipping"); if(!store || !membership) redirect("/dashboard");
  const query = await searchParams;
  const message = query.message ? dashboardMessages[query.message] : undefined;
  let connection:{shop_id:number;shop_name:string;checked_at:string}|null=null; let unavailable=false;
  let packaging: PackagingProfile[] = [];
  let packagingAvailable = false;
  // MVP: GHN is switched off, so only the store's own delivery settings are shown.
  const ghn = featureEnabled("ghn");
  // Read on its own so the page still opens before these columns' migrations are applied.
  const { data: fulfillmentRow } = await (await createClient())
    .from("stores").select("delivery_min_order_vnd, pickup_enabled").eq("id", store.id).maybeSingle();
  const deliveryMinimum = Number(fulfillmentRow?.delivery_min_order_vnd ?? 0);
  const pickupEnabled = fulfillmentRow?.pickup_enabled !== false;
  if(ghn && membership.role === "owner") {
    try {const {data,error}=await createAdminClient().from("store_ghn_connections").select("shop_id,shop_name,checked_at").eq("store_id",store.id).maybeSingle(); if(error) unavailable=true; else connection=data;} catch {unavailable=true;}
  }
  if (ghn && membership.role === "owner") {
    try {
      const { data, error } = await createAdminClient().from("store_ghn_packaging")
        .select("id,name,kind,packing_rule,weight_g,length_cm,width_cm,height_cm").eq("store_id", store.id).order("name").order("id");
      if (!error) {
        packaging = data;
        packagingAvailable = true;
      }
    } catch { /* Packaging migration is not available yet. */ }
  }
  const owner = membership.role === "owner";
  const radiusKm = Number(store.delivery_radius_m) / 1000;
  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Vận chuyển</h1>
        <p className="ui-page-meta">Cách khách nhận món: đến lấy tại quán hoặc quán tự giao tận nơi.</p>
      </div>
      {ghn && <div className="ui-page-actions"><Link className="ui-btn" href="/dashboard/shipping/simulation">Mô phỏng quy trình GHN</Link></div>}
    </header>
    <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
    {ghn && membership.role === "owner" && <Suspense fallback={<section className="shipping-card" role="status">Đang tải tài khoản vận chuyển…</section>}><AccountConfiguration /></Suspense>}
    <section className="ui-card">
      <div className="ui-card-head">
        <div><h2>Giao hàng của cửa hàng</h2><p>Quán tự giao đơn trong khu vực phục vụ.</p></div>
        <span className={`ui-badge${store.delivery_enabled ? " ui-badge-success" : ""}`}>{store.delivery_enabled ? "Đang giao tận nơi" : "Chưa giao tận nơi"}</span>
      </div>
      {owner ? <form action={updateStoreDeliverySettings}>
        <input type="hidden" name="__active_store_id" value={store.id} />
        <fieldset className="shipping-modes">
          <legend>Hình thức nhận hàng</legend>
          <div className="ui-form-grid">
            <label className="ui-switch"><input type="checkbox" name="pickup_enabled" defaultChecked={pickupEnabled} /><i aria-hidden="true" /><span>Nhận tại cửa hàng<small>Khách đặt trước rồi đến lấy.</small></span></label>
            <label className="ui-switch"><input type="checkbox" name="delivery_enabled" defaultChecked={store.delivery_enabled} /><i aria-hidden="true" /><span>Giao tận nơi<small>Quán tự giao trong bán kính bên dưới.</small></span></label>
          </div>
          <p className="ui-hint">Bật ít nhất một hình thức. Quán chỉ giao hàng thì tắt &ldquo;Nhận tại cửa hàng&rdquo;.</p>
        </fieldset>
        <div className="shipping-delivery-fields">
          <label className="ui-field"><span className="ui-required">Bán kính giao hàng</span>
            <span className="ui-group"><input name="delivery_radius_km" type="number" step="0.5" min="0.5" max="20" required defaultValue={radiusKm} /><span>km</span></span>
            <small className="ui-hint">Từ 0,5 đến 20 km quanh cửa hàng.</small>
          </label>
          <label className="ui-field"><span className="ui-required">Phí giao hàng</span>
            <span className="ui-group"><input name="delivery_fee_vnd" type="number" min="0" step="1000" required defaultValue={Number(store.delivery_fee_vnd)} /><span>đ</span></span>
            <small className="ui-hint">Nhập 0 để miễn phí giao hàng.</small>
          </label>
          <label className="ui-field">Giao khi đơn từ
            <span className="ui-group"><input name="delivery_min_order_vnd" type="number" min="0" step="1000" defaultValue={deliveryMinimum} placeholder="0" /><span>đ</span></span>
            <small className="ui-hint">Tính trên tiền món, chưa trừ khuyến mãi. Nhập 0 nếu đơn nào cũng giao.</small>
          </label>
        </div>
        <div className="ui-alert ui-alert-info" role="note"><SidebarIcon name="pin" /><p>Bán kính tính theo đường chim bay từ vị trí cửa hàng. Hãy <Link href="/dashboard/store#store-location">ghim vị trí cửa hàng</Link> trước khi bật giao tận nơi.</p></div>
        <div className="ui-form-actions shipping-save"><button className="ui-btn ui-btn-primary" type="submit">Lưu cài đặt giao hàng</button></div>
      </form> : <>
        <p className="shipping-summary-text">{!pickupEnabled ? "Cửa hàng chỉ giao tận nơi, không nhận tại quán." : store.delivery_enabled ? "Khách nhận tại cửa hàng hoặc chọn giao tận nơi." : "Khách hiện chỉ đến lấy món tại cửa hàng."}</p>
        <dl className="shipping-summary">
          <div><dt>Bán kính phục vụ</dt><dd>{radiusKm.toLocaleString("vi-VN")} km</dd></div>
          <div><dt>Phí giao hàng</dt><dd>{Number(store.delivery_fee_vnd).toLocaleString("vi-VN")}đ</dd></div>
          <div><dt>Giao khi đơn từ</dt><dd>{deliveryMinimum > 0 ? `${deliveryMinimum.toLocaleString("vi-VN")}đ` : "Không giới hạn"}</dd></div>
        </dl>
        <p className="ui-note">Chỉ chủ cửa hàng mới thay đổi được cài đặt này.</p>
      </>}
    </section>
    {ghn && <><section className="shipping-card"><div className="shipping-card-heading"><div><span className="shipping-kicker">DỊCH VỤ VẬN CHUYỂN</span><h2>Giao Hàng Nhanh <small>GHN</small></h2><p>Kết nối cửa hàng GHN của bạn trên môi trường thử nghiệm.</p></div><span className={connection ? "shipping-status connected" : "shipping-status"}>{connection ? "Đã kết nối thử nghiệm" : "Chưa kết nối"}</span></div><div className="shipping-notice"><b>GHN Staging</b><p>Dùng thông tin người nhận thử nghiệm khi tạo vận đơn.</p></div>{membership.role !== "owner" ? <p className="shipping-note">Chỉ chủ cửa hàng có thể quản lý thông tin kết nối GHN.</p> : unavailable ? <p className="shipping-error" role="alert">Chưa tải được cấu hình GHN. Hãy kiểm tra cấu hình máy chủ và cập nhật cơ sở dữ liệu.</p> : <GhnConnectionForm storeId={store.id} connection={connection} />}</section>{packagingAvailable && <PackagingProfiles storeId={store.id} profiles={packaging} />}</>}
  </main>;
}
