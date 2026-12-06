import { isChunkLike, type CookieOptions } from "@supabase/ssr";

export const authCookieOptions = { secure: process.env.NODE_ENV === "production" };

export function sessionCookieSettings(supabaseUrl: string) {
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  return {
    preferenceCookie: `${storageKey}-session-only`,
    optionsFor(name: string, options: CookieOptions, sessionOnly: boolean) {
      // Supabase supplies an explicit lifetime on every write, including token refreshes.
      if (sessionOnly && isChunkLike(name, storageKey) && options.maxAge !== 0) {
        return { ...options, maxAge: undefined, expires: undefined };
      }
      return options;
    },
  };
}

export function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "Supabase chưa được cấu hình. Hãy tạo file .env.local từ .env.example và điền URL cùng publishable key của project.",
    );
  }

  return { url, publishableKey };
}

export function hasSupabaseEnv() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
