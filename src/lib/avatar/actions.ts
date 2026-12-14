"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type AvatarResult = { ok: true } | { ok: false; error: string };

const maxBytes = 1024 * 1024;
const extensions: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };

/** True when the bytes really are the declared image type (not just a renamed file). */
function matchesType(bytes: Uint8Array, type: string) {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes[0] === 0x89 && ascii(1, 4) === "PNG";
  if (type === "image/webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  return false;
}

async function signedInClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return { supabase, userId: data?.claims?.sub ?? null };
}

/** Uploads the caller's new avatar into their own folder, then points their profile at it. */
export async function uploadMyAvatar(formData: FormData): Promise<AvatarResult> {
  const { supabase, userId } = await signedInClient();
  if (!userId) return { ok: false, error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." };

  const file = formData.get("file");
  if (!(file instanceof File) || !extensions[file.type]) return { ok: false, error: "Chỉ nhận ảnh JPG, PNG hoặc WebP." };
  if (file.size === 0 || file.size > maxBytes) return { ok: false, error: "Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesType(bytes, file.type)) return { ok: false, error: "Tệp không phải ảnh hợp lệ." };

  const path = `${userId}/${crypto.randomUUID()}.${extensions[file.type]}`;
  const upload = await supabase.storage.from("avatars").upload(path, bytes, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (upload.error) return { ok: false, error: "Không tải được ảnh lên. Vui lòng thử lại." };

  const { data: oldPath, error } = await supabase.rpc("set_my_avatar", { p_path: path });
  if (error) {
    await supabase.storage.from("avatars").remove([path]);
    return { ok: false, error: "Không lưu được ảnh đại diện. Vui lòng thử lại." };
  }
  if (typeof oldPath === "string" && oldPath) await supabase.storage.from("avatars").remove([oldPath]);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes the caller's uploaded avatar; the account falls back to its Google picture or initial. */
export async function removeMyAvatar(): Promise<AvatarResult> {
  const { supabase, userId } = await signedInClient();
  if (!userId) return { ok: false, error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." };
  const { data: oldPath, error } = await supabase.rpc("set_my_avatar", { p_path: null });
  if (error) return { ok: false, error: "Không xóa được ảnh đại diện. Vui lòng thử lại." };
  if (typeof oldPath === "string" && oldPath) await supabase.storage.from("avatars").remove([oldPath]);
  revalidatePath("/", "layout");
  return { ok: true };
}
