import { redirect } from "next/navigation";
import { requireFeature } from "@/lib/mvp-features";
import { requireMerchantFeature } from "@/lib/merchant-billing";
import { requireDashboardPage } from "../../data";
import FlashBoard from "@/components/flash/board";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  requireFeature("promotions");
  const { supabase, store, membership } = await requireDashboardPage(
    "/dashboard/promotions",
  );
  if (!store || membership?.role !== "owner") redirect("/dashboard");
  await requireMerchantFeature(supabase, store.id, "promotions");
  return <FlashBoard shop={store.id} result={(await searchParams).result} />;
}
