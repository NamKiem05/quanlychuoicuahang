"use client";

import Link from "next/link";
import { saveOperations } from "./actions";
import SettingForm from "../setting-form";
import { SettingCard, SettingError, SettingSwitch } from "../setting-parts";

export type OperationSettings = { maintenance_enabled: boolean; maintenance_message: string; public_signup_enabled: boolean; max_notification_length: number };

export default function OperationsForm({ settings }: { settings: OperationSettings | null }) {
  return <div className="al-columns">
    <div>
      <SettingCard title="Bảo trì và đăng ký" note="Có hiệu lực trên toàn trang trong khoảng 30 giây sau khi lưu.">
        {!settings ? <SettingError>Chưa tải được cấu hình. Hãy chạy migration 202611180026_platform_operations.sql.</SettingError>
          : <SettingForm action={saveOperations} submit="Lưu cấu hình vận hành"
            confirm={{ when: (form) => form.get("maintenance_enabled") === "on" && !settings.maintenance_enabled, title: "Bật chế độ bảo trì?", body: "Khách không đặt được món và chủ cửa hàng không vào được trang quản lý cho đến khi bạn tắt.", label: "Bật bảo trì" }}>
            <SettingSwitch name="maintenance_enabled" checked={settings.maintenance_enabled} title="Chế độ bảo trì" note="Khách và cửa hàng chỉ thấy trang bảo trì. Trang quản trị, đăng nhập và webhook vẫn chạy." />
            <label className="ui-field"><span className="ui-required">Nội dung trang bảo trì</span><textarea className="ui-textarea" name="maintenance_message" required maxLength={1000} rows={3} defaultValue={settings.maintenance_message} /></label>
            <SettingSwitch name="public_signup_enabled" checked={settings.public_signup_enabled} title="Cho phép đăng ký tài khoản mới" note="Khi tắt, quản trị viên vẫn tạo được tài khoản." />
            <label className="ui-field ps-short"><span className="ui-required">Độ dài tối đa của thông báo nền tảng (ký tự)</span><input className="ui-input" type="number" name="max_notification_length" required min={100} max={4000} defaultValue={settings.max_notification_length} /><span className="ui-hint">Từ 100 đến 4.000. Chỉ áp dụng cho thông báo tạo sau khi lưu.</span></label>
          </SettingForm>}
      </SettingCard>
    </div>
    <div>
      <SettingCard title="Cần biết">
        <ul className="ps-notes">
          <li>Nếu ứng dụng không đọc được cấu hình bảo trì, trang vẫn hoạt động bình thường.</li>
          <li>Chế độ bảo trì không chặn truy cập trực tiếp vào Supabase.</li>
          <li>Công tắc thanh toán nằm ở <Link className="ui-link" href="/admin/settings?tab=payment">Thanh toán</Link>, công tắc thông báo ở <Link className="ui-link" href="/admin/settings?tab=notifications">Thông báo</Link>. Các tính năng khác chưa có công tắc.</li>
        </ul>
      </SettingCard>
    </div>
  </div>;
}
