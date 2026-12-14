"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { getMerchantPlanWebhookSecret, getPlatformBankAccount } from "@/lib/merchant-billing";
import { getVnpayConfig } from "@/lib/payments/vnpay";
import { recordAdminActivity } from "@/lib/admin/activity-log";

type Result = { success?: string; error?: string } | null;

const vnpayReady = () => Boolean(getVnpayConfig() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

export async function savePaymentSettings(_previous: Result, form: FormData): Promise<Result> {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const enabled = form.get("sepay_enabled") === "on";
  // The VNPay switch is only on the form once migration 202612010009 has run.
  const vnpayAvailable = form.get("vnpay_available") === "1";
  const vnpayEnabled = vnpayAvailable && form.get("vnpay_enabled") === "on";
  if (enabled && (!getPlatformBankAccount() || !getMerchantPlanWebhookSecret())) return { error: "Cần cấu hình tài khoản ngân hàng và khóa webhook trên máy chủ trước khi bật." };
  if (vnpayEnabled && !vnpayReady()) return { error: "Cần cấu hình VNPAY_TMN_CODE, VNPAY_HASH_SECRET và service role trên máy chủ trước khi bật VNPay." };
  const values = vnpayAvailable
    ? { sepay_enabled: enabled, vnpay_enabled: vnpayEnabled, updated_at: new Date().toISOString() }
    : { sepay_enabled: enabled, updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from("platform_payment_settings").update(values).eq("id", true).select("id").maybeSingle();
  if (error || !data) return { error: "Chưa lưu được cấu hình thanh toán. Kiểm tra migration và quyền quản trị." };
  await recordAdminActivity(supabase, "setting.payment", { type: "setting", label: "Thanh toán gói" }, { sepay: enabled, vnpay: vnpayEnabled });
  revalidatePath("/admin/settings"); revalidatePath("/merchant-plan");
  const methods = [enabled && "chuyển khoản QR", vnpayEnabled && "VNPay"].filter(Boolean).join(" và ");
  return { success: methods ? `Đã lưu. Chủ cửa hàng có thể thanh toán gói qua ${methods}.` : "Đã tắt tạo yêu cầu thanh toán mới. Các giao dịch đang chờ vẫn được đối soát." };
}

export async function checkPaymentConfiguration(_previous: Result): Promise<Result> {
  void _previous;
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const { data, error } = await supabase.from("platform_payment_settings").select("sepay_enabled").eq("id", true).maybeSingle();
  if (error || !data) return { error: "Không đọc được cấu hình thanh toán. Kiểm tra cơ sở dữ liệu và migration." };
  const sepay = getPlatformBankAccount() && getMerchantPlanWebhookSecret();
  const vnpay = vnpayReady();
  if (!sepay && !vnpay) return { error: "Thiếu hoặc không hợp lệ: thông tin ngân hàng và khóa webhook SePay, hoặc khóa VNPay, hoặc service role trên máy chủ." };
  return { success: `SePay: ${sepay ? "đã cấu hình" : "chưa cấu hình"}. VNPay: ${vnpay ? "đã cấu hình" : "chưa cấu hình"}. ${data.sepay_enabled ? "Chuyển khoản mới đang bật." : "Chuyển khoản mới đang tắt."} Chưa kiểm tra kết nối thực tế tới SePay hay VNPay.` };
}
