"use client";
import { useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { sendNotification } from "./actions";

type Templates = { maintenance_title: string; maintenance_body: string; payment_title: string; payment_body: string };
/** plans: catalog plans that can be targeted (on sale or retired), checked again by the database. */
export default function NotificationForm({ stores, plans, templates }: { stores: { id: string; name: string }[]; plans: { code: string; name: string }[]; templates: Templates | null }) {
  const [audience, setAudience] = useState("all");
  const [category, setCategory] = useState("general");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const receivers = audience === "all" ? "tất cả cửa hàng" : audience === "plan" ? "các cửa hàng dùng gói đã chọn" : "cửa hàng đã chọn";
  return <form action={sendNotification}>
    <div className="ui-dialog-body al-dialog-form">
      <div className="ui-form-grid">
        <label className="ui-field">Loại thông báo<select className="ui-select" name="category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="general">Thông báo chung</option><option value="maintenance">Bảo trì</option><option value="feature">Cập nhật tính năng</option><option value="payment">Thanh toán</option><option value="expiry">Hết hạn dịch vụ</option></select></label>
        <label className="ui-field">Gửi đến<select className="ui-select" name="audience" value={audience} onChange={(event) => setAudience(event.target.value)}><option value="all">Tất cả cửa hàng</option><option value="store">Một cửa hàng</option><option value="plan">Theo gói dịch vụ</option></select></label>
        {audience === "store" && <label className="ui-field ui-span-full"><span className="ui-required">Cửa hàng</span><select className="ui-select" name="store" required defaultValue=""><option value="" disabled>Chọn cửa hàng</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
        {audience === "plan" && <label className="ui-field ui-span-full"><span className="ui-required">Gói dịch vụ</span><select className="ui-select" name="plan" required defaultValue={plans[0]?.code ?? ""}>{plans.map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select></label>}
      </div>
      {templates && (category === "maintenance" || category === "payment") && <div><button type="button" className="ui-btn ui-btn-sm" onClick={() => { setTitle(category === "maintenance" ? templates.maintenance_title : templates.payment_title); setBody(category === "maintenance" ? templates.maintenance_body : templates.payment_body); }}>Dùng nội dung mẫu</button></div>}
      <label className="ui-field"><span className="ui-required">Tiêu đề</span><input className="ui-input" name="title" required minLength={3} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="ui-field"><span className="ui-required">Nội dung</span><textarea className="ui-textarea" name="body" required maxLength={4000} rows={6} value={body} onChange={(event) => setBody(event.target.value)} /></label>
    </div>
    <div className="ui-dialog-actions"><ConfirmSubmit className="ui-btn ui-btn-primary" confirmLabel="Gửi" message={`Gửi thông báo đến ${receivers}? Thông báo đã gửi không thu hồi được.`}>Gửi thông báo</ConfirmSubmit></div>
  </form>;
}
