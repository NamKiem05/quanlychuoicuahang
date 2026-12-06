import Link from "next/link";
import { Suspense } from "react";
import AccountConfiguration from "./account-configuration";
import { redirect } from "next/navigation";
import { dashboardMessages, requireDashboardPage } from "../data";
import { updateStoreDeliverySettings } from "../actions";
import { createAdminClient } from "@/lib/supabase/admin";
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
  return <main className="admin-content shipping-page"><header><span>CỬA HÀNG / VẬN CHUYỂN</span><h1>Cấu hình vận chuyển</h1>{ghn ? <><p>Kết nối dịch vụ vận chuyển cho {store.name}.</p><p><Link href="/dashboard/shipping/simulation">Mở mô phỏng quy trình GHN →</Link></p></> : <p>Thiết lập giao hàng tận nơi do {store.name} tự giao.</p>}</header><Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />{ghn && membership.role === "owner" && <Suspense fallback={<section className="shipping-card" role="status">Đang tải tài khoản vận chuyển…</section>}><AccountConfiguration /></Suspense>}<section className="shipping-card shipping-store-delivery"><div className="shipping-card-heading"><div><span className="shipping-kicker">GIAO HÀNG NỘI BỘ</span><h2>Giao hàng của cửa hàng</h2><p>Tự giao đơn trong khu vực phục vụ của cửa hàng.</p></div><span className={store.delivery_enabled ? "shipping-status connected" : "shipping-status"}>{store.delivery_enabled ? "Đang bật" : "Đang tắt"}</span></div>{membership.role === "owner" ? <form className="shipping-delivery-form" action={updateStoreDeliverySettings}><input type="hidden" name="__active_store_id" value={store.id} /><div className="shipping-delivery-fields"><label>Trạng thái giao hàng<select name="delivery_enabled" defaultValue={store.delivery_enabled ? "true" : "false"}><option value="true">Bật giao tận nơi</option><option value="false">Chỉ nhận tại cửa hàng</option></select></label><label>Bán kính giao hàng (km)<input name="delivery_radius_km" type="number" step="0.5" min="0.5" max="20" required defaultValue={Number(store.delivery_radius_m) / 1000} /></label><label>Phí giao hàng (₫)<input name="delivery_fee_vnd" type="number" min="0" step="1000" required defaultValue={Number(store.delivery_fee_vnd)} /></label></div><p className="shipping-note">Bán kính được tính theo đường chim bay từ tọa độ cửa hàng. Hãy <Link href="/dashboard/store">lưu tọa độ cửa hàng</Link> trước khi bật giao hàng.</p><button className="shipping-primary" type="submit">Lưu cài đặt giao hàng</button></form> : <div className="shipping-delivery-summary"><p>{store.delivery_enabled ? "Khách có thể chọn giao tận nơi." : "Khách hiện chỉ có thể đến lấy hàng tại cửa hàng."}</p><dl><div><dt>Bán kính phục vụ</dt><dd>{Number(store.delivery_radius_m) / 1000} km</dd></div><div><dt>Phí giao hàng</dt><dd>{Number(store.delivery_fee_vnd).toLocaleString("vi-VN")}₫</dd></div></dl><p className="shipping-note">Chỉ chủ cửa hàng mới có thể thay đổi cài đặt này.</p></div>}</section>{ghn && <><section className="shipping-card"><div className="shipping-card-heading"><div><span className="shipping-kicker">DỊCH VỤ VẬN CHUYỂN</span><h2>Giao Hàng Nhanh <small>GHN</small></h2><p>Kết nối cửa hàng GHN của bạn trên môi trường thử nghiệm.</p></div><span className={connection ? "shipping-status connected" : "shipping-status"}>{connection ? "Đã kết nối thử nghiệm" : "Chưa kết nối"}</span></div><div className="shipping-notice"><b>GHN Staging</b><p>Dùng thông tin người nhận thử nghiệm khi tạo vận đơn.</p></div>{membership.role !== "owner" ? <p className="shipping-note">Chỉ chủ cửa hàng có thể quản lý thông tin kết nối GHN.</p> : unavailable ? <p className="shipping-error" role="alert">Chưa tải được cấu hình GHN. Hãy kiểm tra cấu hình máy chủ và cập nhật cơ sở dữ liệu.</p> : <GhnConnectionForm storeId={store.id} connection={connection} />}</section>{packagingAvailable && <PackagingProfiles storeId={store.id} profiles={packaging} />}</>}</main>;
}
