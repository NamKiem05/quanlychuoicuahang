import { monitorRoute } from "@/lib/monitoring/collector";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import { csvResponse, directoryExportGuard, exportFailure, storeDirectoryHeader, storeDirectoryRows } from "@/lib/admin/directory-export";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

async function handle() {
  const denied = await directoryExportGuard("stores.view");
  if (denied) return denied;
  try {
    const { plans } = await loadServicePlans(await createClient());
    const rows = await storeDirectoryRows(createAdminClient(), (code) => planByCode(plans, code)?.name ?? code);
    return csvResponse("danh-sach-cua-hang.csv", storeDirectoryHeader, rows);
  } catch (error) {
    return exportFailure(error);
  }
}

export const GET = monitorRoute("/admin/stores/export", "GET", handle);
