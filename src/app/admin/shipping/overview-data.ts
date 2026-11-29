import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { shippingReadError, type Provider } from "./model";

export type ShippingOverview = {
  activeStores: number;
  providers: (Pick<Provider, "code" | "name" | "integration_enabled"> & { stores: number })[];
  methods: { name: string; stores: number }[];
};

type OverviewResult = { data: ShippingOverview; error: null } | { data: null; error: string };

/**
 * Platform-wide shipping usage. Callers must verify platform admin access first,
 * because this reads every store through the service role.
 *
 * GHN usage mirrors public.store_ghn_checkout_enabled: an active store with delivery
 * enabled, a GHN connection and at least one packaging profile.
 */
export async function loadShippingOverview(): Promise<OverviewResult> {
  const admin = createAdminClient();
  const activeStores = () => admin.from("stores")
    .select("id", { count: "exact", head: true }).eq("status", "active");

  const [providers, active, delivery, ghn] = await Promise.all([
    admin.from("shipping_providers").select("code,name,integration_enabled").order("name").order("code"),
    activeStores(),
    activeStores().eq("delivery_enabled", true),
    admin.from("stores")
      .select("id,store_ghn_connections!inner(store_id),store_ghn_packaging!inner(store_id)", { count: "exact", head: true })
      .eq("status", "active").eq("delivery_enabled", true),
  ]);

  const failure = providers.error ?? active.error ?? delivery.error ?? ghn.error;
  if (failure) {
    return { data: null, error: shippingReadError(failure.code, "Chưa tải được dữ liệu tổng quan vận chuyển.") };
  }

  const ghnStores = ghn.count ?? 0;
  return {
    error: null,
    data: {
      activeStores: active.count ?? 0,
      // Checkout only integrates GHN today; other catalog providers have no store usage yet.
      providers: (providers.data ?? []).map((provider) => ({ ...provider, stores: provider.code === "ghn" ? ghnStores : 0 })),
      methods: [
        { name: "Giao qua GHN", stores: ghnStores },
        { name: "Cửa hàng tự giao", stores: Math.max((delivery.count ?? 0) - ghnStores, 0) },
        { name: "Khách đến lấy hàng", stores: active.count ?? 0 },
      ],
    },
  };
}
