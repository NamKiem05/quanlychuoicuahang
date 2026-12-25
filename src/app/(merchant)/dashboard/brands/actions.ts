"use server";
import { requireFeature } from "@/lib/mvp-features";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext } from "../data";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { requireExpectedStore } from "@/lib/active-store";
import { resolveFormImage } from "@/lib/form-image-upload";

async function ownerContext(formData: FormData) {
  const context = await getMerchantContext();
  if (!context.store || context.membership?.role !== "owner") return null;
  requireExpectedStore(formData, context.store.id);
  const moduleStatus = await context.supabase.rpc("store_module_enabled", { target_store: context.store.id, target_module: "brands" });
  if (moduleStatus.error || moduleStatus.data !== true) return null;
  return { supabase: context.supabase, store: context.store };
}

function validLogo(url: string, storeId: string) {
  const prefix = `${getSupabaseEnv().url.replace(/\/$/, "")}/storage/v1/object/public/product-images/${storeId}/`;
  return url.startsWith(prefix) && /^brand-[0-9a-f-]{36}\.(jpg|png|webp)$/.test(url.slice(prefix.length));
}

export async function saveBrand(id: string | null, _previous: string | null, formData: FormData): Promise<string | null> {
  requireFeature("retail");
  const context = await ownerContext(formData);
  if (!context) return "Không thể quản lý thương hiệu: chức năng chưa được bật hoặc bạn không có quyền.";
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!name || name.length > 100 || description.length > 2000) return "Hãy nhập tên hợp lệ và mô tả tối đa 2.000 ký tự.";
  const image = await resolveFormImage(context.supabase, formData, context.store.id, "brand-");
  if (!image.ok) return image.reason === "invalid" ? "Logo không hợp lệ. Hãy chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB." : "Chưa tải được logo lên. Hãy kiểm tra kết nối rồi thử lại.";
  const logo = image.url;
  const removeUploaded = async () => { if (image.uploaded) await context.supabase.storage.from("product-images").remove([logo.slice(logo.indexOf("/product-images/") + 16)]); };
  if (logo && !validLogo(logo, context.store.id)) { await removeUploaded(); return "Logo không hợp lệ. Hãy tải ảnh từ thiết bị của bạn."; }
  const fields = { name, description, logo_url: logo || null };
  const query = id ? context.supabase.from("store_brands").update(fields).eq("store_id", context.store.id).eq("id", id) : context.supabase.from("store_brands").insert({ store_id: context.store.id, ...fields });
  const { data, error } = await query.select("id").maybeSingle();
  if (error || !data) {
    await removeUploaded();
    return error?.code === "23505" ? "Tên thương hiệu đã tồn tại trong cửa hàng." : "Chưa lưu được thương hiệu. Hãy kiểm tra cơ sở dữ liệu và thử lại.";
  }
  revalidatePath("/dashboard/brands");
  redirect(`/dashboard/brands?message=${id ? "updated" : "created"}`);
}

export async function deleteBrand(id: string, _previous: string | null, formData: FormData): Promise<string | null> {
  requireFeature("retail");
  void _previous;
  const context = await ownerContext(formData);
  if (!context) return "Không thể xóa thương hiệu: chức năng chưa được bật hoặc bạn không có quyền.";
  const { data, error } = await context.supabase.from("store_brands").delete().eq("store_id", context.store.id).eq("id", id).select("id").maybeSingle();
  if (error?.code === "23503") return "Thương hiệu vẫn còn sản phẩm. Hãy chuyển hoặc bỏ thương hiệu của các sản phẩm trước khi xóa.";
  if (error || !data) return "Chưa xóa được thương hiệu. Vui lòng thử lại.";
  revalidatePath("/dashboard/brands");
  redirect("/dashboard/brands?message=deleted");
}

export async function assignBrand(_previous: string | null, formData: FormData): Promise<string | null> {
  requireFeature("retail");
  const context = await ownerContext(formData);
  if (!context) return "Không thể cập nhật thương hiệu: chức năng chưa được bật hoặc bạn không có quyền.";
  const productId = String(formData.get("product_id") ?? "");
  const brandId = String(formData.get("brand_id") ?? "");
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(productId) || (brandId && !uuid.test(brandId))) return "Sản phẩm hoặc thương hiệu không hợp lệ.";
  const { data, error } = await context.supabase.from("products").update({ brand_id: brandId || null }).eq("store_id", context.store.id).eq("id", productId).select("id").maybeSingle();
  if (error || !data) return "Chưa cập nhật được thương hiệu sản phẩm. Vui lòng thử lại.";
  revalidatePath("/dashboard/brands");
  revalidatePath("/dashboard/menu");
  redirect("/dashboard/brands?message=assigned");
}
