import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { getPlatformSettings } from "@/lib/platform-settings";
import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";
import SettingsForm from "./settings-form";
import "./settings.css";
import { readSmtpSettings } from "@/lib/email/smtp";
import EmailForm from "./email/email-form";
import PaymentForm from "./payment/payment-form";
import { getMerchantPlanWebhookSecret, getPlatformBankAccount } from "@/lib/merchant-billing";
import { getVnpayConfig } from "@/lib/payments/vnpay";
import SecurityForm from "./security/security-form";
import NotificationSettingsForm from "./notifications/notification-settings-form";
import StorageForm, { type BucketInfo } from "./storage/storage-form";
import { createAdminClient } from "@/lib/supabase/admin";
import OperationsForm from "./operations/operations-form";
import IntegrationsPanel from "./integrations/integrations-panel";

export const metadata: Metadata = { title: "Cấu hình hệ thống | Quản trị nền tảng" };

const tabs = [
  { id: "general", label: "Cấu hình chung", hint: "Tên, liên hệ, logo, ngôn ngữ", icon: "settings" },
  { id: "email", label: "Email", hint: "Máy chủ SMTP, gửi thử", icon: "mail" },
  { id: "payment", label: "Thanh toán", hint: "SePay, VNPay", icon: "payment" },
  { id: "security", label: "Bảo mật", hint: "Mật khẩu nhân viên, xác thực", icon: "lock" },
  { id: "notifications", label: "Thông báo", hint: "Loại thông báo, nội dung mẫu", icon: "bell" },
  { id: "storage", label: "Lưu trữ & sao lưu", hint: "Bucket, lịch sao lưu", icon: "database" },
  { id: "operations", label: "Vận hành", hint: "Bảo trì, đăng ký mới", icon: "pulse" },
  { id: "integrations", label: "Tích hợp", hint: "Dịch vụ và webhook", icon: "layers" },
] as const satisfies readonly { id: string; label: string; hint: string; icon: SidebarIconName }[];
type TabId = (typeof tabs)[number]["id"];

export default async function GeneralSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const query = await searchParams;
  const tab: TabId = tabs.find((item) => item.id === query.tab)?.id ?? "general";

  // Status strip and badges read every tab's switches; each tab's own form data is read only on that tab.
  const smtp = readSmtpSettings().then((settings) => ({ settings, error: false }), () => ({ settings: null, error: true }));
  const [{ settings: emailSettings, error: emailError }, paymentSettings, vnpaySetting, operationsSettings] = await Promise.all([
    smtp,
    supabase.from("platform_payment_settings").select("sepay_enabled").eq("id", true).maybeSingle(),
    // Read apart: the VNPay switch only exists after migration 202612010009.
    supabase.from("platform_payment_settings").select("vnpay_enabled").eq("id", true).maybeSingle(),
    supabase.from("platform_operations_settings").select("maintenance_enabled, maintenance_message, public_signup_enabled, max_notification_length").eq("id", true).maybeSingle(),
  ]);
  const vnpayEnabled = vnpaySetting.error ? null : vnpaySetting.data?.vnpay_enabled === true;
  const vnpayConfigured = Boolean(getVnpayConfig());
  const sepayReady = Boolean(getMerchantPlanWebhookSecret());
  let publicBaseUrl: string | null = null;
  let webhookUrl: string | null = null;
  try {
    const base = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password) {
      publicBaseUrl = base.origin;
      webhookUrl = new URL("/api/webhooks/sepay-merchant-plan", base).toString();
    }
  } catch { /* Missing or invalid public URL. */ }
  async function loadBuckets(): Promise<BucketInfo[] | null> {
    try {
      const response = await createAdminClient().storage.listBuckets();
      if (response.error) return null;
      return response.data.map((bucket) => ({ id: bucket.id, public: bucket.public, file_size_limit: typeof bucket.file_size_limit === "number" ? bucket.file_size_limit : null, allowed_mime_types: bucket.allowed_mime_types ?? null }));
    } catch { return null; /* Storage is optional until the service role is configured. */ }
  }

  const maintenance = operationsSettings.data?.maintenance_enabled === true;
  const signup = operationsSettings.data?.public_signup_enabled;
  const status = [
    { label: "Email SMTP", value: emailError ? "Chưa kiểm tra được" : emailSettings ? "Đã cấu hình" : "Chưa cấu hình", tone: emailError ? "gray" : emailSettings ? "green" : "amber", tab: "email" },
    { label: "Chuyển khoản SePay", value: paymentSettings.error || !paymentSettings.data ? "Chưa tải được" : paymentSettings.data.sepay_enabled ? (sepayReady ? "Đang bật" : "Bật · thiếu khóa") : "Đang tắt", tone: paymentSettings.data?.sepay_enabled ? (sepayReady ? "green" : "amber") : "gray", tab: "payment" },
    { label: "Cổng VNPay", value: vnpayEnabled === null ? "Chưa chạy migration" : vnpayEnabled ? (vnpayConfigured ? "Đang bật" : "Bật · thiếu khóa") : "Đang tắt", tone: vnpayEnabled ? (vnpayConfigured ? "green" : "amber") : "gray", tab: "payment" },
    { label: "Chế độ bảo trì", value: operationsSettings.error ? "Chưa tải được" : maintenance ? "Đang bật" : "Đang tắt", tone: maintenance ? "red" : "green", tab: "operations" },
    { label: "Đăng ký tài khoản", value: operationsSettings.error || signup == null ? "Chưa tải được" : signup ? "Đang mở" : "Đang đóng", tone: signup ? "green" : "amber", tab: "operations" },
  ] as const;
  const badges: Partial<Record<TabId, { text: string; tone: string }>> = {
    ...(!emailSettings && !emailError ? { email: { text: "Chưa cấu hình", tone: "amber" } } : {}),
    ...(maintenance ? { operations: { text: "Bảo trì", tone: "red" } } : {}),
  };

  let content: React.ReactNode;
  if (tab === "general") {
    const { settings, error } = await getPlatformSettings();
    // Read on its own so the page still opens before migration 202612210001 is applied.
    const appLogo = await (await createClient()).from("platform_general_settings").select("app_logo_url").eq("id", true).maybeSingle();
    content = error || !settings ? <p className="platform-settings-error" role="alert">Chưa tải được cấu hình chung. Hãy chạy migration 202611180020_platform_general_settings.sql và tải lại trang.</p> : <SettingsForm settings={settings} appLogoUrl={appLogo.error ? undefined : appLogo.data?.app_logo_url ?? null} />;
  } else if (tab === "email") {
    const values = emailSettings ? { smtp_host: emailSettings.smtp_host, smtp_port: emailSettings.smtp_port, smtp_username: emailSettings.smtp_username, sender_email: emailSettings.sender_email, sender_name: emailSettings.sender_name } : null;
    content = emailError ? <p className="platform-settings-error" role="alert">Chưa tải được cấu hình email. Kiểm tra migration 202611180021_platform_email_settings.sql và service role.</p> : <>
      <p className="platform-settings-note">Email xác minh tài khoản và đặt lại mật khẩu do Supabase Auth gửi và cần cấu hình SMTP riêng trong Supabase. Cấu hình ở đây dùng cho email đơn hàng của ứng dụng.</p>
      <EmailForm values={values} />
    </>;
  } else if (tab === "payment") {
    const bank = getPlatformBankAccount();
    content = paymentSettings.error || !paymentSettings.data ? <p className="platform-settings-error" role="alert">Chưa tải được cấu hình thanh toán. Kiểm tra migration 202611180022_platform_payment_settings.sql.</p>
      : <PaymentForm enabled={paymentSettings.data.sepay_enabled} bankLabel={bank ? `${bank.bank_name} · ${bank.account_number} · ${bank.account_name}` : "Chưa cấu hình"} webhookUrl={webhookUrl} webhookReady={sepayReady} vnpayEnabled={vnpayEnabled} vnpayConfigured={vnpayConfigured} vnpayIpnUrl={publicBaseUrl ? `${publicBaseUrl}/api/webhooks/vnpay-merchant-plan` : null} />;
  } else if (tab === "security") {
    const security = await supabase.from("platform_security_settings").select("staff_password_min_length").eq("id", true).maybeSingle();
    content = <SecurityForm minLength={security.error ? null : security.data?.staff_password_min_length ?? null} />;
  } else if (tab === "notifications") {
    const notifications = await supabase.from("platform_notification_settings").select("in_app_enabled, maintenance_enabled, payment_enabled, maintenance_title, maintenance_body, payment_title, payment_body").eq("id", true).maybeSingle();
    content = <NotificationSettingsForm settings={notifications.error ? null : notifications.data ?? null} />;
  } else if (tab === "storage") {
    const [storage, latestBackup, buckets] = await Promise.all([
      supabase.from("platform_storage_settings").select("backup_frequency, backup_time, backup_weekday, backup_monthday, retention_days, notes").eq("id", true).maybeSingle(),
      supabase.from("backup_records").select("scope, result, completed_at, reference").order("completed_at", { ascending: false }).order("id").limit(1).maybeSingle(),
      loadBuckets(),
    ]);
    content = <StorageForm settings={storage.error ? null : storage.data ?? null} buckets={buckets} latestBackup={latestBackup.data ?? null} backupError={Boolean(latestBackup.error)} />;
  } else if (tab === "operations") {
    content = <OperationsForm settings={operationsSettings.error ? null : operationsSettings.data ?? null} />;
  } else {
    content = <IntegrationsPanel publicBaseUrl={publicBaseUrl} sepayConfigured={sepayReady} vnpayConfigured={vnpayConfigured} vnpayEnabled={vnpayEnabled} smtpConfigured={emailError ? null : Boolean(emailSettings)} storageAvailable={(await loadBuckets()) !== null} />;
  }
  const current = tabs.find((item) => item.id === tab)!;

  return (
    <main className="admin-content platform-settings-page">
      <header className="ps-head">
        <span className="ps-kicker">Hệ thống · Cấu hình</span>
        <h1>Cấu hình hệ thống</h1>
        <p>Quản lý thông tin nền tảng, email, thanh toán, bảo mật, thông báo và vận hành.</p>
      </header>

      <section className="ps-status" aria-label="Trạng thái nhanh">
        {status.map((item) => (
          <Link key={item.label} href={`/admin/settings?tab=${item.tab}`} className={`ps-status-item tone-${item.tone}`}>
            <small>{item.label}</small>
            <b><i aria-hidden="true" />{item.value}</b>
          </Link>
        ))}
      </section>

      <div className="ps-layout">
        <nav className="ps-nav" aria-label="Nhóm cấu hình">
          {tabs.map((item) => (
            <Link key={item.id} href={`/admin/settings?tab=${item.id}`} className={item.id === tab ? "is-active" : undefined} aria-current={item.id === tab ? "page" : undefined}>
              <span className="ps-nav-icon"><SidebarIcon name={item.icon} /></span>
              <span className="ps-nav-text"><b>{item.label}</b><small>{item.hint}</small></span>
              {badges[item.id] && <em className={`tone-${badges[item.id]!.tone}`}>{badges[item.id]!.text}</em>}
            </Link>
          ))}
        </nav>
        <section className="ps-panel" aria-label={current.label}>{content}</section>
      </div>
    </main>
  );
}
