import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { getPlatformSettings } from "@/lib/platform-settings";
import TabsNav from "@/components/ui/tabs-nav";
import SettingsForm from "./settings-form";
import { SettingError } from "./setting-parts";
import "../admin-list.css";
import "./settings.css";
import { readSmtpSettings } from "@/lib/email/smtp";
import EmailForm from "./email/email-form";
import PaymentForm from "./payment/payment-form";
import { getMerchantPlanWebhookSecret, getPlatformBankAccount } from "@/lib/merchant-billing";
import { getVnpayConfig } from "@/lib/payments/vnpay";
import SecurityForm from "./security/security-form";
import NotificationSettingsForm from "./notifications/notification-settings-form";
import StorageForm, { type BucketInfo } from "./storage/storage-form";
import { menuReaderConfigured } from "@/lib/ai/menu-reader";
import { createAdminClient } from "@/lib/supabase/admin";
import OperationsForm from "./operations/operations-form";
import IntegrationsPanel from "./integrations/integrations-panel";

export const metadata: Metadata = { title: "Cấu hình hệ thống | Quản trị nền tảng" };

const tabs = [
  { id: "general", label: "Cấu hình chung" },
  { id: "email", label: "Email" },
  { id: "payment", label: "Thanh toán" },
  { id: "security", label: "Bảo mật" },
  { id: "notifications", label: "Thông báo" },
  { id: "storage", label: "Lưu trữ" },
  { id: "operations", label: "Vận hành" },
  { id: "integrations", label: "Tích hợp" },
] as const;
type TabId = (typeof tabs)[number]["id"];

export default async function GeneralSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const query = await searchParams;
  const tab: TabId = tabs.find((item) => item.id === query.tab)?.id ?? "general";

  // The status strip reads every tab's switches; each tab's own form data is read only on that tab.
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
    { label: "Email SMTP", value: emailError ? "Chưa kiểm tra được" : emailSettings ? "Đã cấu hình" : "Chưa cấu hình", tone: emailError ? undefined : emailSettings ? "success" : "warning", tab: "email" },
    { label: "Chuyển khoản SePay", value: paymentSettings.error || !paymentSettings.data ? "Chưa tải được" : paymentSettings.data.sepay_enabled ? (sepayReady ? "Đang bật" : "Bật, thiếu khóa") : "Đang tắt", tone: paymentSettings.data?.sepay_enabled ? (sepayReady ? "success" : "warning") : undefined, tab: "payment" },
    { label: "Cổng VNPay", value: vnpayEnabled === null ? "Chưa chạy migration" : vnpayEnabled ? (vnpayConfigured ? "Đang bật" : "Bật, thiếu khóa") : "Đang tắt", tone: vnpayEnabled ? (vnpayConfigured ? "success" : "warning") : undefined, tab: "payment" },
    { label: "Chế độ bảo trì", value: operationsSettings.error ? "Chưa tải được" : maintenance ? "Đang bật" : "Đang tắt", tone: maintenance ? "danger" : "success", tab: "operations" },
    { label: "Đăng ký tài khoản", value: operationsSettings.error || signup == null ? "Chưa tải được" : signup ? "Đang mở" : "Đang đóng", tone: signup ? "success" : "warning", tab: "operations" },
  ] as const;
  let content: React.ReactNode;
  if (tab === "general") {
    const { settings, error } = await getPlatformSettings();
    // Read on its own so the page still opens before migration 202612210001 is applied.
    const appLogo = await (await createClient()).from("platform_general_settings").select("app_logo_url").eq("id", true).maybeSingle();
    content = error || !settings ? <SettingError>Chưa tải được cấu hình chung. Hãy chạy migration 202611180020_platform_general_settings.sql và tải lại trang.</SettingError> : <SettingsForm settings={settings} appLogoUrl={appLogo.error ? undefined : appLogo.data?.app_logo_url ?? null} />;
  } else if (tab === "email") {
    const values = emailSettings ? { smtp_host: emailSettings.smtp_host, smtp_port: emailSettings.smtp_port, smtp_username: emailSettings.smtp_username, sender_email: emailSettings.sender_email, sender_name: emailSettings.sender_name } : null;
    content = emailError ? <SettingError>Chưa tải được cấu hình email. Kiểm tra migration 202611180021_platform_email_settings.sql và service role.</SettingError> : <EmailForm values={values} />;
  } else if (tab === "payment") {
    const bank = getPlatformBankAccount();
    content = paymentSettings.error || !paymentSettings.data ? <SettingError>Chưa tải được cấu hình thanh toán. Kiểm tra migration 202611180022_platform_payment_settings.sql.</SettingError>
      : <PaymentForm enabled={paymentSettings.data.sepay_enabled} bankLabel={bank ? `${bank.bank_name}, ${bank.account_number}, ${bank.account_name}` : null} webhookUrl={webhookUrl} webhookReady={sepayReady} vnpayEnabled={vnpayEnabled} vnpayConfigured={vnpayConfigured} vnpayIpnUrl={publicBaseUrl ? `${publicBaseUrl}/api/webhooks/vnpay-merchant-plan` : null} />;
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
    content = <IntegrationsPanel publicBaseUrl={publicBaseUrl} sepayConfigured={sepayReady} vnpayConfigured={vnpayConfigured} vnpayEnabled={vnpayEnabled} smtpConfigured={emailError ? null : Boolean(emailSettings)} menuReaderReady={menuReaderConfigured()} storageAvailable={(await loadBuckets()) !== null} />;
  }
  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head"><div>
        <h1>Cấu hình hệ thống</h1>
        <p className="ui-page-meta">Thông tin nền tảng, email, thanh toán, thông báo và chế độ bảo trì.</p>
      </div></header>

      <nav className="ps-status" aria-label="Trạng thái nhanh">
        {status.map((item) => <Link key={item.label} href={`/admin/settings?tab=${item.tab}`}>
          <span>{item.label}</span>
          <span className={`ui-badge${item.tone ? ` ui-badge-${item.tone}` : ""}`}>{item.value}</span>
        </Link>)}
      </nav>

      <TabsNav label="Nhóm cấu hình" active={`/admin/settings?tab=${tab}`} tabs={tabs.map((item) => ({ href: `/admin/settings?tab=${item.id}`, label: item.label }))} />
      {content}
    </main>
  );
}
