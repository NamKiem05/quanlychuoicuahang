import { monitorRoute } from "@/lib/monitoring/collector";
import { createAdminClient } from "@/lib/supabase/admin";
import { accountDirectoryHeader, accountDirectoryRows, csvResponse, directoryExportGuard, exportFailure } from "@/lib/admin/directory-export";

export const maxDuration = 60;

async function handle() {
  const denied = await directoryExportGuard("accounts.view");
  if (denied) return denied;
  try {
    return csvResponse("danh-sach-tai-khoan.csv", accountDirectoryHeader, await accountDirectoryRows(createAdminClient()));
  } catch (error) {
    return exportFailure(error);
  }
}

export const GET = monitorRoute("/admin/accounts/export", "GET", handle);
