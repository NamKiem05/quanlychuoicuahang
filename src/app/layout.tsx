import type { Metadata } from "next";
import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { defaultPlatformSettings } from "@/lib/platform-settings";
import "./globals.css";
import "./ui-foundation.css";
import LoadingScreen from "../components/ui/loading-screen";
import { sidebarScript } from "@/lib/dashboard-sidebar-state";
import { inter, playfair } from "@/lib/fonts";

async function platformMetadata(): Promise<Metadata> {
  "use cache";
  cacheLife("minutes");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let current = defaultPlatformSettings;
  if (url && key) {
    try {
      const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const result = await supabase.from("platform_general_settings").select("platform_name, description, favicon_url").eq("id", true).maybeSingle();
      if (!result.error && result.data) current = { ...current, ...result.data };
    } catch { /* Use default branding if the settings are unavailable. */ }
  }
  return { title: current.platform_name, description: current.description || defaultPlatformSettings.description, icons: { icon: current.favicon_url || "/default-favicon.ico" } };
}

export async function generateMetadata(): Promise<Metadata> {
  return platformMetadata();
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The inline script hides the merchant sidebar before the first paint when it was left hidden, so the
    // html element may differ from the server render: suppressHydrationWarning.
    <html lang="vi" className={`h-full antialiased ${playfair.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: sidebarScript }} />
      </head>
      <body className="min-h-full flex flex-col"><Suspense fallback={<LoadingScreen />}>{children}</Suspense></body>
    </html>
  );
}
