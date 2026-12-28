"use client";

import Link from "next/link";
import { saveNotificationSettings } from "./actions";
import SettingForm from "../setting-form";
import { NotBuilt, SettingCard, SettingError, SettingSwitch } from "../setting-parts";

export type NotificationSettings = { in_app_enabled: boolean; maintenance_enabled: boolean; payment_enabled: boolean; maintenance_title: string; maintenance_body: string; payment_title: string; payment_body: string };

export default function NotificationSettingsForm({ settings }: { settings: NotificationSettings | null }) {
  const templates = settings && [
    { key: "maintenance", legend: "Nội dung mẫu bảo trì", title: settings.maintenance_title, body: settings.maintenance_body },
    { key: "payment", legend: "Nội dung mẫu thanh toán", title: settings.payment_title, body: settings.payment_body },
  ];
  return <div className="al-columns">
    <div>
      <SettingCard title="Thông báo tới cửa hàng" note="Các loại thông báo quản trị viên được gửi, và nội dung điền sẵn.">
        {!settings || !templates ? <SettingError>Chưa tải được cấu hình. Hãy chạy migration 202611180024_platform_notification_settings.sql.</SettingError>
          : <SettingForm action={saveNotificationSettings} submit="Lưu cấu hình thông báo">
            <SettingSwitch name="in_app_enabled" checked={settings.in_app_enabled} title="Thông báo trong hệ thống" note="Khi tắt, không gửi được thông báo mới nào, kể cả thông báo pháp lý." />
            <SettingSwitch name="maintenance_enabled" checked={settings.maintenance_enabled} title="Thông báo bảo trì" note="Cho phép gửi loại bảo trì." />
            <SettingSwitch name="payment_enabled" checked={settings.payment_enabled} title="Thông báo thanh toán" note="Cho phép gửi loại thanh toán." />
            {templates.map(({ key, legend, title, body }) => <fieldset key={key} className="al-fieldset"><legend>{legend}</legend>
              <label className="ui-field"><span className="ui-required">Tiêu đề</span><input className="ui-input" name={`${key}_title`} required minLength={3} maxLength={160} defaultValue={title} /></label>
              <label className="ui-field"><span className="ui-required">Nội dung</span><textarea className="ui-textarea" name={`${key}_body`} required maxLength={4000} rows={3} defaultValue={body} /></label>
            </fieldset>)}
          </SettingForm>}
      </SettingCard>
    </div>
    <div>
      <SettingCard title="Chưa gửi tự động" note={<>Nội dung mẫu chỉ được điền khi bạn chọn trong <Link className="ui-link" href="/admin/notifications">Thông báo</Link>.</>}>
        <NotBuilt items={["Email thông báo nền tảng", "Thông báo đăng ký mới", "Thông báo tự động khi bảo trì hoặc thanh toán"]} />
      </SettingCard>
    </div>
  </div>;
}
