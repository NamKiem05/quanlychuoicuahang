import Link from "next/link";
import { NotBuilt, SettingCard, SettingUrl } from "../setting-parts";

type Props = { publicBaseUrl: string | null; sepayConfigured: boolean; vnpayConfigured: boolean; vnpayEnabled: boolean | null; smtpConfigured: boolean | null; menuReaderReady: boolean; storageAvailable: boolean };
type State = [text: string, tone?: "success" | "warning"];

export default function IntegrationsPanel({ publicBaseUrl, sepayConfigured, vnpayConfigured, vnpayEnabled, smtpConfigured, menuReaderReady, storageAvailable }: Props) {
  const url = (path: string) => (publicBaseUrl ? new URL(path, publicBaseUrl).toString() : null);
  const tab = (id: string, label: string) => <Link className="ui-link" href={`/admin/settings?tab=${id}`}>{label}</Link>;
  const services: { name: string; note: React.ReactNode; state: State }[] = [
    { name: "SePay, tiền gói dịch vụ", note: <>Nhận báo có chuyển khoản. Đặt ở {tab("payment", "Thanh toán")}.</>, state: sepayConfigured ? ["Đã có khóa", "success"] : ["Thiếu khóa", "warning"] },
    { name: "VNPay, tiền gói dịch vụ", note: <>Thẻ, ví và QR. Đặt ở {tab("payment", "Thanh toán")}.</>, state: !vnpayConfigured ? ["Thiếu khóa", "warning"] : vnpayEnabled === null ? ["Chưa chạy migration", "warning"] : vnpayEnabled ? ["Đang bật", "success"] : ["Đang tắt"] },
    { name: "SePay, đơn hàng của quán", note: "Mỗi cửa hàng tự tạo khóa webhook trong phần Thanh toán QR của mình.", state: ["Tùy từng cửa hàng"] },
    { name: "Email SMTP", note: <>Gửi email đơn hàng. Đặt ở {tab("email", "Email")}.</>, state: smtpConfigured === null ? ["Chưa kiểm tra được", "warning"] : smtpConfigured ? ["Đã lưu cấu hình", "success"] : ["Chưa cấu hình", "warning"] },
    { name: "Gemini", note: "Đọc thực đơn từ ảnh khi cửa hàng nhập món.", state: menuReaderReady ? ["Đã có khóa", "success"] : ["Thiếu khóa", "warning"] },
    { name: "Supabase Storage", note: <>Lưu ảnh và tệp. Xem ở {tab("storage", "Lưu trữ")}.</>, state: storageAvailable ? ["Đọc được", "success"] : ["Chưa đọc được", "warning"] },
    { name: "Bản đồ", note: <>Chọn vị trí cửa hàng. Nguồn bản đồ đặt bằng <code>NEXT_PUBLIC_MAP_TILE_URL</code>.</>, state: ["Đã tích hợp", "success"] },
  ];
  return <div className="al-columns">
    <div>
      <SettingCard title="Dịch vụ đang dùng" note={<>Trạng thái dựa trên cấu hình đã lưu, không xác nhận dịch vụ đang chạy. Xem tình trạng thật ở <Link className="ui-link" href="/admin/monitoring/services">Dịch vụ kết nối</Link>.</>}>
        <ul className="al-rows">{services.map(({ name, note, state: [text, tone] }) => <li key={name}><div><b>{name}</b><small>{note}</small></div><div><span className={`ui-badge${tone ? ` ui-badge-${tone}` : ""}`}>{text}</span></div></li>)}</ul>
      </SettingCard>
    </div>
    <div>
      <SettingCard title="Địa chỉ webhook" note="Phải là HTTPS công khai. Địa chỉ localhost không nhận được webhook.">
        <dl className="al-fields ps-stack">
          <SettingUrl label="SePay, tiền gói dịch vụ" url={url("/api/webhooks/sepay-merchant-plan")} />
          <SettingUrl label="SePay, đơn hàng của quán" url={url("/api/webhooks/sepay")} />
          <SettingUrl label="VNPay IPN, tiền gói dịch vụ" url={url("/api/webhooks/vnpay-merchant-plan")} />
        </dl>
      </SettingCard>
      <SettingCard title="Chưa tích hợp"><NotBuilt items={["Dịch vụ SMS", "API bên thứ ba và webhook tùy chỉnh"]} /></SettingCard>
    </div>
  </div>;
}
