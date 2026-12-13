import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export type PlatformSettings = { platform_name: string; description: string; contact_email: string; support_phone: string; default_language: string; default_timezone: string; logo_url: string | null; favicon_url: string | null; facebook_url: string | null; tiktok_url: string | null };
export const defaultPlatformSettings: PlatformSettings = { platform_name: "GrowDesk", description: "Nền tảng tạo website và quản lý bán hàng cho cửa hàng.", contact_email: "", support_phone: "", default_language: "vi", default_timezone: "Asia/Ho_Chi_Minh", logo_url: null, favicon_url: null, facebook_url: null, tiktok_url: null };
/** Same patterns as the database checks in 202612130006_platform_social_links.sql. */
export const platformSocialPatterns = {
  facebook_url: /^https:\/\/(www\.|m\.)?(facebook\.com|fb\.com)\/[A-Za-z0-9._~/?=&%-]+$/,
  tiktok_url: /^https:\/\/(www\.)?tiktok\.com\/@[A-Za-z0-9._-]+\/?$/,
};
export async function getPlatformSettings({ anonymous = false } = {}) {
  try {
    const supabase = anonymous ? createAnonymousSettingsClient() : await createClient();
    const result = await supabase.from("platform_general_settings").select("platform_name, description, contact_email, support_phone, default_language, default_timezone, logo_url, favicon_url, facebook_url, tiktok_url").eq("id", true).maybeSingle();
    return { settings: result.data as PlatformSettings | null, error: result.error };
  } catch { return { settings: null, error: true }; }
}

function createAnonymousSettingsClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createSupabaseClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
