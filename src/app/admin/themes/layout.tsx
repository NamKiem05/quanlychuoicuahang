import type { ReactNode } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import "./themes.css";

export default async function ThemeLayout({ children }: { children: ReactNode }) {
  // The access check reads the session clock, so this layout must render per request.
  await connection();
  await requirePlatformPermission(await createClient(), "content.manage");
  return children;
}
