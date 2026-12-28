"use client";

import Link from "next/link";
import { saveSecuritySettings } from "./actions";
import SettingForm from "../setting-form";
import { SettingCard, SettingError } from "../setting-parts";

const guides = [
  ["Chính sách mật khẩu chung", "password-security"], ["Thời gian hết hạn phiên", "sessions"], ["Giới hạn yêu cầu đăng nhập", "rate-limits"],
  ["Xác thực hai yếu tố (2FA)", "auth-mfa"], ["Xác minh email", "general-configuration"],
] as const;

export default function SecurityForm({ minLength }: { minLength: number | null }) {
  return <div className="al-columns">
    <div>
      <SettingCard title="Mật khẩu nhân viên nền tảng" note="Áp dụng khi tạo nhân viên mới trong trang quản trị.">
        {minLength === null ? <SettingError>Chưa tải được chính sách nhân viên. Hãy chạy migration 202611180023_platform_security_settings.sql.</SettingError>
          : <SettingForm action={saveSecuritySettings} submit="Lưu chính sách nhân viên">
            <label className="ui-field ps-short"><span className="ui-required">Độ dài tối thiểu (ký tự)</span><input className="ui-input" name="staff_password_min_length" type="number" min={12} max={64} step={1} required defaultValue={minLength} /><span className="ui-hint">Từ 12 đến 64. Mật khẩu dài nhất là 72 byte.</span></label>
          </SettingForm>}
      </SettingCard>
    </div>
    <div>
      <SettingCard title="Đặt tại Supabase Auth" note="GrowDesk không đọc hay đổi các mục này.">
        <ul className="al-rows">
          {guides.map(([label, path]) => <li key={path}><div>{label}</div><div><a className="ui-link" href={`https://supabase.com/docs/guides/auth/${path}`} target="_blank" rel="noreferrer" aria-label={`Hướng dẫn ${label}, mở thẻ mới`}>Hướng dẫn</a></div></li>)}
          <li><div>IP được phép truy cập trang quản trị</div><div><span className="ui-badge">Chưa tích hợp</span></div></li>
        </ul>
        <p className="ui-note ps-after">Bước nhập mã hai yếu tố khi đăng nhập do GrowDesk kiểm tra. Xem ai đã bật ở <Link className="ui-link" href="/admin/admins">Quản trị viên</Link>. Giới hạn yêu cầu đăng nhập không phải là khóa tài khoản sau một số lần sai.</p>
      </SettingCard>
    </div>
  </div>;
}
