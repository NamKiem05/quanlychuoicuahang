"use server";

import { channelNeedsPlan, storeChannels, type StoreChannel } from "@/lib/store-channels";
import { recordSecurityEvent } from "@/lib/security/events";
import { parseDimensions, readDimensions } from "@/lib/shipping/packaging";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { createHash, randomBytes } from "node:crypto";
import { resolveCname, resolveTxt } from "node:dns/promises";
import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import { getBankByCode } from "@viet-qr/core";
import { isRefundReceiptPath, refundReceiptBucket } from "@/lib/refund-receipt";
import { createClient } from "@/lib/supabase/server";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { getMerchantPlanStatus, requireMerchantFeature } from "@/lib/merchant-billing";
import { requireMerchantAccount } from "@/lib/platform-account";
import { refreshStorefront } from "@/lib/storefront-cache";
import { allowedStoreCategoryIds } from "@/lib/mvp-store-categories";
import { normalizeFacebook, normalizeZalo } from "@/lib/store-social";
import { isReservedStoreSlug } from "@/lib/reserved-store-slugs";
import { findProvince, findWard } from "@/lib/vietnam-provinces";
import { normalizeBrandColor } from "@/lib/brand-color";
import { parseAccountProfile } from "@/lib/account-profile";
import { requireFeature } from "@/lib/mvp-features";
import {
  getStoreBannerUrls,
  isStoreThemePreset,
  isStorefrontLayoutPreset,
  isStorefrontSection,
  isSelectableStorefrontStyle,
  storefrontSectionIds,
} from "@/lib/store-appearance";
import { dashboardMessages, getMerchantContext, getStoreMode } from "./data";
import { parsePreparationMinutes } from "@/lib/store-preparation";
import { getActiveMembership, activeStoreCookie, requireExpectedStore } from "@/lib/active-store";
import { cookies } from "next/headers";
import { resolveFormImage } from "@/lib/form-image-upload";
import { MAX_ORDER_WINDOWS, validateDayWindows, type OrderWindow } from "@/lib/store-order-hours";

/** The plan's product limit was reached (trigger enforce_plan_product_limit, migration 202611300008). */
function productLimitReached(error: { message?: string } | null) {
  return Boolean(error?.message?.includes("plan_product_limit"));
}

function formText(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/**
 * Optional dish sale price. undefined: the form has no such field (keep what is stored);
 * null: no sale; false: invalid (must be a whole number above 0 and below the base price).
 * The database enforces the same rule with products_sale_price_below_price.
 */
function readSalePrice(formData: FormData, priceVnd: number): number | null | undefined | false {
  if (!formData.has("sale_price_vnd")) return undefined;
  const text = formText(formData, "sale_price_vnd");
  if (!text) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 && value < priceVnd ? value : false;
}

function isValidDateInput(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function vietnamToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Online order actions return to the online order board, reopening the order's dialog when asked. */
/** Staff take money only during an open cash shift (trigger of migration 202612060008). */
function cashShiftRequired(error: { message?: string }) {
  return Boolean(error.message?.includes("cash shift required"));
}

function orderListRedirect(formData: FormData, message: string) {
  const params = new URLSearchParams({ message });
  const orderId = formText(formData, "order_id");
  if (formData.get("reopen_order_detail") === "yes" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderId)) {
    params.set("detail", orderId);
  }
  return "/dashboard/online-orders?" + params.toString();
}

function slugify(value: string) {
  return value
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function getOwnedProductImagePath(url: string | null, storeId: string) {
  if (!url) return null;
  const storagePrefix = getSupabaseEnv().url.replace(/\/$/, "") + "/storage/v1/object/public/product-images/";
  if (!url.startsWith(storagePrefix)) return null;

  try {
    const path = decodeURIComponent(url.slice(storagePrefix.length));
    const parts = path.split("/");
    if (parts.length !== 2 || parts[0] !== storeId || !parts[1] || parts[1] === "." || parts[1] === "..") return null;
    return path;
  } catch {
    return null;
  }
}

async function removeOwnedProductImage(
  supabase: Awaited<ReturnType<typeof createClient>>,
  url: string | null,
  storeId: string,
) {
  const path = getOwnedProductImagePath(url, storeId);
  if (!path) return false;
  const { error } = await supabase.storage.from("product-images").remove([path]);
  return Boolean(error);
}

function getOwnedStoreAppearanceAssetPath(url: string | null, storeId: string, kind: "logo" | "banner") {
  const path = getOwnedProductImagePath(url, storeId);
  if (!path) return null;
  const filename = path.split("/")[1];
  return filename.startsWith(`branding-${kind}-`) && /\.(jpg|png|webp)$/i.test(filename) ? path : null;
}

/** Membership read by getSessionUser, reused by getManagedStoreId in the same action (one query instead of two). */
const sessionMemberships = new WeakMap<object, { userId: string; membership: Awaited<ReturnType<typeof getActiveMembership>> }>();

async function getSessionUser(formData?: FormData) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  if (!userId) redirect("/login");
  if (formData) {
    // The account check and the membership read are independent: run them together.
    const [, membership] = await Promise.all([requireMerchantAccount(supabase), getActiveMembership(supabase, userId)]);
    if (!membership) redirect("/dashboard");
    requireExpectedStore(formData, membership.store_id);
    sessionMemberships.set(supabase, { userId, membership });
  } else {
    await requireMerchantAccount(supabase);
  }
  return { supabase, userId };
}

async function getManagedStoreId(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const known = sessionMemberships.get(supabase);
  const membership = known?.userId === userId ? known.membership : await getActiveMembership(supabase, userId);

  if (!membership) redirect("/dashboard");
  return membership.store_id;
}

async function recordSignOut(supabase: Awaited<ReturnType<typeof createClient>>, reason: string | null) {
  const { data: signedIn } = await supabase.auth.getClaims();
  if (signedIn?.claims?.sub) {
    const claims = signedIn.claims;
    await recordSecurityEvent({ event: "logout", reason, userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null });
  }
}

/** Signs out this device only: a shared counter or kitchen device stays signed in. */
export async function signOut() {
  const supabase = await createClient();
  await recordSignOut(supabase, null);
  // The local scope clears this device's cookies before it calls the server, so an error it returns
  // still leaves this device signed out; only a throw means the cookies may be intact.
  const result = await supabase.auth.signOut({ scope: "local" }).catch(() => null);
  if (!result) redirect("/auth/signout-failed");
  (await cookies()).delete(activeStoreCookie);
  redirect("/login");
}

/** Ends every session of the account: a lost phone, or a platform admin signing out. */
export async function signOutEverywhere() {
  const supabase = await createClient();
  await recordSignOut(supabase, "all_devices");
  const result = await supabase.auth.signOut({ scope: "global" }).catch(() => null);
  if (!result || result.error) redirect("/auth/signout-failed");
  (await cookies()).delete(activeStoreCookie);
  redirect("/login");
}

/**
 * The member's own name and phone (account page). RLS (profiles_update_self) and the column grant
 * (display_name, phone) limit the write to the signed-in user's profile row; the row is matched by
 * the session's user id, never by an id from the form.
 */
export async function updateAccountProfile(
  _previous: { error?: string; savedAt?: number },
  formData: FormData,
): Promise<{ error?: string; savedAt?: number }> {
  const { supabase, userId } = await getSessionUser();
  const input = parseAccountProfile(formData.get("display_name"), formData.get("phone"));
  if (!input.ok) return { error: input.error };
  const { data, error } = await supabase.from("profiles")
    .update({ display_name: input.displayName, phone: input.phone }).eq("id", userId).select("id");
  if (error || !data?.length) return { error: "Chưa lưu được thông tin. Vui lòng thử lại." };
  // The name shows in the header's account menu (dashboard layout) and on the account pages.
  revalidatePath("/dashboard", "layout");
  return { savedAt: Date.now() };
}

export async function changeAccountPassword(
  _previous: { error?: string; success?: boolean },
  formData: FormData,
): Promise<{ error?: string; success?: boolean }> {
  const { supabase, userId } = await getSessionUser();
  const current = formData.get("current_password");
  const password = formData.get("new_password");
  const confirmation = formData.get("confirm_password");

  if (typeof current !== "string" || !current || typeof password !== "string" || password.length < 8) {
    return { error: "Nhập mật khẩu hiện tại và ít nhất 8 ký tự cho mật khẩu mới." };
  }
  if (password !== confirmation) return { error: "Mật khẩu xác nhận chưa khớp." };
  if (password === current) return { error: "Mật khẩu mới phải khác mật khẩu hiện tại." };

  // Supabase does not check current_password on updateUser unless the project enables it, so an
  // open session alone could change the password (found 2026-12-09). Check it here: sign in with it
  // on a throwaway client (no cookies), then end that extra session.
  const { data: claims } = await supabase.auth.getClaims();
  const email = claims?.claims.email;
  if (typeof email !== "string" || !email) return { error: "Tài khoản này chưa có mật khẩu (đăng nhập bằng Google/Facebook)." };
  const { url, publishableKey } = getSupabaseEnv();
  const verifier = createStatelessClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const check = await verifier.auth.signInWithPassword({ email, password: current });
  if (check.error || check.data.user?.id !== userId) {
    if (check.error?.code === "over_request_rate_limit") return { error: "Thử sai quá nhiều lần. Vui lòng đợi vài phút rồi thử lại." };
    return { error: "Mật khẩu hiện tại chưa đúng." };
  }
  await verifier.auth.signOut({ scope: "local" }).catch(() => null);

  const { error } = await supabase.auth.updateUser({ password, current_password: current });
  if (error?.code === "reauthentication_needed") return { error: "Hãy đăng nhập lại rồi thử đổi mật khẩu." };
  if (error?.code === "invalid_credentials") return { error: "Mật khẩu hiện tại chưa đúng." };
  if (error?.code === "weak_password") return { error: "Mật khẩu mới chưa đáp ứng yêu cầu bảo mật." };
  if (error) return { error: "Chưa đổi được mật khẩu. Vui lòng kiểm tra mật khẩu hiện tại và thử lại." };
  return { success: true };
}

export async function createStore(formData: FormData) {
  const { supabase } = await getSessionUser();
  const categoryId = formText(formData, "business_category_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(categoryId)) redirect("/dashboard?message=invalid-business-category");
  // MVP: the server re-checks the category is food & drink; the filtered select is only a convenience.
  let allowedCategories: Set<string> | null;
  try { allowedCategories = await allowedStoreCategoryIds(supabase); } catch { redirect("/dashboard?message=store-create-failed"); }
  if (allowedCategories && !allowedCategories.has(categoryId)) redirect("/dashboard?message=invalid-business-category");
  const name = formText(formData, "name");
  const phone = formText(formData, "phone");
  const address = formText(formData, "address");
  const province = findProvince(formText(formData, "province_code"));
  const ward = findWard(province, formText(formData, "ward_code"));
  const slug = slugify(formText(formData, "slug") || name);
  const latitudeText = formText(formData, "latitude");
  const longitudeText = formText(formData, "longitude");

  if (name.length < 2 || name.length > 120 || !slug || slug.length > 80) redirect("/dashboard?message=invalid-store");
  if (!province || !ward) redirect("/dashboard?message=invalid-store-province");
  if (isReservedStoreSlug(slug)) redirect("/dashboard?message=invalid-reserved-store-slug");
  if (Boolean(latitudeText) !== Boolean(longitudeText)) redirect("/dashboard?message=invalid-location");

  let location: string | null = null;
  if (latitudeText && longitudeText) {
    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    if (
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    ) {
      redirect("/dashboard?message=invalid-location");
    }
    location = `SRID=4326;POINT(${longitude} ${latitude})`;
  }

  const { error } = await supabase.rpc("create_store_with_merchant_plan", {
    category_id: categoryId,
    store_name: name,
    store_slug: slug,
    store_phone: phone || null,
    store_address: address || null,
    store_location: location,
    store_province: province.code,
    store_ward: ward.code,
  });
  if (error?.message === "invalid_business_category") redirect("/dashboard?message=invalid-business-category");
  if (error?.message === "reserved_store_slug") redirect("/dashboard?message=invalid-reserved-store-slug");
  if (error) redirect("/dashboard?message=store-create-failed");
  revalidatePath("/dashboard");
  // The creator is the billing owner (migration 202611300010): without a plan or trial in force
  // the store cannot take orders yet, so send the owner to choose one first.
  const { status: plan, error: planError } = await getMerchantPlanStatus(supabase);
  redirect(planError || plan?.current_plan ? "/dashboard?message=store-created" : "/merchant-plan?message=store-created");
}

export async function updateStoreLocation(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) redirect("/dashboard/store?message=owner-required");
  refreshStorefront(membership.store_id);

  const latitudeText = formText(formData, "latitude");
  const longitudeText = formText(formData, "longitude");
  const latitude = Number(latitudeText);
  const longitude = Number(longitudeText);
  if (
    !latitudeText || !longitudeText ||
    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
    latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
  ) {
    redirect("/dashboard/store?message=invalid-location");
  }

  const { error } = await supabase
    .from("stores")
    .update({ location: `SRID=4326;POINT(${longitude} ${latitude})` })
    .eq("id", membership.store_id);
  redirect(error ? "/dashboard/store?message=location-update-failed" : "/dashboard/store?message=location-updated");
}

export async function updateStoreProfile(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) redirect("/dashboard/store?message=owner-required");
  refreshStorefront(membership.store_id);

  const name = formText(formData, "name");
  const slug = slugify(formText(formData, "slug"));
  const phone = formText(formData, "phone");
  const address = formText(formData, "address");
  // Shown on the storefront (hero and "Về quán"); line breaks are kept, blank lines collapsed.
  const description = formText(formData, "description").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n");
  if (
    name.length < 2 || name.length > 120 ||
    !slug || slug.length > 80 || phone.length > 30 || address.length > 255 || description.length > 500
  ) {
    redirect("/dashboard/store?message=invalid-store-profile");
  }
  // Zalo / Facebook (migration 202611300011): only when the form showed the fields.
  const hasSocial = formData.has("zalo_url") && formData.has("facebook_url");
  const zalo = normalizeZalo(formText(formData, "zalo_url"));
  const facebook = normalizeFacebook(formText(formData, "facebook_url"));
  if (hasSocial && !zalo.ok) redirect("/dashboard/store?message=invalid-store-zalo");
  if (hasSocial && !facebook.ok) redirect("/dashboard/store?message=invalid-store-facebook");
  // Province and ward (migration 202612090004): both required whenever the form showed them.
  const hasArea = formData.has("province_code");
  const province = findProvince(formText(formData, "province_code"));
  const ward = findWard(province, formText(formData, "ward_code"));
  if (hasArea && (!province || !ward)) redirect("/dashboard/store?message=invalid-store-province");

  const { data: matchingStore } = await supabase
    .from("stores")
    .select("id")
    .eq("slug", slug)
    .neq("id", membership.store_id)
    .maybeSingle();
  if (matchingStore) redirect("/dashboard/store?message=store-slug-taken");

  const { error } = await supabase
    .from("stores")
    .update({
      name,
      slug,
      phone: phone || null,
      address: address || null,
      // Left unchanged when the form could not show the field (store details failed to load).
      ...(formData.has("description") ? { description } : {}),
      ...(hasSocial && zalo.ok && facebook.ok ? { zalo_url: zalo.value, facebook_url: facebook.value } : {}),
      ...(hasArea && province && ward ? { province_code: province.code, ward_code: ward.code } : {}),
    })
    .eq("id", membership.store_id);

  if (error?.code === "23505") redirect("/dashboard/store?message=store-slug-taken");
  // A changed slug that names an app route (migration 202612010003 trigger).
  if (error?.message === "reserved_store_slug") redirect("/dashboard/store?message=invalid-reserved-store-slug");
  redirect(error ? "/dashboard/store?message=store-profile-update-failed" : "/dashboard/store?message=store-profile-updated");
}

export async function saveStoreAppearance(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) redirect("/dashboard/store?message=owner-required");
  refreshStorefront(membership.store_id);
  await requireMerchantFeature(supabase, membership.store_id, "appearance");

  const rawLogoUrl = formText(formData, "logo_url");
  const rawBannerUrl = formText(formData, "banner_url");
  const slideshowSubmitted = formData.get("banner_slideshow") === "true";
  const submittedBanners = formData.getAll("banner_urls").map((value) => String(value).trim());
  const theme = formText(formData, "theme_preset");
  // Free brand colour (migration 202612090005): only when the form showed the picker; empty = use the preset.
  const hasBrandColor = formData.has("brand_color");
  const brandColorText = formText(formData, "brand_color");
  const brandColor = normalizeBrandColor(brandColorText);
  const style = formData.get("storefront_style");
  const layout = formText(formData, "storefront_layout");
  const sectionOrder = formData.getAll("storefront_section_order").map((value) => String(value));
  const hiddenSections = [...new Set(formData.getAll("storefront_hidden_sections").map((value) => String(value)))];
  const [{ data: store }, bannerResult] = await Promise.all([supabase
    .from("stores")
    .select("id, slug, logo_url, banner_url, updated_at")
    .eq("id", membership.store_id)
    .maybeSingle(),
    supabase.from("stores").select("banner_urls").eq("id", membership.store_id).maybeSingle(),
  ]);
  if (!store) redirect("/dashboard/appearance?message=store-appearance-save-failed");
  const galleryUnavailable = bannerResult.error?.code === "42703" || bannerResult.error?.code === "PGRST204";
  if (slideshowSubmitted && galleryUnavailable) redirect("/dashboard/appearance?message=store-banner-migration-required");
  if (bannerResult.error && !galleryUnavailable) redirect("/dashboard/appearance?message=store-appearance-save-failed");
  if (formData.has("appearance_version") && formText(formData, "appearance_version") !== store.updated_at) {
    redirect("/dashboard/appearance?message=store-appearance-changed");
  }

  const logoUrl = rawLogoUrl || null;
  const previousBanners = getStoreBannerUrls(bannerResult.data?.banner_urls, store.banner_url);
  const bannerUrls = slideshowSubmitted
    ? submittedBanners
    : rawBannerUrl ? [...new Set([rawBannerUrl, ...previousBanners.filter((url) => url !== store.banner_url)])] : [];
  const bannerUrl = bannerUrls[0] ?? null;
  const validOrder = sectionOrder.length === storefrontSectionIds.length
    && new Set(sectionOrder).size === storefrontSectionIds.length
    && sectionOrder.every(isStorefrontSection)
    && storefrontSectionIds.every((section) => sectionOrder.includes(section));
  const validHiddenSections = hiddenSections.every((section) => isStorefrontSection(section) && section !== "menu");
  const validLogo = rawLogoUrl.length <= 2048 && (!rawLogoUrl || rawLogoUrl === store.logo_url || Boolean(getOwnedStoreAppearanceAssetPath(rawLogoUrl, store.id, "logo")));
  const validBanner = bannerUrls.length <= 3 && new Set(bannerUrls).size === bannerUrls.length
    && bannerUrls.every((url) => url.length > 0 && url.length <= 2048
      && (previousBanners.includes(url) || Boolean(getOwnedStoreAppearanceAssetPath(url, store.id, "banner"))));
  if (
    !validLogo || !validBanner || !isStoreThemePreset(theme) || (hasBrandColor && brandColorText !== "" && !brandColor) || (style !== null && !isSelectableStorefrontStyle(style)) || !isStorefrontLayoutPreset(layout) ||
    !validOrder || !validHiddenSections
  ) {
    redirect("/dashboard/appearance?message=invalid-store-appearance");
  }

  const { data: savedStore, error } = await supabase
    .from("stores")
    .update({
      logo_url: logoUrl,
      banner_url: bannerUrl,
      ...(slideshowSubmitted ? { banner_urls: bannerUrls } : {}),
      theme_preset: theme,
      ...(hasBrandColor ? { brand_color: brandColor } : {}),
      ...(style === null ? {} : { storefront_style: style }),
      storefront_layout: layout,
      storefront_section_order: sectionOrder,
      storefront_hidden_sections: hiddenSections,
    })
    .eq("id", store.id).eq("updated_at", store.updated_at)
    .select("id").maybeSingle();
  if (error) redirect("/dashboard/appearance?message=store-appearance-save-failed");
  if (!savedStore) redirect("/dashboard/appearance?message=store-appearance-changed");

  revalidatePath(`/${store.slug}`);
  revalidatePath(`/store-host/${store.slug}`);
  revalidatePath("/dashboard/appearance");

  let cleanupFailed = false;
  for (const [kind, previousUrl] of [
    ...(store.logo_url && store.logo_url !== logoUrl ? [["logo", store.logo_url] as const] : []),
    ...previousBanners.filter((url) => !bannerUrls.includes(url)).map((url) => ["banner", url] as const),
  ]) {
    const path = getOwnedStoreAppearanceAssetPath(previousUrl, store.id, kind);
    if (!path) continue;
    const { error: cleanupError } = await supabase.storage.from("product-images").remove([path]);
    cleanupFailed ||= Boolean(cleanupError);
  }

  redirect(cleanupFailed
    ? "/dashboard/appearance?message=store-appearance-image-cleanup-failed"
    : "/dashboard/appearance?message=store-appearance-saved");
}

/** One of the three switches on the dashboard home. The store comes from the session; expectedStoreId only guards a stale tab. */
export async function setStoreChannel(expectedStoreId: string, channel: StoreChannel, enabled: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!storeChannels.includes(channel) || typeof enabled !== "boolean") return { ok: false, message: "Yêu cầu không hợp lệ. Hãy tải lại trang." };
  const { supabase, userId } = await getSessionUser();
  const membership = await getActiveMembership(supabase, userId);
  if (membership?.role !== "owner") return { ok: false, message: "Chỉ chủ cửa hàng mới thay đổi được công tắc này." };
  const storeId = membership.store_id;
  if (storeId !== expectedStoreId) return { ok: false, message: "Cửa hàng đang làm việc đã thay đổi. Hãy tải lại trang." };
  if (enabled && channelNeedsPlan(channel)) {
    const { data: planAllowsOrders, error } = await supabase.rpc("merchant_plan_allows_orders", { target_store: storeId });
    if (error || planAllowsOrders == null) return { ok: false, message: "Chưa kiểm tra được gói dịch vụ. Hãy thử lại sau ít phút." };
    if (!planAllowsOrders) return { ok: false, message: "Cửa hàng chưa có gói dịch vụ còn hiệu lực nên chưa bật được nhận đơn. Hãy chọn gói rồi thử lại." };
  }
  refreshStorefront(storeId);

  let failed: boolean;
  if (channel === "online") {
    const { data, error } = await supabase.from("stores").update({ accepts_orders: enabled }).eq("id", storeId).select("id").maybeSingle();
    failed = Boolean(error) || !data;
  } else {
    const { error } = await supabase.rpc(channel === "dineIn" ? "store_set_dine_in_enabled" : "store_set_show_in_app", { p_store_id: storeId, p_enabled: enabled });
    if (error?.message === "store_hidden_by_platform") return { ok: false, message: "GrowDesk đang ẩn quán khỏi app nên chưa bật lại được. Hãy gửi yêu cầu hỗ trợ." };
    failed = Boolean(error);
  }
  if (failed) return { ok: false, message: "Chưa lưu được thay đổi. Hãy tải lại trang rồi thử lại." };
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

export async function updateStorePreparation(formData: FormData) {
  const { supabase, membership, store } = await getMerchantContext();
  if (!store || membership?.role !== "owner") redirect("/dashboard/store?message=owner-required");
  requireExpectedStore(formData, store.id);
  if (await getStoreMode(store.id) === "retail") redirect("/dashboard/store?message=store-preparation-failed");

  const minutes = parsePreparationMinutes(formData.get("preparation_minutes"));
  if (minutes === undefined) redirect("/dashboard/store?message=invalid-store-preparation#preparation");
  const { data, error } = await supabase.from("stores").update({ preparation_minutes: minutes })
    .eq("id", store.id).select("id").maybeSingle();
  if (error || !data) redirect("/dashboard/store?message=store-preparation-failed#preparation");
  revalidatePath("/dashboard/store");
  redirect("/dashboard/store?message=store-preparation-updated#preparation");
}

export async function updateStoreOrderHours(formData: FormData) {
  const { supabase, membership, store } = await getMerchantContext();
  if (!store || membership?.role !== "owner") redirect("/dashboard/store?message=owner-required");
  requireExpectedStore(formData, store.id);
  refreshStorefront(store.id);

  // Each open day posts up to MAX_ORDER_WINDOWS windows as opens_<day>_<n> / closes_<day>_<n>.
  let hours: (OrderWindow[] | null)[] | null = null;
  if (formData.has("schedule_enabled")) {
    hours = [];
    const timeFormat = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    for (let day = 0; day < 7; day++) {
      if (!formData.has(`day_${day}`)) {
        hours.push(null);
        continue;
      }
      const windows: OrderWindow[] = [];
      for (let index = 0; index < MAX_ORDER_WINDOWS; index++) {
        if (!formData.has(`opens_${day}_${index}`)) continue;
        const opens = formText(formData, `opens_${day}_${index}`);
        const closes = formText(formData, `closes_${day}_${index}`);
        if (!timeFormat.test(opens) || !timeFormat.test(closes)) redirect("/dashboard/store?message=invalid-store-order-hours#order-hours");
        windows.push([minutes(opens), minutes(closes)]);
      }
      if (!windows.length || validateDayWindows(windows)) redirect("/dashboard/store?message=invalid-store-order-hours#order-hours");
      hours.push(windows.sort((a, b) => a[0] - b[0]));
    }
  }

  const { data, error } = await supabase.from("stores").update({ order_hours: hours })
    .eq("id", store.id).select("id").maybeSingle();
  redirect(`/dashboard/store?message=${error || !data ? "store-order-hours-failed" : "store-order-hours-updated"}#order-hours`);
}

export async function updateStorePaymentSettings(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) redirect("/dashboard/payment?message=payment-owner-required");
  refreshStorefront(membership.store_id);

  const bankCode = formText(formData, "bank_code").toUpperCase();
  const accountNumber = formText(formData, "account_number");
  const accountName = formText(formData, "account_name");
  const enabledText = formText(formData, "is_enabled");
  const bank = getBankByCode(bankCode);

  if (!bank || !/^[0-9]{6,30}$/.test(accountNumber) || accountName.length < 2 || accountName.length > 100 || !["true", "false"].includes(enabledText)) {
    redirect("/dashboard/payment?message=invalid-payment-settings");
  }

  const { data: previousSettings } = await supabase
    .from("store_payment_methods")
    .select("bank_code, account_number")
    .eq("store_id", membership.store_id)
    .maybeSingle();
  const accountChanged = Boolean(previousSettings && (
    previousSettings.bank_code !== bank.code || previousSettings.account_number !== accountNumber
  ));

  const { error } = await supabase.from("store_payment_methods").upsert({
    store_id: membership.store_id,
    bank_code: bank.code,
    bank_name: bank.fullName,
    account_number: accountNumber,
    account_name: accountName,
    is_enabled: enabledText === "true",
  }, { onConflict: "store_id" });

  if (!error && (accountChanged || enabledText !== "true")) {
    // A webhook configured for a previous bank account must not confirm new orders.
    await supabase.rpc("reset_store_sepay_webhook_key", {
      requested_store_id: membership.store_id,
    });
  }

  redirect(error ? "/dashboard/payment?message=payment-settings-failed" : "/dashboard/payment?message=payment-settings-updated");
}

export async function createSePayWebhookKey(expectedStoreId: string) {
  const { supabase, userId } = await getSessionUser();
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) return { ok: false as const, message: "Chỉ chủ cửa hàng mới có thể thiết lập." };
  refreshStorefront(membership.store_id);
  if (membership.store_id !== expectedStoreId) return { ok: false as const, message: "Cửa hàng đang làm việc đã thay đổi. Hãy tải lại trang." };

  const { data: paymentSettings } = await supabase
    .from("store_payment_methods")
    .select("is_enabled")
    .eq("store_id", membership.store_id)
    .maybeSingle();
  if (!paymentSettings?.is_enabled) {
    return { ok: false as const, message: "Hãy bật thanh toán QR trước." };
  }

  const secret = randomBytes(32).toString("hex");
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const { error } = await createAdminClient()
    .from("store_sepay_webhook_keys")
    .upsert({ store_id: membership.store_id, secret_hash: secretHash, enabled: false }, { onConflict: "store_id" });

  if (error) return { ok: false as const, message: "Chưa tạo được khóa kết nối. Hãy thử lại." };
  revalidatePath("/dashboard/store");
  return { ok: true as const, secret };
}

export async function updateStoreDeliverySettings(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;

  if (!membership) redirect("/dashboard/shipping?message=owner-required");
  refreshStorefront(membership.store_id);

  const enabled = formData.get("delivery_enabled") === "on";
  const pickupEnabled = formData.get("pickup_enabled") === "on";
  const radiusKm = Number(formText(formData, "delivery_radius_km"));
  const feeVnd = Number(formText(formData, "delivery_fee_vnd"));
  const minimumText = formText(formData, "delivery_min_order_vnd");
  const minimumVnd = minimumText ? Number(minimumText) : 0;
  if (
    !Number.isFinite(radiusKm) || radiusKm < 0.5 || radiusKm > 20 ||
    !Number.isSafeInteger(feeVnd) || feeVnd < 0 ||
    !Number.isSafeInteger(minimumVnd) || minimumVnd < 0 || minimumVnd > 100_000_000
  ) {
    redirect("/dashboard/shipping?message=invalid-delivery-settings");
  }

  if (!enabled && !pickupEnabled) redirect("/dashboard/shipping?message=fulfillment-required");
  if (enabled) {
    const { data: store } = await supabase
      .from("stores")
      .select("id, latitude")
      .eq("id", membership.store_id)
      .maybeSingle();
    if (store?.latitude == null) redirect("/dashboard/shipping?message=delivery-location-required");
  }

  const { error } = await supabase
    .from("stores")
    .update({
      delivery_enabled: enabled,
      pickup_enabled: pickupEnabled,
      delivery_radius_m: Math.round(radiusKm * 1000),
      delivery_fee_vnd: feeVnd,
      delivery_min_order_vnd: minimumVnd,
    })
    .eq("id", membership.store_id);

  redirect(error ? "/dashboard/shipping?message=delivery-settings-failed" : "/dashboard/shipping?message=delivery-settings-updated");
}

function getCategoryImagePath(url: string | null, storeId: string) {
  const path = getOwnedProductImagePath(url, storeId);
  return path && /^category-[0-9a-f-]{36}\.(jpg|png|webp)$/.test(path.split("/")[1]) ? path : null;
}

export async function saveCategory(
  categoryId: string | null,
  previousImage: string | null,
  _previous: string | null,
  formData: FormData,
): Promise<string | null> {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const name = formText(formData, "name");
  const slug = slugify(name);
  if (!name || !slug || name.length > 100) return "Hãy nhập tên danh mục hợp lệ.";
  const image = await resolveFormImage(supabase, formData, storeId, "category-");
  if (!image.ok) return image.reason === "invalid" ? "Ảnh không hợp lệ. Hãy chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB." : "Chưa tải được ảnh lên. Hãy kiểm tra kết nối rồi thử lại.";
  const imageUrl = image.url;
  const changeImage = formData.has("image_url") && (imageUrl || null) !== previousImage;
  if (changeImage && imageUrl && !getCategoryImagePath(imageUrl, storeId)) {
    if (image.uploaded) await removeOwnedProductImage(supabase, imageUrl, storeId);
    return "Hãy tải ảnh danh mục từ thiết bị của bạn.";
  }
  const fields = { name, slug, ...(changeImage ? { image_url: imageUrl || null } : {}) };
  let update = categoryId
    ? supabase.from("categories").update(fields).eq("store_id", storeId).eq("id", categoryId)
    : null;
  if (update && changeImage) {
    update = previousImage === null ? update.is("image_url", null) : update.eq("image_url", previousImage);
  }
  const { data, error } = update
    ? await update.select("id").maybeSingle()
    : await supabase.from("categories").insert({ store_id: storeId, ...fields }).select("id").single();
  if (error || !data) {
    if (image.uploaded) await removeOwnedProductImage(supabase, imageUrl, storeId);
    return error?.code === "23505" ? "Tên danh mục này đã được dùng. Hãy chọn tên khác." : "Chưa lưu được danh mục. Vui lòng tải lại trang và thử lại.";
  }

  const cleanupFailed = categoryId && changeImage && getCategoryImagePath(previousImage, storeId)
    ? await removeOwnedProductImage(supabase, previousImage, storeId)
    : false;
  const message = cleanupFailed ? "category-image-cleanup-failed" : categoryId ? "category-updated" : "category-created";
  revalidatePath("/dashboard/menu");
  redirect(`/dashboard/menu?message=${message}`);
}

export async function deleteCategory(categoryId: string, _previous: string | null, formData: FormData): Promise<string | null> {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const { data, error } = await supabase.from("categories").delete()
    .eq("store_id", storeId).eq("id", categoryId).select().maybeSingle();

  if (error?.code === "23503") return "Danh mục vẫn còn sản phẩm. Hãy chuyển sản phẩm sang danh mục khác hoặc chọn Chưa phân loại trước khi xóa.";
  if (error || !data) return "Chưa xóa được danh mục. Vui lòng tải lại trang và thử lại.";

  const imageUrl = typeof data.image_url === "string" ? data.image_url : null;
  const cleanupFailed = getCategoryImagePath(imageUrl, storeId)
    ? await removeOwnedProductImage(supabase, imageUrl, storeId)
    : false;
  revalidatePath("/dashboard/menu");
  redirect(cleanupFailed ? "/dashboard/menu?message=category-delete-image-cleanup-failed" : "/dashboard/menu?message=category-deleted");
}

/** Checks and saves a new code; answers with the page message key of the result. */
async function insertPromotion(formData: FormData): Promise<"promotion-created" | "invalid-promotion" | "promotion-create-failed"> {
  requireFeature("promotions");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  await requireMerchantFeature(supabase, storeId, "promotions");
  const code = formText(formData, "code").toUpperCase();
  const discountType = formText(formData, "discount_type");
  const discountValue = Number(formText(formData, "discount_value"));
  const minimumSubtotal = Number(formText(formData, "minimum_subtotal_vnd") || "0");
  const usageLimitText = formText(formData, "usage_limit");
  const usageLimit = usageLimitText ? Number(usageLimitText) : null;
  const startsOn = formText(formData, "starts_on");
  const endsOn = formText(formData, "ends_on");
  const effectiveStart = startsOn || vietnamToday();
  const isPublic = formText(formData, "is_public") === "on";

  if (
    !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(code) ||
    !["percent", "fixed"].includes(discountType) ||
    !Number.isSafeInteger(discountValue) || discountValue < 1 ||
    (discountType === "percent" && discountValue > 100) || discountValue > 1_000_000_000 ||
    !Number.isSafeInteger(minimumSubtotal) || minimumSubtotal < 0 || minimumSubtotal > 1_000_000_000_000 ||
    (usageLimit !== null && (!Number.isSafeInteger(usageLimit) || usageLimit < 1 || usageLimit > 1_000_000)) ||
    (startsOn && !isValidDateInput(startsOn)) ||
    (endsOn && !isValidDateInput(endsOn)) ||
    (endsOn && endsOn < effectiveStart)
  ) {
    return "invalid-promotion";
  }

  const promotionData: {
    store_id: string;
    code: string;
    discount_type: "percent" | "fixed";
    discount_value: number;
    minimum_subtotal_vnd: number;
    usage_limit: number | null;
    ends_on: string | null;
    starts_on?: string;
    is_public: boolean;
  } = {
    store_id: storeId,
    code,
    discount_type: discountType as "percent" | "fixed",
    discount_value: discountValue,
    minimum_subtotal_vnd: minimumSubtotal,
    usage_limit: usageLimit,
    ends_on: endsOn || null,
    is_public: isPublic,
  };
  if (startsOn) promotionData.starts_on = startsOn;

  const { error } = await supabase.from("store_promotions").insert(promotionData);
  return error ? "promotion-create-failed" : "promotion-created";
}

export async function createPromotion(formData: FormData) {
  redirect(`/dashboard/promotions?message=${await insertPromotion(formData)}`);
}

export type PromotionFormState = { error: string | null; created: number };

/** The create dialog of the promotions page: an error stays in the open dialog with what was typed. */
export async function createPromotionInDialog(previous: PromotionFormState, formData: FormData): Promise<PromotionFormState> {
  const result = await insertPromotion(formData);
  if (result !== "promotion-created") return { error: dashboardMessages[result], created: previous.created };
  revalidatePath("/dashboard/promotions");
  // The page the dialog sits on comes back with this response, so the new code is listed at once.
  refresh();
  return { error: null, created: previous.created + 1 };
}

/** Show or hide a code in the customer app (get_public_store_promotions). */
export async function updatePromotionPublic(formData: FormData) {
  requireFeature("promotions");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  await requireMerchantFeature(supabase, storeId, "promotions");
  const promotionId = formText(formData, "promotion_id");
  const nextPublic = formText(formData, "next_public");

  if (!/^[0-9a-f-]{36}$/i.test(promotionId) || !["true", "false"].includes(nextPublic)) {
    redirect("/dashboard/promotions?message=invalid-promotion");
  }

  const { data, error } = await supabase
    .from("store_promotions")
    .update({ is_public: nextPublic === "true" })
    .eq("id", promotionId)
    .eq("store_id", storeId)
    .select("id")
    .maybeSingle();

  redirect(error || !data
    ? "/dashboard/promotions?message=promotion-update-failed"
    : "/dashboard/promotions?message=promotion-visibility-updated");
}

export async function updatePromotionActive(formData: FormData) {
  requireFeature("promotions");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  await requireMerchantFeature(supabase, storeId, "promotions");
  const promotionId = formText(formData, "promotion_id");
  const nextActive = formText(formData, "next_active");

  if (!/^[0-9a-f-]{36}$/i.test(promotionId) || !["true", "false"].includes(nextActive)) {
    redirect("/dashboard/promotions?message=invalid-promotion");
  }

  const { data, error } = await supabase
    .from("store_promotions")
    .update({ is_active: nextActive === "true" })
    .eq("id", promotionId)
    .eq("store_id", storeId)
    .select("id")
    .maybeSingle();

  redirect(error || !data
    ? "/dashboard/promotions?message=promotion-update-failed"
    : "/dashboard/promotions?message=promotion-updated");
}

/** Menu page URL with a toast message, reopening the dish editor when productId is a valid id. */
function menuRedirect(message: string, productId?: string) {
  const edit = productId && /^[0-9a-f-]{36}$/i.test(productId) ? `&edit=${productId}` : "";
  return `/dashboard/menu?message=${message}${edit}`;
}

function parseOptionLines(text: string) {
  const optionLines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return optionLines.map((line) => {
    const separatorIndex = line.lastIndexOf("|");
    if (separatorIndex < 1) return null;
    const optionName = line.slice(0, separatorIndex).trim();
    const priceText = line.slice(separatorIndex + 1).trim();
    if (!optionName || optionName.length > 80 || !/^\d{1,10}$/.test(priceText)) return null;
    const priceAdjustment = Number(priceText);
    if (!Number.isSafeInteger(priceAdjustment) || priceAdjustment > 1_000_000_000) return null;
    return { name: optionName, price_adjustment_vnd: priceAdjustment };
  });
}

export async function createProduct(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const name = formText(formData, "name");
  const priceVnd = Number(formText(formData, "price_vnd"));
  const categoryId = formText(formData, "category_id");
  const brandId = formText(formData, "brand_id");
  const variantsText = formText(formData, "variants_json");
  const description = formText(formData, "description");
  const shipping = readDimensions(formData);
  const stockText = formText(formData, "stock_quantity");
  const stockQuantity = stockText === "" ? null : Number(stockText);
  const lowStockThreshold = formData.has("low_stock_threshold") ? Number(formText(formData, "low_stock_threshold") || "5") : null;
  const slug = slugify(name);

  if (shipping === false || !name || !slug || name.length > 160 || description.length > 2000 || !Number.isSafeInteger(priceVnd) || priceVnd < 0 || (stockQuantity !== null && (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 2147483647)) ||
      (lowStockThreshold !== null && (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 2147483647))) {
    redirect("/dashboard/menu?message=invalid-product");
  }
  // A new dish only takes a photo uploaded with this form; nothing is uploaded before the form is saved.
  const image = await resolveFormImage(supabase, formData, storeId, "");
  if (!image.ok) redirect(`/dashboard/menu?message=${image.reason === "invalid" ? "invalid-product-image" : "product-image-upload-failed"}`);
  if (!image.uploaded && image.url) redirect("/dashboard/menu?message=invalid-product-image");
  const imageUrl = image.url;
  const salePrice = readSalePrice(formData, priceVnd);
  if (salePrice === false) {
    await removeOwnedProductImage(supabase, imageUrl || null, storeId);
    redirect("/dashboard/menu?message=invalid-sale-price");
  }

  if (variantsText) {
    let variants: unknown;
    try { variants = JSON.parse(variantsText); } catch { redirect("/dashboard/menu?message=invalid-variants"); }
    if (!Array.isArray(variants) || variants.length < 1 || variants.length > 80 || variantsText.length > 100000) redirect("/dashboard/menu?message=invalid-variants");
    const configuredVariants = [];
    for (const variant of variants) {
      if (!variant || typeof variant !== "object") redirect("/dashboard/menu?message=invalid-variants");
      const dimensions = parseDimensions(variant.shipping_dimensions);
      if (dimensions === false) redirect("/dashboard/menu?message=invalid-product");
      configuredVariants.push({ ...variant, shipping_dimensions: dimensions });
    }
    const result = await supabase.rpc(configuredVariants.some((variant) => variant.shipping_dimensions)
      ? "create_product_with_variant_shipping" : "create_product_with_variant_drafts", { target_store: storeId, product_name: name, product_slug: slug, product_category: categoryId || null, product_brand: brandId || null, product_description: description, product_image: imageUrl || null, product_price: priceVnd, product_low_stock: lowStockThreshold ?? 5, requested_variants: configuredVariants });
    if (result.error) { await removeOwnedProductImage(supabase, imageUrl || null, storeId); redirect(productLimitReached(result.error) ? "/dashboard/menu?message=plan-product-limit" : "/dashboard/menu?message=variant-create-failed"); }
    redirect("/dashboard/menu?message=variant-product-created");
  }
  const openDishOptions = formText(formData, "open_dish_options") === "yes";
  const requestedStatus = formText(formData, "status");
  const dish = {
    store_id: storeId,
    category_id: categoryId || null,
    brand_id: brandId || null,
    name,
    slug,
    description,
    price_vnd: priceVnd,
    ...(salePrice === undefined ? {} : { sale_price_vnd: salePrice }),
    stock_quantity: stockQuantity,
    ...(shipping || formData.has("weight_g") ? { shipping_dimensions: shipping } : {}),
    ...(lowStockThreshold === null ? {} : { low_stock_threshold: lowStockThreshold }),
    image_url: imageUrl || null,
    status: openDishOptions && ["draft","archived"].includes(requestedStatus) ? requestedStatus : "active",
  };
  const groupIds = formData.getAll("dish_group");
  if (openDishOptions && groupIds.length) {
    const groups = groupIds.map(id => ({
      name: formText(formData, "group_name_"+id),
      mode: formText(formData, "mode_"+id),
      required: formData.has("required_"+id),
      options: parseOptionLines(formText(formData, "options_"+id)),
    }));
    if (groups.length > 40 || groups.some(g => !g.name || g.options.length < 2 || g.options.length > 20 || g.options.includes(null))) {
      await removeOwnedProductImage(supabase, imageUrl || null, storeId);
      redirect("/dashboard/menu?message=invalid-product-options");
    }
    const result = await supabase.rpc("create_dish_with_options", { target_store: storeId, dish, groups });
    if (result.error) {
      await removeOwnedProductImage(supabase, imageUrl || null, storeId);
      redirect(productLimitReached(result.error) ? "/dashboard/menu?message=plan-product-limit" : "/dashboard/menu?message=product-options-save-failed");
    }
    redirect("/dashboard/menu?message=product-created");
  }
  const insert = supabase.from("products").insert(dish);
  const { error } = await insert;
  if (error) {
    await removeOwnedProductImage(supabase, imageUrl || null, storeId);
    redirect(productLimitReached(error) ? "/dashboard/menu?message=plan-product-limit" : "/dashboard/menu?message=product-create-failed");
  }
  redirect("/dashboard/menu?message=product-created");
}

export async function updateProduct(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const productId = formText(formData, "product_id");
  const name = formText(formData, "name");
  const priceVnd = Number(formText(formData, "price_vnd"));
  const categoryId = formText(formData, "category_id");
  const description = formText(formData, "description");
  const shipping = readDimensions(formData);
  const stockText = formText(formData, "stock_quantity");
  const stockQuantity = stockText === "" ? null : Number(stockText);
  const lowStockThreshold = formData.has("low_stock_threshold") ? Number(formText(formData, "low_stock_threshold") || "5") : null;
  const status = formText(formData, "status");
  const slug = slugify(name);

  if (
    shipping === false || !productId || !name || !slug || name.length > 160 ||
    !Number.isSafeInteger(priceVnd) || priceVnd < 0 || description.length > 2000 ||
    (stockQuantity !== null && (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 2147483647)) ||
    (lowStockThreshold !== null && (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 2147483647)) ||
    !["active", "draft", "archived"].includes(status)
  ) {
    redirect("/dashboard/menu?message=invalid-product-update");
  }
  const salePrice = readSalePrice(formData, priceVnd);
  if (salePrice === false) redirect("/dashboard/menu?message=invalid-sale-price");

  const { data: currentProduct, error: currentProductError } = await supabase
    .from("products")
    .select("image_url")
    .eq("id", productId)
    .eq("store_id", storeId)
    .maybeSingle();
  if (currentProductError || !currentProduct) redirect("/dashboard/menu?message=product-update-failed");
  // Keep the current photo, remove it (empty), or take the one uploaded with this form.
  const image = await resolveFormImage(supabase, formData, storeId, "");
  if (!image.ok) redirect(`/dashboard/menu?message=${image.reason === "invalid" ? "invalid-product-image" : "product-image-upload-failed"}`);
  const imageUrl = image.url;
  if (!image.uploaded && imageUrl && imageUrl !== currentProduct.image_url) redirect("/dashboard/menu?message=invalid-product-image");

  const { error } = await supabase
    .from("products")
    .update({
      category_id: categoryId || null,
      name,
      slug,
      description,
      price_vnd: priceVnd,
      ...(salePrice === undefined ? {} : { sale_price_vnd: salePrice }),
      stock_quantity: stockQuantity,
    ...(shipping || formData.has("weight_g") ? { shipping_dimensions: shipping } : {}),
      ...(lowStockThreshold === null ? {} : { low_stock_threshold: lowStockThreshold }),
      image_url: imageUrl || null,
      status,
    })
    .eq("id", productId)
    .eq("store_id", storeId);

  if (error) {
    if (image.uploaded) await removeOwnedProductImage(supabase, imageUrl, storeId);
    redirect(error.message.includes("variant_checkout_not_ready") ? "/dashboard/menu?message=variant-not-ready"
      : error.message.includes("products_sale_price_below_price") ? "/dashboard/menu?message=invalid-sale-price"
      : "/dashboard/menu?message=product-update-failed");
  }

  let cleanupFailed = false;
  if (currentProduct.image_url !== (imageUrl || null)) {
    cleanupFailed = await removeOwnedProductImage(supabase, currentProduct.image_url, storeId);
  }
  redirect(cleanupFailed ? "/dashboard/menu?message=product-updated-image-cleanup-failed" : "/dashboard/menu?message=product-updated");
}

export async function saveProductOptionGroup(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  refreshStorefront(await getManagedStoreId(supabase, userId));
  const productId = formText(formData, "product_id");
  const groupId = formText(formData, "group_id");
  const name = formText(formData, "group_name");
  const selectionMode = formText(formData, "selection_mode");
  const required = formText(formData, "required") === "true";
  const options = parseOptionLines(formText(formData, "options"));

  if (
    !/^[0-9a-f-]{36}$/i.test(productId) ||
    (groupId && !/^[0-9a-f-]{36}$/i.test(groupId)) ||
    name.length < 1 || name.length > 80 ||
    !["single", "multiple"].includes(selectionMode) ||
    options.length < 2 || options.length > 20 ||
    options.some((option) => option === null)
  ) {
    redirect(menuRedirect("invalid-product-options", productId));
  }

  const { error } = await supabase.rpc("store_save_product_option_group", {
    requested_product_id: productId,
    requested_group_id: groupId || null,
    requested_name: name,
    requested_selection_mode: selectionMode,
    requested_required: required,
    requested_options: options,
  });
  // Reopen the dish being edited so the merchant can keep adding groups.
  redirect(menuRedirect(error?.message.includes("too many product option groups")
    ? "product-options-limit"
    : error ? "product-options-save-failed" : "product-options-saved", productId));
}

export async function deleteProductOptionGroup(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  refreshStorefront(await getManagedStoreId(supabase, userId));
  const groupId = formText(formData, "group_id");
  const productId = formText(formData, "product_id");
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) redirect(menuRedirect("product-options-delete-failed", productId));

  const { error } = await supabase.rpc("store_delete_product_option_group", {
    requested_group_id: groupId,
  });
  redirect(menuRedirect(error ? "product-options-delete-failed" : "product-options-deleted", productId));
}

export async function setProductVisibility(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const productId = formText(formData, "product_id");
  const status = formText(formData, "status");

  if (!/^[0-9a-f-]{36}$/i.test(productId) || !["active", "archived"].includes(status)) {
    redirect("/dashboard/menu?message=invalid-product-update");
  }

  const { data, error } = await supabase
    .from("products")
    .update({ status })
    .eq("id", productId)
    .eq("store_id", storeId)
    .select("id")
    .maybeSingle();

  if (error?.message.includes("variant_checkout_not_ready")) redirect("/dashboard/menu?message=variant-not-ready");
  if (error || !data) redirect("/dashboard/menu?message=product-visibility-failed");
  redirect(status === "active" ? "/dashboard/menu?message=product-shown" : "/dashboard/menu?message=product-hidden");
}

export async function deleteProduct(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const productId = formText(formData, "product_id");

  if (!/^[0-9a-f-]{36}$/i.test(productId)) redirect("/dashboard/menu?message=product-delete-failed");

  const { data: product, error: readError } = await supabase
    .from("products")
    .select("image_url")
    .eq("id", productId)
    .eq("store_id", storeId)
    .maybeSingle();
  if (readError || !product) redirect("/dashboard/menu?message=product-delete-failed");

  const { data: deleted, error: deleteError } = await supabase
    .from("products")
    .delete()
    .eq("id", productId)
    .eq("store_id", storeId)
    .select("id")
    .maybeSingle();
  if (deleteError || !deleted) redirect("/dashboard/menu?message=product-delete-failed");

  const cleanupFailed = await removeOwnedProductImage(supabase, product.image_url, storeId);
  redirect(cleanupFailed
    ? "/dashboard/menu?message=product-deleted-image-cleanup-failed"
    : "/dashboard/menu?message=product-deleted");
}

/** Most dishes one bulk action may change: their ids go in the PostgREST URL. */
const maxBulkProducts = 200;

/**
 * One action on several dishes of the store at once (show, hide, move to a category, delete). Each runs as a
 * single statement, so either every chosen dish changes or none does; RLS checks menu.manage.
 */
export async function bulkUpdateProducts(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const action = formText(formData, "bulk_action");
  const ids = [...new Set(formData.getAll("product_id").map(String))];
  if (!["show", "hide", "move", "delete"].includes(action) || !ids.length || ids.length > maxBulkProducts
    || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    redirect("/dashboard/menu?message=products-bulk-invalid");
  }

  if (action === "show" || action === "hide") {
    const { data, error } = await supabase.from("products").update({ status: action === "show" ? "active" : "archived" })
      .eq("store_id", storeId).in("id", ids).select("id");
    if (error?.message.includes("variant_checkout_not_ready")) redirect("/dashboard/menu?message=variant-not-ready");
    if (error || !data?.length) redirect("/dashboard/menu?message=products-bulk-failed");
    revalidatePath("/dashboard/menu");
    redirect(`/dashboard/menu?message=${action === "show" ? "products-bulk-shown" : "products-bulk-hidden"}`);
  }

  if (action === "move") {
    // "" moves the dishes out of any category.
    const categoryId = formText(formData, "category_id");
    if (categoryId) {
      const { data: category } = /^[0-9a-f-]{36}$/i.test(categoryId)
        ? await supabase.from("categories").select("id").eq("store_id", storeId).eq("id", categoryId).maybeSingle()
        : { data: null };
      if (!category) redirect("/dashboard/menu?message=products-bulk-invalid");
    }
    const { data, error } = await supabase.from("products").update({ category_id: categoryId || null })
      .eq("store_id", storeId).in("id", ids).select("id");
    if (error || !data?.length) redirect("/dashboard/menu?message=products-bulk-failed");
    revalidatePath("/dashboard/menu");
    redirect("/dashboard/menu?message=products-bulk-moved");
  }

  const { data: deleted, error } = await supabase.from("products").delete()
    .eq("store_id", storeId).in("id", ids).select("id, image_url");
  if (error || !deleted?.length) redirect("/dashboard/menu?message=products-bulk-failed");
  const cleanup = await Promise.all(deleted.map((product) => removeOwnedProductImage(supabase, product.image_url, storeId)));
  revalidatePath("/dashboard/menu");
  redirect(cleanup.some(Boolean) ? "/dashboard/menu?message=products-bulk-deleted-image-cleanup-failed" : "/dashboard/menu?message=products-bulk-deleted");
}

/** Saves the order of categories and of the dishes in each category (/dashboard/menu/order, migration 202612060012). */
export async function saveMenuOrder(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  refreshStorefront(storeId);
  const categoryIds = formData.getAll("category_id").map(String);
  const productIds = formData.getAll("product_id").map(String);
  if (categoryIds.length > 500 || productIds.length > 3000 || !categoryIds.length && !productIds.length
    || [...categoryIds, ...productIds].some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    redirect("/dashboard/menu/order?message=menu-order-invalid");
  }
  const { error } = await supabase.rpc("reorder_menu", { p_store: storeId, p_categories: categoryIds, p_products: productIds });
  if (error) redirect(`/dashboard/menu/order?message=${error.code === "PGRST202" ? "menu-order-migration-required" : "menu-order-failed"}`);
  revalidatePath("/dashboard/menu");
  redirect("/dashboard/menu?message=menu-order-saved");
}

export async function updateOrderStatus(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const requestedStatus = formText(formData, "status");
  const allowedStatuses = ["confirmed", "preparing", "ready", "out_for_delivery", "completed", "cancelled", "rejected"] as const;
  const status = allowedStatuses.find((value) => value === requestedStatus);

  if (!orderId || !status) redirect(orderListRedirect(formData, "invalid-order-status"));

  const estimate = formText(formData, "preparation_minutes");
  if (estimate && (status !== "confirmed" || !["15", "30", "45"].includes(estimate))) {
    redirect(orderListRedirect(formData, "invalid-order-ready-estimate"));
  }
  const orderParams = { requested_store_id: storeId, requested_order_id: orderId };
  const { error } = estimate
    ? await supabase.rpc("store_set_pickup_ready_estimate", { ...orderParams, requested_minutes: Number(estimate), confirm_order: true })
    : await supabase.rpc("store_update_order_status", { ...orderParams, requested_status: status });

  if (error) {
    const reason = cashShiftRequired(error) ? "cash-shift-required"
      : error.message?.includes("delivery already taken") ? "delivery-already-taken"
      : error.message?.includes("delivery taken by another member") ? "delivery-taken-by-other"
      : error.message?.includes("delivery on its way") ? "delivery-locked-failed"
      : error.message?.includes("delivery not accepted") ? "delivery-accept-required"
      : "order-status-failed";
    redirect(orderListRedirect(formData, reason));
  }

  redirect(orderListRedirect(formData, "order-status-updated"));
}

/**
 * The owner or a manager hands a delivery on its way to another member who delivers (migration
 * 202612260002). The database checks the role, the order and the member, and records the change in
 * the order history.
 */
export async function reassignDelivery(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const assigneeId = formText(formData, "assignee_id");
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!uuid.test(orderId) || !uuid.test(assigneeId)) redirect(orderListRedirect(formData, "delivery-reassign-failed"));

  const { error } = await supabase.rpc("store_reassign_delivery", { p_store_id: storeId, p_order_id: orderId, p_user_id: assigneeId });
  // On its way with its carrier (202612260007): the carrier cannot be changed any more.
  redirect(orderListRedirect(formData, error ? error.message?.includes("delivery on its way") ? "delivery-locked-failed" : "delivery-reassign-failed" : "delivery-reassigned"));
}

/**
 * The chosen carrier answers a delivery offer (migration 202612260004): "accept" keeps it, "decline"
 * gives it back for the owner or a manager to choose someone else. The database checks that the order
 * was offered to this member and is still waiting for an answer.
 */
export async function respondDelivery(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const decision = formText(formData, "decision");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderId) || !["accept", "decline"].includes(decision)) {
    redirect(orderListRedirect(formData, "delivery-response-failed"));
  }
  const accept = decision === "accept";
  const { error } = await supabase.rpc("store_respond_delivery", { p_store_id: storeId, p_order_id: orderId, p_accept: accept });
  redirect(orderListRedirect(formData, error ? "delivery-response-failed" : accept ? "delivery-accepted" : "delivery-declined"));
}

/**
 * Cancels an order the store could not hand over after the food was ready: the customer did not
 * collect it, or the delivery failed. A reason is required; portions are not restocked (see
 * migration 202611300002). The database re-checks role, status and reason.
 */
export async function cancelUnfulfilledOrder(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const preset = formText(formData, "reason");
  const reason = preset === "other" ? formText(formData, "reason_other") : preset;
  if (!orderId || reason.length < 2 || reason.length > 200) redirect(orderListRedirect(formData, "invalid-cancel-reason"));

  const { error } = await supabase.rpc("store_cancel_unfulfilled_order", {
    requested_store_id: storeId,
    requested_order_id: orderId,
    requested_reason: reason,
  });
  if (error) redirect(orderListRedirect(formData, error.message?.includes("delivery on its way") ? "delivery-locked-failed" : "order-status-failed"));
  redirect(orderListRedirect(formData, "unfulfilled-order-cancelled"));
}

export async function decideOrderCancellation(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const decision = formText(formData, "decision");
  if (!orderId || (decision !== "accept" && decision !== "decline")) {
    redirect(orderListRedirect(formData, "cancellation-decision-failed"));
  }

  const { data, error } = await supabase.rpc("store_decide_order_cancellation", {
    requested_store_id: storeId,
    requested_order_id: orderId,
    accept_request: decision === "accept",
  });
  const expectedDecision = decision === "accept" ? "approved" : "declined";
  if (error || data !== expectedDecision) {
    redirect(orderListRedirect(formData, "cancellation-decision-failed"));
  }

  redirect(orderListRedirect(formData, decision === "accept" ? "cancellation-request-approved" : "cancellation-request-declined"));
}

export async function recordOrderRefund(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  // From the refund page the answer goes back there; from the online board, back to the board.
  const back = (message: string) => formData.get("return_to") === "refunds" ? `/dashboard/refunds?message=${message}` : orderListRedirect(formData, message);
  if (!uuidPattern.test(orderId)) redirect(back("order-refund-failed"));
  // Optional: the bank transaction code and a note, to match the bank statement later (202612260006).
  const reference = formText(formData, "refund_reference").slice(0, 61);
  const note = formText(formData, "refund_note").slice(0, 251);
  if (reference.length > 60 || note.length > 250) redirect(back("order-refund-invalid"));
  // Required: the photo of the transfer, uploaded by the browser just before (202612270002).
  const receipt = formText(formData, "refund_receipt");
  if (!isRefundReceiptPath(storeId, receipt)) redirect(back("order-refund-receipt-required"));

  const { data: recorded, error } = await supabase.rpc("store_record_order_refund", {
    requested_store_id: storeId,
    requested_order_id: orderId,
    requested_reference: reference || null,
    requested_note: note || null,
    requested_receipt: receipt,
  });
  // Refused, or recorded before (another tab): the photo uploaded for this attempt is not kept.
  if (error || recorded === false) await supabase.storage.from(refundReceiptBucket).remove([receipt]);
  if (error) redirect(back(error.message?.includes("receipt") ? "order-refund-receipt-required" : "order-refund-failed"));

  revalidatePath("/dashboard/online-orders");
  revalidatePath("/dashboard/orders");
  revalidatePath("/dashboard/refunds");
  redirect(back("order-refund-recorded"));
}

export async function confirmBankTransfer(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  if (!orderId) redirect(orderListRedirect(formData, "payment-confirmation-failed"));

  const { error } = await supabase.rpc("store_confirm_order_payment", {
    requested_store_id: storeId,
    requested_order_id: orderId,
  });

  if (error) redirect(orderListRedirect(formData, cashShiftRequired(error) ? "cash-shift-required" : "payment-confirmation-failed"));

  redirect(orderListRedirect(formData, "payment-confirmed"));
}

// Reviews are public as soon as a guest sends them (migration 202612090009). The store can reply in
// public or report a review that breaks the rules; only a platform admin can hide one.
const reviewReportReasons = ["offensive", "spam", "personal_info", "not_customer", "other"];
// The list filter the owner was on (reviews/page.tsx), so a reply or report returns to the same view.
const reviewViews = ["unanswered", "low", "reported"];
function reviewsUrl(formData: FormData, message: string, reviewId: string) {
  const view = formText(formData, "view");
  const query = reviewViews.includes(view) ? `view=${view}&` : "";
  return `/dashboard/reviews?${query}message=${message}${reviewId ? `#review-${reviewId}` : ""}`;
}

export async function replyToReview(formData: FormData) {
  requireFeature("reviews");
  const { supabase, userId } = await getSessionUser(formData);
  refreshStorefront(await getManagedStoreId(supabase, userId));
  const reviewId = formText(formData, "review_id");
  const reply = formText(formData, "intent") === "remove" ? "" : formText(formData, "reply");
  if (!reviewId || reply.length > 1000) redirect(reviewsUrl(formData, "review-reply-failed", reviewId));

  // reply_store_review checks marketing.manage on the review's own store; an empty reply removes it.
  const { error } = await supabase.rpc("reply_store_review", { target_review: reviewId, reply });
  revalidatePath("/", "layout");
  redirect(reviewsUrl(formData, error ? "review-reply-failed" : reply ? "review-reply-saved" : "review-reply-removed", reviewId));
}

export async function reportReview(formData: FormData) {
  requireFeature("reviews");
  const { supabase, userId } = await getSessionUser(formData);
  await getManagedStoreId(supabase, userId);
  const reviewId = formText(formData, "review_id");
  const reason = formText(formData, "reason");
  const note = formText(formData, "note");
  if (!reviewId || !reviewReportReasons.includes(reason) || note.length > 500 || (reason === "other" && !note)) {
    redirect(reviewsUrl(formData, "review-report-invalid", reviewId));
  }

  const { error } = await supabase.rpc("report_store_review", { target_review: reviewId, reason, note });
  redirect(reviewsUrl(formData, error ? "review-report-failed" : "review-reported", reviewId));
}

function normalizeHostname(value: string) {
  const ascii = domainToASCII(value.trim().replace(/\.+$/, "").toLowerCase());
  if (!ascii || ascii.length > 253 || ascii.includes("..")) return null;
  const labels = ascii.split(".");
  if (labels.length < 2 || labels.some((label) =>
    label.length < 1 || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  )) return null;
  if (ascii === "localhost" || isIP(ascii)) return null;
  return ascii;
}

async function getOwnedStore(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const activeMembership = await getActiveMembership(supabase, userId);
  const membership = activeMembership?.role === "owner" ? activeMembership : null;
  if (!membership) redirect("/dashboard/domains?message=owner-required");
  return membership.store_id;
}

export async function addStoreCustomDomain(formData: FormData) {
  requireFeature("customDomains");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getOwnedStore(supabase, userId);
  await requireMerchantFeature(supabase, storeId, "custom_domains");
  const hostname = normalizeHostname(formText(formData, "hostname"));
  const platformDomain = normalizeHostname(process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "");
  if (!hostname || (platformDomain && (hostname === platformDomain || hostname.endsWith(`.${platformDomain}`)))) {
    redirect("/dashboard/domains?message=invalid-domain");
  }

  const { error } = await supabase.from("store_domains").insert({
    store_id: storeId,
    hostname,
    domain_type: "custom",
  });
  if (error?.code === "23505") redirect("/dashboard/domains?message=domain-taken");
  if (error) redirect("/dashboard/domains?message=domain-add-failed");
  revalidatePath("/dashboard/domains");
  redirect("/dashboard/domains?message=domain-added");
}

export async function verifyStoreCustomDomain(formData: FormData) {
  requireFeature("customDomains");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getOwnedStore(supabase, userId);
  await requireMerchantFeature(supabase, storeId, "custom_domains");
  const domainId = formText(formData, "domain_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domainId)) redirect("/dashboard/domains?message=invalid-domain");

  const { data: domain } = await supabase
    .from("store_domains")
    .select("id, hostname, verification_status, verification_token")
    .eq("id", domainId)
    .eq("store_id", storeId)
    .eq("domain_type", "custom")
    .maybeSingle();
  if (!domain) redirect("/dashboard/domains?message=domain-not-found");
  if (domain.verification_status === "verified") redirect("/dashboard/domains?message=domain-already-verified");

  const cnameTarget = normalizeHostname(process.env.STORE_DOMAIN_CNAME_TARGET ?? "");
  if (!cnameTarget) redirect("/dashboard/domains?message=domain-target-not-configured");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) redirect("/dashboard/domains?message=domain-service-key-missing");

  const challengeName = `_foodgo-verification.${domain.hostname}`;
  let hasTxtChallenge = false;
  let hasCnameTarget = false;
  try {
    const [txtRecords, cnameRecords] = await Promise.all([
      resolveTxt(challengeName),
      resolveCname(domain.hostname),
    ]);
    hasTxtChallenge = txtRecords.some((record) => record.join("") === `foodgo-verify=${domain.verification_token}`);
    hasCnameTarget = cnameRecords.some((record) => normalizeHostname(record) === cnameTarget);
  } catch {
    redirect("/dashboard/domains?message=domain-dns-pending");
  }
  if (!hasTxtChallenge || !hasCnameTarget) redirect("/dashboard/domains?message=domain-dns-pending");

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    redirect("/dashboard/domains?message=domain-service-key-missing");
  }
  const { error } = await admin
    .from("store_domains")
    .update({ verification_status: "verified" })
    .eq("id", domain.id)
    .eq("store_id", storeId);
  if (error) redirect("/dashboard/domains?message=domain-verify-failed");
  revalidatePath("/dashboard/domains");
  redirect("/dashboard/domains?message=domain-verified");
}

export async function removeStoreCustomDomain(formData: FormData) {
  requireFeature("customDomains");
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getOwnedStore(supabase, userId);
  const domainId = formText(formData, "domain_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domainId)) redirect("/dashboard/domains?message=invalid-domain");
  const { error } = await supabase
    .from("store_domains")
    .delete()
    .eq("id", domainId)
    .eq("store_id", storeId)
    .eq("domain_type", "custom");
  if (error) redirect("/dashboard/domains?message=domain-remove-failed");
  revalidatePath("/dashboard/domains");
  redirect("/dashboard/domains?message=domain-removed");
}

// Dine-in tables (QR ordering at the table). The database functions check the owner role and the
// food store again; these actions only read the form and map errors to messages.

const tablesPath = "/dashboard/tables";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getTableOwnerStore(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const membership = await getActiveMembership(supabase, userId);
  if (membership?.role !== "owner") redirect(`${tablesPath}?message=tables-owner-required`);
  return { supabase, storeId: membership.store_id };
}

function formTableId(formData: FormData) {
  const id = formText(formData, "table_id");
  if (!uuidPattern.test(id)) redirect(`${tablesPath}?message=table-invalid`);
  return id;
}

/** Creates a table (no table_id) or updates one. */
export async function saveStoreTable(formData: FormData) {
  const { supabase, storeId } = await getTableOwnerStore(formData);
  const tableId = formText(formData, "table_id");
  const name = formText(formData, "name");
  const area = formText(formData, "area");
  const sortOrder = Number(formText(formData, "sort_order") || "0");
  const isActive = formText(formData, "is_active") !== "false";
  if ((tableId && !uuidPattern.test(tableId)) || name.length < 1 || name.length > 40 || area.length > 40
    || !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
    redirect(`${tablesPath}?message=table-invalid`);
  }
  const { error } = await supabase.rpc("store_save_table", {
    p_store_id: storeId, p_table_id: tableId || null, p_name: name, p_area: area, p_sort_order: sortOrder, p_is_active: isActive,
  });
  if (error) {
    redirect(`${tablesPath}?message=${error.code === "23505" ? "table-name-taken" : error.message === "too many tables" ? "table-limit-failed" : error.code === "22023" ? "table-invalid" : "table-save-failed"}`);
  }
  revalidatePath(tablesPath);
  redirect(`${tablesPath}?message=table-saved`);
}

export async function rotateStoreTableQr(formData: FormData) {
  const { supabase, storeId } = await getTableOwnerStore(formData);
  const { error } = await supabase.rpc("store_rotate_table_qr", { p_store_id: storeId, p_table_id: formTableId(formData) });
  if (error) redirect(`${tablesPath}?message=table-qr-failed`);
  revalidatePath(tablesPath);
  redirect(`${tablesPath}?message=table-qr-rotated`);
}

export async function deleteStoreTable(formData: FormData) {
  const { supabase, storeId } = await getTableOwnerStore(formData);
  const { error } = await supabase.rpc("store_delete_table", { p_store_id: storeId, p_table_id: formTableId(formData) });
  if (error) redirect(`${tablesPath}?message=${error.code === "23503" ? "table-has-orders-failed" : "table-delete-failed"}`);
  revalidatePath(tablesPath);
  redirect(`${tablesPath}?message=table-deleted`);
}

// Dine-in order board (/dashboard/table-orders): every store member serves tables and takes payment.
const tableOrdersPath = "/dashboard/table-orders";

export async function updateTableOrderStatus(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const status = (["confirmed", "rejected", "preparing", "ready", "completed", "cancelled"] as const).find((value) => value === formText(formData, "status"));
  if (!uuidPattern.test(orderId) || !status) redirect(`${tableOrdersPath}?message=table-order-failed`);
  const { error } = await supabase.rpc("store_update_order_status", { requested_store_id: storeId, requested_order_id: orderId, requested_status: status });
  if (error) redirect(`${tableOrdersPath}?message=${cashShiftRequired(error) ? "cash-shift-required" : "table-order-failed"}`);
  revalidatePath(tableOrdersPath);
  redirect(`${tableOrdersPath}?message=table-order-updated`);
}

const kitchenPath = "/dashboard/kitchen";

/**
 * Kitchen screen: only "start cooking" (confirmed → preparing) and "dish ready" (preparing → ready).
 * Confirming, cancelling and handing over stay with the counter. The store comes from the session,
 * and store_update_order_status checks the membership and the transition again.
 */
export async function updateKitchenOrderStatus(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const orderId = formText(formData, "order_id");
  const status = (["preparing", "ready"] as const).find((value) => value === formText(formData, "status"));
  if (!uuidPattern.test(orderId) || !status) redirect(`${kitchenPath}?message=kitchen-order-failed`);
  const { error } = await supabase.rpc("store_update_order_status", { requested_store_id: storeId, requested_order_id: orderId, requested_status: status });
  if (error) redirect(`${kitchenPath}?message=kitchen-order-failed`);
  revalidatePath(kitchenPath);
  // No success toast: the ticket moving column is the confirmation, and the kitchen taps often.
  redirect(kitchenPath);
}

/**
 * Marks a dish sold out until 04:00 or available again, from the kitchen screen. The database checks
 * the dish belongs to a store where the member works the kitchen or the menu.
 */
export async function setDishSoldOut(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  refreshStorefront(await getManagedStoreId(supabase, userId));
  // Used from the kitchen screen and from the Menu page's dish menu; only these two pages are returned to.
  const back = formText(formData, "return_to") === "menu" ? "/dashboard/menu" : kitchenPath;
  const productId = formText(formData, "product_id");
  const soldOut = formText(formData, "sold_out");
  if (!uuidPattern.test(productId) || !["yes", "no"].includes(soldOut)) redirect(`${back}?message=dish-sold-out-failed`);
  const { error } = await supabase.rpc("store_set_product_sold_out", { target_product: productId, sold_out: soldOut === "yes" });
  if (error) redirect(`${back}?message=dish-sold-out-failed`);
  revalidatePath(kitchenPath);
  revalidatePath("/dashboard/menu");
  redirect(`${back}?message=${soldOut === "yes" ? "dish-sold-out" : "dish-available"}`);
}

/** Pays the rounds shown on the table's bill with how the guest paid (the database refuses a changed bill). */
export async function settleTableBill(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const tableId = formText(formData, "table_id");
  const orderIds = formData.getAll("order_ids").map(String);
  if (!uuidPattern.test(tableId) || orderIds.length < 1 || orderIds.length > 100 || !orderIds.every((id) => uuidPattern.test(id))) {
    redirect(`${tableOrdersPath}?message=table-bill-failed`);
  }
  // Optional coupon for the whole bill; the database checks it again (dates, uses, minimum, plan).
  const promotionCode = formText(formData, "promotion_code").toUpperCase();
  if (promotionCode && !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(promotionCode)) redirect(`${tableOrdersPath}?message=table-bill-promotion-failed`);
  // How the guest paid (cash or transfer), recorded with the payment for the end-of-day report.
  const counterMethod = formText(formData, "counter_payment_method");
  if (counterMethod !== "cash" && counterMethod !== "bank_transfer") redirect(`${tableOrdersPath}?message=table-bill-failed`);
  const bill = { p_store_id: storeId, p_table_id: tableId, p_order_ids: orderIds, ...(promotionCode ? { p_promotion_code: promotionCode } : {}) };
  let { data, error } = await supabase.rpc("store_settle_table_bill_paid_with", { ...bill, p_counter_method: counterMethod });
  // Before migration 202612040005 only the former function exists: pay without recording the method.
  if (error?.code === "PGRST202") ({ data, error } = await supabase.rpc("store_settle_table_bill", bill));
  if (error) {
    const reason = cashShiftRequired(error) ? "cash-shift-required"
      : error.message.includes("unconfirmed") ? "table-bill-unconfirmed-failed"
      : error.message.includes("changed") ? "table-bill-changed-failed"
        : error.message.includes("promotion") ? "table-bill-promotion-failed"
          : "table-bill-failed";
    redirect(`${tableOrdersPath}?message=${reason}`);
  }
  revalidatePath(tableOrdersPath);
  const discount = Number((data as { discount_vnd?: number } | null)?.discount_vnd ?? 0);
  const total = Number((data as { total_vnd?: number } | null)?.total_vnd ?? 0);
  redirect(discount > 0
    ? `${tableOrdersPath}?message=table-bill-paid-discount&total=${total}&discount=${discount}`
    : `${tableOrdersPath}?message=table-bill-paid`);
}

export type TableTransferRequest =
  | { ok: true; requestId: string; reference: string; amount: number }
  | { ok: false; reason: "sepay-off" | "cash-shift-required" | "changed" | "unconfirmed" | "promotion" | "failed" };

/**
 * Opens the QR of a table bill when the store's SePay connection is live: the database snapshots the
 * bill and the amount and returns a reference (GB…) that the webhook uses to close the bill by itself.
 * "sepay-off" means the store has no live connection: the dialog falls back to confirming by hand.
 */
export async function requestTableTransfer(formData: FormData): Promise<TableTransferRequest> {
  const { supabase, userId } = await getSessionUser(formData);
  const storeId = await getManagedStoreId(supabase, userId);
  const tableId = formText(formData, "table_id");
  const orderIds = formData.getAll("order_ids").map(String);
  const promotionCode = formText(formData, "promotion_code").toUpperCase();
  if (!uuidPattern.test(tableId) || orderIds.length < 1 || orderIds.length > 100 || !orderIds.every((id) => uuidPattern.test(id))
    || (promotionCode && !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(promotionCode))) {
    return { ok: false, reason: "failed" };
  }
  const { data, error } = await supabase.rpc("store_request_table_bill_transfer", {
    p_store_id: storeId, p_table_id: tableId, p_order_ids: orderIds, ...(promotionCode ? { p_promotion_code: promotionCode } : {}),
  });
  if (error) {
    const reason = error.message.includes("sepay not connected") || error.code === "PGRST202" ? "sepay-off"
      : cashShiftRequired(error) ? "cash-shift-required"
        : error.message.includes("unconfirmed") ? "unconfirmed"
          : error.message.includes("changed") ? "changed"
            : error.message.includes("promotion") ? "promotion"
              : "failed";
    return { ok: false, reason };
  }
  const result = data as { request_id: string; payment_reference: string; amount_vnd: number };
  return { ok: true, requestId: result.request_id, reference: result.payment_reference, amount: Number(result.amount_vnd) };
}

/**
 * Voids the rounds shown on a table's bill (guest left without paying, rounds entered by mistake).
 * Owner only, with a reason; store_void_table_bill checks both again and refuses a changed bill.
 */
export async function voidTableBill(formData: FormData) {
  const { supabase, userId } = await getSessionUser(formData);
  const membership = await getActiveMembership(supabase, userId);
  if (membership?.role !== "owner") redirect(`${tableOrdersPath}?message=table-bill-void-owner-required`);
  const tableId = formText(formData, "table_id");
  const orderIds = formData.getAll("order_ids").map(String);
  const preset = formText(formData, "reason");
  const reason = preset === "other" ? formText(formData, "reason_other") : preset;
  if (!uuidPattern.test(tableId) || orderIds.length < 1 || orderIds.length > 100 || !orderIds.every((id) => uuidPattern.test(id))) {
    redirect(`${tableOrdersPath}?message=table-bill-void-failed`);
  }
  if (reason.length < 2 || reason.length > 200) redirect(`${tableOrdersPath}?message=table-bill-void-reason-invalid`);
  const { error } = await supabase.rpc("store_void_table_bill", {
    p_store_id: membership.store_id, p_table_id: tableId, p_order_ids: orderIds, p_reason: reason,
  });
  if (error) {
    redirect(`${tableOrdersPath}?message=${error.message.includes("changed") ? "table-bill-changed-failed" : error.code === "42501" ? "table-bill-void-owner-required" : "table-bill-void-failed"}`);
  }
  revalidatePath(tableOrdersPath);
  redirect(`${tableOrdersPath}?message=table-bill-voided`);
}
