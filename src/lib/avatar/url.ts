import { getSupabaseEnv } from "@/lib/supabase/env";
import { socialAvatarUrl } from "@/lib/auth/social-avatar";

const pathPattern = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg|png)$/;

/** Public URL of an uploaded avatar (profiles.avatar_path), or null. */
export function uploadedAvatarUrl(path: string | null | undefined) {
  if (!path || !pathPattern.test(path)) return null;
  return `${getSupabaseEnv().url.replace(/\/$/, "")}/storage/v1/object/public/avatars/${path}`;
}

/** The picture to show for an account: its uploaded avatar, else the Google/Facebook picture. */
export function accountAvatarUrl(path: string | null | undefined, metadata?: Parameters<typeof socialAvatarUrl>[0]) {
  return uploadedAvatarUrl(path) ?? socialAvatarUrl(metadata);
}
