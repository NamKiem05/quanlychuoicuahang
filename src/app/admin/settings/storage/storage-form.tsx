"use client";

import Link from "next/link";
import { saveStorageSettings } from "./actions";
import SettingForm from "../setting-form";
import { SettingCard, SettingError } from "../setting-parts";

export type StorageSettings = { backup_frequency: string; backup_time: string; backup_weekday: number; backup_monthday: number; retention_days: number; notes: string };
export type BucketInfo = { id: string; public: boolean; file_size_limit: number | null; allowed_mime_types: string[] | null };
export type BackupSummary = { scope: string; result: string; completed_at: string; reference: string };

const weekdays = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];
const megabytes = (bytes: number) => `${(bytes / 1048576).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} MB`;
const clock = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

export default function StorageForm({ settings, buckets, latestBackup, backupError }: { settings: StorageSettings | null; buckets: BucketInfo[] | null; latestBackup: BackupSummary | null; backupError: boolean }) {
  return <>
    <div className="al-columns">
      <div>
        <SettingCard title="Kế hoạch sao lưu" note="Chỉ để ghi nhớ. Lưu ở đây không tự chạy sao lưu và không xóa tệp cũ.">
          {settings ? <SettingForm action={saveStorageSettings} submit="Lưu kế hoạch dự kiến">
            <div className="ui-form-grid al-form-3">
              <label className="ui-field">Chu kỳ dự kiến<select className="ui-select" name="backup_frequency" defaultValue={settings.backup_frequency}><option value="none">Chưa đặt lịch</option><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option><option value="monthly">Hằng tháng</option></select></label>
              <label className="ui-field"><span className="ui-required">Giờ dự kiến (giờ Việt Nam)</span><input className="ui-input" type="time" name="backup_time" required defaultValue={settings.backup_time.slice(0, 5)} /></label>
              <label className="ui-field"><span className="ui-required">Giữ bản sao (ngày)</span><input className="ui-input" type="number" name="retention_days" min={1} max={3650} required defaultValue={settings.retention_days} /></label>
            </div>
            <div className="ui-form-grid">
              <label className="ui-field">Ngày trong tuần<select className="ui-select" name="backup_weekday" defaultValue={settings.backup_weekday}>{weekdays.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select><span className="ui-hint">Dùng cho chu kỳ hằng tuần.</span></label>
              <label className="ui-field"><span className="ui-required">Ngày trong tháng</span><input className="ui-input" type="number" name="backup_monthday" min={1} max={28} required defaultValue={settings.backup_monthday} /><span className="ui-hint">Dùng cho chu kỳ hằng tháng, từ 1 đến 28.</span></label>
              <label className="ui-field ui-span-full">Ghi chú<textarea className="ui-textarea" name="notes" maxLength={1000} rows={2} defaultValue={settings.notes} placeholder="Ví dụ: sao lưu bằng công cụ bên ngoài" /></label>
            </div>
          </SettingForm> : <SettingError>Chưa tải được cấu hình. Hãy chạy migration 202611180025_platform_storage_settings.sql.</SettingError>}
        </SettingCard>
      </div>
      <div>
        <SettingCard title="Bản sao gần nhất" note="Theo sổ ghi nhận, chưa được kiểm chứng tự động.">
          {backupError ? <p className="ui-empty" role="alert">Không tải được bản ghi sao lưu.</p>
            : latestBackup ? <dl className="al-fields">
              <div><dt>Tên bản sao</dt><dd>{latestBackup.reference}</dd></div>
              <div><dt>Kết quả</dt><dd><span className={`ui-badge ui-badge-${latestBackup.result === "success" ? "success" : "danger"}`}>{latestBackup.result === "success" ? "Thành công" : "Thất bại"}</span></dd></div>
              <div><dt>Hoàn tất lúc</dt><dd>{clock.format(new Date(latestBackup.completed_at))}</dd></div>
            </dl> : <p className="ui-empty">Chưa có bản ghi sao lưu.</p>}
          <p className="ui-note ps-after"><Link className="ui-link" href="/admin/backups">Xem lịch sử sao lưu và khôi phục</Link></p>
        </SettingCard>
      </div>
    </div>
    <SettingCard title="Kho tệp trên Supabase Storage" note="Dự án và ứng dụng có thể đặt giới hạn thấp hơn. Dung lượng đã dùng chưa có số liệu. Muốn sửa kho tệp, vào Supabase Storage.">
      {buckets === null ? <SettingError>Không tải được danh sách kho tệp. Kiểm tra service role và kết nối Supabase Storage.</SettingError>
        : buckets.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Tên</th><th scope="col">Quyền xem</th><th scope="col" className="ui-num">Tối đa mỗi tệp</th><th scope="col">Loại tệp</th></tr></thead>
          <tbody>{buckets.map((bucket) => <tr key={bucket.id}>
            <td><b>{bucket.id}</b></td>
            <td><span className={`ui-badge${bucket.public ? " ui-badge-info" : ""}`}>{bucket.public ? "Công khai" : "Riêng tư"}</span></td>
            <td className="ui-num">{bucket.file_size_limit ? megabytes(bucket.file_size_limit) : "Không đặt riêng"}</td>
            <td>{bucket.allowed_mime_types?.length ? bucket.allowed_mime_types.join(", ") : "Không đặt riêng"}</td>
          </tr>)}</tbody>
        </table></div> : <p className="ui-empty">Chưa có kho tệp nào.</p>}
    </SettingCard>
  </>;
}
