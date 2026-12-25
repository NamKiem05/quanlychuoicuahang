import type { SupabaseClient } from "@supabase/supabase-js";
import { maxUploadBytes, uploadTypes } from "./image-compress.ts";

/*
 * Dish, category and brand photos travel with the form as "image_file" and are uploaded here only when
 * the form is saved, so picking photos and closing the form leaves nothing behind in Storage.
 * The upload runs with the signed-in user's client: the bucket policy still decides who may write
 * into the store's folder (menu.manage), the bucket still limits size and type.
 */

export type FormImage =
  | { ok: true; url: string; uploaded: boolean }
  | { ok: false; reason: "invalid" | "failed" };

/** First bytes of each accepted type, so a renamed file cannot pass as an image. */
export function hasImageSignature(bytes: Uint8Array, type: string) {
  const startsWith = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (type === "image/jpeg") return startsWith(0, 0xff, 0xd8, 0xff);
  if (type === "image/png") return startsWith(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (type === "image/webp") return startsWith(0, 0x52, 0x49, 0x46, 0x46) && startsWith(8, 0x57, 0x45, 0x42, 0x50);
  return false;
}

/**
 * The photo to save: a newly attached file is checked and uploaded to `<storeId>/<prefix><uuid>.<ext>`;
 * without one, the URL already in the form ("image_url": the current photo, or empty to remove it).
 */
export async function resolveFormImage(
  supabase: SupabaseClient,
  formData: FormData,
  storeId: string,
  prefix: "" | "category-" | "brand-",
): Promise<FormImage> {
  const file = formData.get("image_file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: true, url: String(formData.get("image_url") ?? "").trim(), uploaded: false };
  }
  const extension = uploadTypes[file.type];
  if (!extension || file.size > maxUploadBytes) return { ok: false, reason: "invalid" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasImageSignature(bytes, file.type)) return { ok: false, reason: "invalid" };

  const path = `${storeId}/${prefix}${crypto.randomUUID()}.${extension}`;
  const bucket = supabase.storage.from("product-images");
  const { error } = await bucket.upload(path, bytes, { contentType: file.type, cacheControl: "3600", upsert: false });
  if (error) return { ok: false, reason: "failed" };
  return { ok: true, url: bucket.getPublicUrl(path).data.publicUrl, uploaded: true };
}
