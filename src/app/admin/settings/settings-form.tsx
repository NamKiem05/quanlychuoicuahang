"use client";

import { ImageField } from "@/components/ui/image-field";
import type { PlatformSettings } from "@/lib/platform-settings";
import { saveGeneralSettings } from "./actions";
import SettingForm from "./setting-form";
import { SettingCard } from "./setting-parts";

/** appLogoUrl: undefined while the app-logo column is missing (the field is then hidden). */
export default function SettingsForm({ settings, appLogoUrl }: { settings: PlatformSettings; appLogoUrl?: string | null }) {
  const photo = "image/png,image/jpeg,image/webp";
  const images = [
    { kind: "logo", label: "Logo hệ thống", url: settings.logo_url, accept: photo, hint: "PNG, JPG hoặc WebP, tối đa 3 MB" },
    { kind: "favicon", label: "Favicon", url: settings.favicon_url, accept: `${photo},image/x-icon,image/vnd.microsoft.icon,.ico`, hint: "Biểu tượng trên thẻ trình duyệt. PNG, JPG, WebP hoặc ICO, tối đa 3 MB" },
    ...(appLogoUrl === undefined ? [] : [{ kind: "app_logo", label: "Logo ứng dụng GrowFood", url: appLogoUrl, accept: photo, hint: "Ảnh vuông, hiện ở màn đăng nhập và đăng ký của app. PNG, JPG hoặc WebP, tối đa 3 MB" }]),
  ];
  return <SettingCard title="Cấu hình chung" note="Tên, liên hệ và hình ảnh của nền tảng.">
    <SettingForm action={saveGeneralSettings} submit="Lưu cấu hình">
      <div className="ui-form-grid al-form-3">
        <label className="ui-field"><span className="ui-required">Tên nền tảng</span><input className="ui-input" name="platform_name" required maxLength={100} defaultValue={settings.platform_name} /></label>
        <label className="ui-field">Email liên hệ<input className="ui-input" name="contact_email" type="email" maxLength={254} defaultValue={settings.contact_email} placeholder="hotro@example.com" /></label>
        <label className="ui-field">Số điện thoại hỗ trợ<input className="ui-input" name="support_phone" type="tel" maxLength={30} defaultValue={settings.support_phone} /></label>
      </div>
      <div className="ui-form-grid">
        <label className="ui-field">Trang Facebook<input className="ui-input" name="facebook_url" type="url" inputMode="url" maxLength={300} defaultValue={settings.facebook_url ?? ""} placeholder="https://www.facebook.com/growdesk" /></label>
        <label className="ui-field">Tài khoản TikTok<input className="ui-input" name="tiktok_url" type="url" inputMode="url" maxLength={300} defaultValue={settings.tiktok_url ?? ""} placeholder="https://www.tiktok.com/@growdesk" /></label>
        <label className="ui-field ui-span-full">Mô tả nền tảng<textarea className="ui-textarea" name="description" rows={3} maxLength={1000} defaultValue={settings.description} placeholder="Giới thiệu ngắn về nền tảng" /></label>
      </div>
      <fieldset className="al-fieldset"><legend>Hình ảnh thương hiệu</legend>
        <div className="ps-images">{images.map(({ kind, label, url, accept, hint }) => <ImageField key={kind} label={label} fileName={kind} removeName={`remove_${kind}`} defaultUrl={url} ratio="1 / 1" square fit="contain" accept={accept} hint={hint} />)}</div>
      </fieldset>
      <fieldset className="al-fieldset"><legend>Ngôn ngữ và thời gian</legend>
        <div className="ui-form-grid">
          <label className="ui-field">Ngôn ngữ mặc định<select className="ui-select" name="default_language" defaultValue={settings.default_language}><option value="vi">Tiếng Việt</option></select></label>
          <label className="ui-field">Múi giờ mặc định<select className="ui-select" name="default_timezone" defaultValue={settings.default_timezone}><option value="Asia/Ho_Chi_Minh">Việt Nam (UTC+7)</option></select></label>
        </div>
      </fieldset>
    </SettingForm>
  </SettingCard>;
}
