"use client";

import { saveEmailSettings, sendTestEmail } from "./actions";
import { savedPasswordMask } from "./saved-password";
import SettingForm from "../setting-form";
import { SettingCard } from "../setting-parts";

type Values = { smtp_host: string; smtp_port: number; smtp_username: string; sender_email: string; sender_name: string } | null;

export default function EmailForm({ values }: { values: Values }) {
  return <div className="al-columns">
    <div>
      <SettingCard title="Máy chủ gửi email (SMTP)" note="Dùng cho email đơn hàng của ứng dụng. Kết nối luôn được mã hóa bằng TLS.">
        <SettingForm action={saveEmailSettings} submit="Lưu cấu hình email">
          <div className="ui-form-grid">
            <label className="ui-field"><span className="ui-required">Địa chỉ máy chủ</span><input className="ui-input" name="smtp_host" required maxLength={253} defaultValue={values?.smtp_host ?? ""} placeholder="smtp.example.com" /></label>
            <label className="ui-field">Cổng<select className="ui-select" name="smtp_port" defaultValue={String(values?.smtp_port ?? 587)}><option value="587">587 (STARTTLS)</option><option value="465">465 (TLS)</option><option value="2525">2525 (STARTTLS)</option></select></label>
            <label className="ui-field"><span className="ui-required">Tên đăng nhập</span><input className="ui-input" name="smtp_username" required maxLength={254} defaultValue={values?.smtp_username ?? ""} autoComplete="off" /></label>
            <label className="ui-field"><span className="ui-required">Mật khẩu</span><input className="ui-input" name="smtp_password" type="password" maxLength={1024} autoComplete="new-password" required defaultValue={values ? savedPasswordMask : ""} onFocus={(event) => event.currentTarget.select()} placeholder="Nhập mật khẩu SMTP" />{values && <span className="ui-hint">Đã lưu mật khẩu. Giữ nguyên để dùng tiếp, hoặc nhập mật khẩu mới để thay.</span>}</label>
            <label className="ui-field"><span className="ui-required">Email người gửi</span><input className="ui-input" name="sender_email" type="email" required maxLength={254} defaultValue={values?.sender_email ?? ""} placeholder="thongbao@example.com" /></label>
            <label className="ui-field"><span className="ui-required">Tên người gửi</span><input className="ui-input" name="sender_name" required maxLength={100} defaultValue={values?.sender_name ?? "GrowDesk"} /></label>
          </div>
        </SettingForm>
      </SettingCard>
    </div>
    <div>
      <SettingCard title="Gửi email thử" note="Gửi một email bằng cấu hình đã lưu.">
        <SettingForm action={sendTestEmail} submit="Gửi email thử" pendingLabel="Đang gửi…" quiet>
          <label className="ui-field"><span className="ui-required">Email nhận thử</span><input className="ui-input" name="recipient" type="email" required maxLength={254} placeholder="ban@example.com" /></label>
        </SettingForm>
      </SettingCard>
      <SettingCard title="Email tài khoản">
        <p className="ui-note">Email xác minh tài khoản và đặt lại mật khẩu do Supabase Auth gửi. SMTP cho các email này được đặt riêng trong Supabase.</p>
      </SettingCard>
    </div>
  </div>;
}
