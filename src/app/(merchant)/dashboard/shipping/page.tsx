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
  return <main className="admin-content shipping-page"><header><span>CỬA HÀNG / VẬN CHUYỂN</span><h1>Cấu hình vận chuyển</h1>{ghn ? <><p>Kết nối dịch vụ vận chuyển cho {store.name}.</p><p><Link href="/dashboard/shipping/simulation">Mở mô phỏng quy trình GHN →</Link></p></> : <p>Thiết lập giao hàng tận nơi do {store.name} tự giao.</p>}</header><Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />{ghn && membership.role === "owner" && <Suspense fallback={<section className="shipping-card" role="status">Đang tải tài khoản vận chuyển…</section>}><AccountConfiguration /></Suspense>}<section className="shipping-card shipping-store-delivery"><div className="shipping-card-heading"><div><span className="shipping-kicker">GIAO HÀNG NỘI BỘ</span><h2>Giao hàng của cửa hàng</h2><p>Tự giao đơn trong khu vực phục vụ của cửa hàng.</p></div><span className={store.delivery_enabled ? "shipping-status connected" : "shipping-status"}>{store.delivery_enabled ? "Đang bật" : "Đang tắt"}</span></div>{membership.role === "owner" ? <form className="shipping-delivery-form" action={updateStoreDeliverySettings}><input type="hidden" name="__active_store_id" value={store.id} /><fieldset className="shipping-modes"><legend className="shipping-field-label">Hình thức nhận hàng</legend><div className="shipping-modes-options"><label className="shipping-toggle"><input type="checkbox" name="pickup_enabled" defaultChecked={pickupEnabled} /><span className="shipping-toggle-switch" aria-hidden="true" /><span className="shipping-toggle-text"><b>Nhận tại cửa hàng</b><small>Khách đặt trước rồi đến lấy.</small></span></label><label className="shipping-toggle"><input type="checkbox" name="delivery_enabled" defaultChecked={store.delivery_enabled} /><span className="shipping-toggle-switch" aria-hidden="true" /><span className="shipping-toggle-text"><b>Giao tận nơi</b><small>Cửa hàng tự giao trong bán kính bên dưới.</small></span></label></div><small className="shipping-field-hint">Bật ít nhất một hình thức. Quán chỉ giao hàng thì tắt &ldquo;Nhận tại cửa hàng&rdquo;.</small></fieldset><div className="shipping-delivery-fields"><label className="shipping-field"><span className="shipping-field-label">Bán kính giao hàng</span><span className="shipping-input"><input name="delivery_radius_km" type="number" step="0.5" min="0.5" max="20" required defaultValue={Number(store.delivery_radius_m) / 1000} /><em aria-hidden="true">km</em></span><small className="shipping-field-hint">Từ 0,5 đến 20 km quanh cửa hàng.</small></label><label className="shipping-field"><span className="shipping-field-label">Phí giao hàng</span><span className="shipping-input"><input name="delivery_fee_vnd" type="number" min="0" step="1000" required defaultValue={Number(store.delivery_fee_vnd)} /><em aria-hidden="true">₫</em></span><small className="shipping-field-hint">Nhập 0 để miễn phí giao hàng.</small></label><label className="shipping-field"><span className="shipping-field-label">Giao khi đơn từ</span><span className="shipping-input"><input name="delivery_min_order_vnd" type="number" min="0" step="1000" defaultValue={deliveryMinimum} placeholder="0" /><em aria-hidden="true">₫</em></span><small className="shipping-field-hint">Tính trên tiền món, chưa trừ khuyến mãi. Nhập 0 nếu đơn nào cũng giao.</small></label></div><div className="shipping-delivery-info" role="note"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/></svg><p>Bán kính được tính theo đường chim bay từ tọa độ cửa hàng. Hãy <Link href="/dashboard/store">lưu tọa độ cửa hàng</Link> trước khi bật giao hàng.</p></div><div className="shipping-delivery-actions"><button className="shipping-primary" type="submit">Lưu cài đặt giao hàng</button></div></form> : <div className="shipping-delivery-summary"><p>{!pickupEnabled ? "Cửa hàng chỉ giao tận nơi, không nhận tại quán." : store.delivery_enabled ? "Khách có thể nhận tại cửa hàng hoặc chọn giao tận nơi." : "Khách hiện chỉ có thể đến lấy hàng tại cửa hàng."}</p><dl><div><dt>Bán kính phục vụ</dt><dd>{Number(store.delivery_radius_m) / 1000} km</dd></div><div><dt>Phí giao hàng</dt><dd>{Number(store.delivery_fee_vnd).toLocaleString("vi-VN")}₫</dd></div><div><dt>Giao khi đơn từ</dt><dd>{deliveryMinimum > 0 ? `${deliveryMinimum.toLocaleString("vi-VN")}₫` : "Không giới hạn"}</dd></div></dl><p className="shipping-note">Chỉ chủ cửa hàng mới có thể thay đổi cài đặt này.</p></div>}</section>{ghn && <><section className="shipping-card"><div className="shipping-card-heading"><div><span className="shipping-kicker">DỊCH VỤ VẬN CHUYỂN</span><h2>Giao Hàng Nhanh <small>GHN</small></h2><p>Kết nối cửa hàng GHN của bạn trên môi trường thử nghiệm.</p></div><span className={connection ? "shipping-status connected" : "shipping-status"}>{connection ? "Đã kết nối thử nghiệm" : "Chưa kết nối"}</span></div><div className="shipping-notice"><b>GHN Staging</b><p>Dùng thông tin người nhận thử nghiệm khi tạo vận đơn.</p></div>{membership.role !== "owner" ? <p className="shipping-note">Chỉ chủ cửa hàng có thể quản lý thông tin kết nối GHN.</p> : unavailable ? <p className="shipping-error" role="alert">Chưa tải được cấu hình GHN. Hãy kiểm tra cấu hình máy chủ và cập nhật cơ sở dữ liệu.</p> : <GhnConnectionForm storeId={store.id} connection={connection} />}</section>{packagingAvailable && <PackagingProfiles storeId={store.id} profiles={packaging} />}</>}</main>;
}
