import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import FlashBoard from "@/components/flash/board";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  await requirePlatformPermission(await createClient(), "content.manage");
  return <FlashBoard result={(await searchParams).result} />;
}
